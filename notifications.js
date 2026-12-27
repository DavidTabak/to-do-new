// References keep the feed in sync with renamed or deleted boards and cards.
// Consuming an invitation also clears its entry from the recipient's feed.
export function createNotifications(db, live) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      actor_id INTEGER NOT NULL REFERENCES users(id),
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
      invitation_id INTEGER UNIQUE REFERENCES invitations(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS feed_user ON notifications(user_id, id);
    CREATE INDEX IF NOT EXISTS feed_unread ON notifications(user_id) WHERE is_read=0;
    CREATE INDEX IF NOT EXISTS feed_card ON notifications(card_id);
    CREATE INDEX IF NOT EXISTS feed_board ON notifications(board_id);
    CREATE TRIGGER IF NOT EXISTS clear_feed AFTER DELETE ON board_members BEGIN
      DELETE FROM notifications WHERE user_id=OLD.user_id AND board_id=OLD.board_id;
    END;
    INSERT INTO notifications(user_id,actor_id,board_id,invitation_id,kind,created_at)
      SELECT i.user_id,b.owner_id,b.id,i.id,'invitation',unixepoch()*1000
      FROM invitations i JOIN boards b ON b.id=i.board_id
      WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.invitation_id=i.id);
  `);
  const insert = db.prepare(`INSERT INTO notifications
    (user_id,actor_id,board_id,card_id,invitation_id,kind,created_at) VALUES(?,?,?,?,?,?,?)`);
  const recent = db.prepare(`SELECT n.id, n.kind, n.invitation_id AS invitationId, n.created_at AS createdAt, n.is_read AS isRead,
    u.email AS actor, b.name AS board, b.id AS boardId, c.name AS card, c.id AS cardId
    FROM notifications n JOIN users u ON n.actor_id=u.id JOIN boards b ON n.board_id=b.id
    LEFT JOIN cards c ON n.card_id=c.id WHERE n.user_id=? ORDER BY n.id DESC LIMIT 50`);
  const unread = db.prepare('SELECT count(*) AS count FROM notifications WHERE user_id=? AND is_read=0');
  const mark = db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=? AND id=?');
  const markAll = db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=? AND id<=? AND is_read=0');

  // The corresponding board/home signal refreshes recipients' feeds, even on other boards.
  function add(kind, userId, actorId, boardId, {cardId = null, invitationId = null} = {}) {
    if (userId !== actorId) insert.run(userId, actorId, boardId, cardId, invitationId, kind, Date.now());
  }

  function handle({method, userId, target, body, reply, error}) {
    if (method === 'PATCH') {
      if (target) {
        const id = Number(target);
        if (!Number.isSafeInteger(id) || !mark.run(userId, id).changes) return error(404, 'Notification not found.');
      } else {
        // Don't mark messages that arrived after the user opened the feed.
        const through = body?.throughId;
        if (!Number.isSafeInteger(through) || through < 1) return error(400, 'Choose the latest notification.');
        markAll.run(userId, through);
      }
      live.send([userId], {type:'notifications'});
    } else if (target || method !== 'GET') return error(405, 'Method not allowed.');
    const items = recent.all(userId).map(row => ({...row, isRead:Boolean(row.isRead)}));
    reply(200, {items, unread:unread.get(userId).count});
  }

  return {add, handle};
}
