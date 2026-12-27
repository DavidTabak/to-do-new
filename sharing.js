// The owner stays on the board record. Pending invitations never grant access.
export function createSharing(db, live, boardChanged) {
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
  // Existing accepted members and pending invitations previously had edit access.
  for (const table of ['board_members', 'invitations']) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(column => column.name === 'role')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN role TEXT NOT NULL DEFAULT 'editor'
        CHECK(role IN ('editor','viewer'))`);
    }
  }
  const access = `
    SELECT id AS board_id, owner_id AS user_id, 'owner' AS role FROM boards
    UNION ALL
    SELECT board_id, user_id, role FROM board_members`;
  const visible = `SELECT b.id, b.name, a.role FROM boards b
    JOIN (${access}) a ON b.id=a.board_id WHERE a.user_id=?`;
  const findBoard = db.prepare(visible + ' AND b.id=?');
  const listBoards = db.prepare(visible + ' ORDER BY b.id DESC');
  const roster = db.prepare(`SELECT u.id, u.email, a.role FROM (${access}) a
    JOIN users u ON u.id=a.user_id WHERE board_id=? ORDER BY role='owner' DESC, email`);
  const pending = db.prepare(`SELECT email, role FROM invitations i JOIN users u ON u.id=i.user_id
    WHERE board_id=? ORDER BY email`);
  const inbox = db.prepare(`SELECT i.id, i.role, b.name, u.email FROM invitations i
    JOIN boards b ON b.id=i.board_id JOIN users u ON u.id=b.owner_id
    WHERE i.user_id=? ORDER BY i.id DESC`);
  const lookup = db.prepare('SELECT id FROM users WHERE email=?');
  const invite = db.prepare(`INSERT INTO invitations(board_id,user_id,role) VALUES(?,?,?)
    ON CONFLICT DO NOTHING RETURNING id`);
  const consume = db.prepare('DELETE FROM invitations WHERE id=? AND user_id=? RETURNING board_id,role');
  const join = db.prepare('INSERT INTO board_members(board_id,user_id,role) VALUES(?,?,?)');
  const changeRole = db.prepare('UPDATE board_members SET role=? WHERE board_id=? AND user_id=? RETURNING role');
  const remove = db.prepare('DELETE FROM board_members WHERE board_id=? AND user_id=? RETURNING user_id AS id');
  const validRole = role => role === 'editor' || role === 'viewer';
  const boardOwner = db.prepare('SELECT owner_id FROM boards WHERE id=?');

  function respond(id, userId, accept) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const invitation = consume.get(id, userId);
      if (!invitation) return null;
      if (accept) join.run(invitation.board_id, userId, invitation.role);
      db.exec('COMMIT');
      return invitation;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }

  function handle({method, route, board, account, body, reply, error, notifications}) {
    const [, , resource, target] = route;
    if (!board) {
      if (!target && method === 'GET') return reply(200, inbox.all(account.id));
      if (!target || method !== 'POST') return error(405, 'Method not allowed.');
      if (!['accept', 'decline'].includes(body?.action)) return error(400, 'Choose Accept or Decline.');
      const invitation = Number.isSafeInteger(Number(target)) && respond(Number(target), account.id, body.action === 'accept');
      if (!invitation) return error(404, 'Invitation no longer available.');
      const owner = boardOwner.get(invitation.board_id).owner_id;
      const kind = body.action === 'accept' ? 'accepted' : 'declined';
      notifications.add(kind, owner, account.id, invitation.board_id);
      boardChanged(invitation.board_id);
      if (body.action === 'decline') live.send([account.id], {type:'home'});
      return reply(200, {id:Number(target)});
    }
    if (resource === 'members' && target) {
      if (board.role !== 'owner') return error(403, 'Only the owner can manage members.');
      const id = Number(target);
      if (!Number.isSafeInteger(id) || id === account.id) return error(400, 'Choose a member other than the owner.');
      let result;
      if (method === 'PATCH') {
        if (!validRole(body?.role)) return error(400, 'Choose Editor or Viewer.');
        if (findBoard.get(id, board.id)?.role === body.role) return reply(200, {role:body.role});
        result = changeRole.get(body.role, board.id, id);
      } else if (method === 'DELETE') result = remove.get(board.id, id);
      else return error(405, 'Method not allowed.');
      if (!result) return error(404, 'Member not found.');
      if (method === 'DELETE') live.send([id], {type:'removed', boardId:board.id});
      else notifications.add(body.role, id, account.id, board.id);
      boardChanged(board.id);
      return reply(200, result);
    }
    if (resource === 'members' && method === 'GET') {
      const members = roster.all(board.id);
      return reply(200, {members, pending:board.role === 'owner' ? pending.all(board.id) : []});
    }
    if (resource !== 'invitations' || target || method !== 'POST') return error(405, 'Method not allowed.');
    if (board.role !== 'owner') return error(403, 'Only the owner can invite people.');
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254) return error(400, 'Enter a registered email address.');
    const user = lookup.get(email);
    if (!user) return error(404, 'No TaskFlow account uses this email.');
    if (findBoard.get(user.id, board.id)) return error(409, 'This person is already on the board.');
    const role = body.role === undefined ? 'editor' : body.role;
    if (!validRole(role)) return error(400, 'Choose Editor or Viewer.');
    const invitation = invite.get(board.id, user.id, role);
    if (!invitation) return error(409, 'An invitation is already pending.');
    notifications.add('invitation', user.id, account.id, board.id, {invitationId:invitation.id});
    live.send([user.id], {type:'home'});
    live.send([account.id], {type:'board', boardId:board.id});
    reply(201, invitation);
  }

  return {findBoard, listBoards, roster, handle};
}
