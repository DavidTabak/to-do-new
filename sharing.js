// The owner stays on the board record. Pending invitations never grant access.
export function createSharing(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_members (
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      PRIMARY KEY (board_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS members_user ON board_members(user_id, board_id);
    CREATE TABLE IF NOT EXISTS invitations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      UNIQUE (board_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS invitations_user ON invitations(user_id);
  `);
  const access = `
    SELECT id AS board_id, owner_id AS user_id, 'owner' AS role FROM boards
    UNION ALL
    SELECT board_id, user_id, 'member' AS role FROM board_members`;
  const visible = `SELECT b.id, b.name, a.role FROM boards b
    JOIN (${access}) a ON b.id=a.board_id WHERE a.user_id=?`;
  const findBoard = db.prepare(visible + ' AND b.id=?');
  const listBoards = db.prepare(visible + ' ORDER BY b.id DESC');
  const roster = db.prepare(`SELECT u.id, u.email, a.role FROM (${access}) a
    JOIN users u ON u.id=a.user_id WHERE board_id=? ORDER BY role='owner' DESC, email`);
  const pending = db.prepare(`SELECT email FROM invitations i JOIN users u ON u.id=i.user_id
    WHERE board_id=? ORDER BY email`);
  const inbox = db.prepare(`SELECT i.id, b.name, u.email FROM invitations i
    JOIN boards b ON b.id=i.board_id JOIN users u ON u.id=b.owner_id
    WHERE i.user_id=? ORDER BY i.id DESC`);
  const lookup = db.prepare('SELECT id FROM users WHERE email=?');
  const invite = db.prepare(`INSERT INTO invitations(board_id,user_id) VALUES(?,?)
    ON CONFLICT DO NOTHING RETURNING id`);
  const consume = db.prepare('DELETE FROM invitations WHERE id=? AND user_id=? RETURNING board_id');
  const join = db.prepare('INSERT INTO board_members(board_id,user_id) VALUES(?,?)');

  function respond(id, userId, accept) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const invitation = consume.get(id, userId);
      if (!invitation) return null;
      if (accept) join.run(invitation.board_id, userId);
      db.exec('COMMIT');
      return invitation;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }

  function handle({method, route, board, account, body, reply, error}) {
    const [, , resource, target] = route;
    if (!board) {
      if (!target && method === 'GET') return reply(200, inbox.all(account.id));
      if (!target || method !== 'POST') return error(405, 'Method not allowed.');
      if (!['accept', 'decline'].includes(body?.action)) return error(400, 'Choose Accept or Decline.');
      if (!Number.isSafeInteger(Number(target)) || !respond(Number(target), account.id, body.action === 'accept')) {
        return error(404, 'Invitation no longer available.');
      }
      return reply(200, {id:Number(target)});
    }
    if (resource === 'members' && method === 'GET') {
      const members = roster.all(board.id);
      return reply(200, {members, pending:board.role === 'owner' ? pending.all(board.id) : []});
    }
    if (resource !== 'invitations' || method !== 'POST') return error(405, 'Method not allowed.');
    if (board.role !== 'owner') return error(403, 'Only the owner can invite people.');
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254) return error(400, 'Enter a registered email address.');
    const user = lookup.get(email);
    if (!user) return error(404, 'No TaskFlow account uses this email.');
    if (findBoard.get(user.id, board.id)) return error(409, 'This person is already on the board.');
    const invitation = invite.get(board.id, user.id);
    if (!invitation) return error(409, 'An invitation is already pending.');
    reply(201, invitation);
  }

  return {findBoard, listBoards, handle};
}
