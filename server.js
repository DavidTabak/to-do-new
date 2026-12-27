import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { createSharing } from './sharing.js';
import { createLive } from './live.js';
import { createNotifications } from './notifications.js';

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString('hex');
const digest = token => createHash('sha256').update(token).digest('hex');
function sessionToken(req) {
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/);
  return digest(cookie?.[1] ?? '');
}
const week = 7 * 86400;
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/live.js', ['live.js', 'text/javascript']],
  ['/notifications.js', ['notifications.js', 'text/javascript']],
  ['/sharing.js', ['sharing.js', 'text/javascript']],
  ['/drag.js', ['drag.js', 'text/javascript']],
  ['/details.js', ['details.js', 'text/javascript']],
  ['/comments.js', ['comments.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/tasks.svg', ['tasks.svg', 'image/svg+xml']]
]);

function detailError(details) {
  const {description, dueDate, labels, checklist} = details ?? {};
  if (typeof description !== 'string' || description.length > 5000) return 'Use up to 5,000 characters for the description.';
  if (dueDate !== '') {
    if (typeof dueDate !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 'Enter a valid due date.';
    const date = new Date(dueDate);
    if (isNaN(date.getTime()) || date.toISOString().slice(0,10) !== dueDate) return 'Enter a valid due date.';
  }
  const validText = (value, max) => typeof value === 'string' && value.trim() && value.length <= max && !/[\x00-\x1f]/.test(value);
  if (!Array.isArray(labels) || labels.length > 12 || labels.some(label => !validText(label, 32) || label.includes(','))) {
    return 'Use up to 12 labels of 32 characters each.';
  }
  if (!Array.isArray(checklist) || checklist.length > 100 ||
      checklist.some(item => !validText(item?.text, 200) || typeof item.done !== 'boolean')) {
    return 'Use up to 100 checklist items, each with 1 to 200 characters.';
  }
}

function cardData({id, name, details, assignees, commentCount}) {
  const card = {id, name};
  if (details) card.details = JSON.parse(details);
  if (assignees !== '[]') card.assignees = JSON.parse(assignees);
  if (commentCount) card.commentCount = commentCount;
  return card;
}

export function makeServer(file) {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash BLOB NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL)');
  const attempts = new Map();
  db.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80)
    );
    CREATE INDEX IF NOT EXISTS boards_owner ON boards(owner_id, id);
    CREATE TABLE IF NOT EXISTS lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80)
    );
    CREATE INDEX IF NOT EXISTS lists_board ON lists(board_id, id);
    CREATE TABLE IF NOT EXISTS cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      details TEXT,
      name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 200)
    );
    CREATE INDEX IF NOT EXISTS cards_list ON cards(list_id, id);
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id),
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS comments_card ON comments(card_id, id);
  `);
  // Existing installations displayed cards by creation ID.
  if (!db.prepare('PRAGMA table_info(cards)').all().some(col => col.name === 'position')) {
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE cards ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
      UPDATE cards SET position=id;
      COMMIT;`);
  }
  if (!db.prepare('PRAGMA table_info(cards)').all().some(col => col.name === 'details')) {
    db.exec('ALTER TABLE cards ADD COLUMN details TEXT');
  }
  const sessionUser = db.prepare('SELECT id, email FROM users JOIN sessions ON users.id = sessions.user_id WHERE token=? AND expires>?');
  const live = createLive(sessionToken, sessionUser);
  const sharing = createSharing(db, live, boardChanged);
  const notifications = createNotifications(db, live);
  function boardChanged(boardId) {
    const recipients = sharing.roster.all(boardId).map(member => member.id);
    live.send(recipients, {type:'board', boardId});
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS card_assignees (
      card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      PRIMARY KEY (card_id, user_id)
    );
    CREATE TRIGGER IF NOT EXISTS clear_assignments AFTER DELETE ON board_members BEGIN
      DELETE FROM card_assignees WHERE user_id=OLD.user_id AND card_id IN (
        SELECT c.id FROM cards c JOIN lists l ON l.id=c.list_id WHERE l.board_id=OLD.board_id
      );
    END;
  `);
  const createBoard = db.prepare("INSERT INTO boards(owner_id,name) VALUES(?,?) RETURNING id,name,'owner' AS role");
  const renameBoard = db.prepare("UPDATE boards SET name=? WHERE owner_id=? AND id=? RETURNING id,name,'owner' AS role");
  const deleteBoard = db.prepare('DELETE FROM boards WHERE owner_id=? AND id=? RETURNING id');
  const boardLists = db.prepare('SELECT id, name FROM lists WHERE board_id=? ORDER BY id');
  const addList = db.prepare('INSERT INTO lists(board_id,name) VALUES(?,?) RETURNING id,name');
  const renameList = db.prepare('UPDATE lists SET name=? WHERE board_id=? AND id=? RETURNING id,name');
  const deleteList = db.prepare('DELETE FROM lists WHERE board_id=? AND id=? RETURNING id');
  const findList = db.prepare('SELECT id FROM lists WHERE board_id=? AND id=?');
  const cardSelect = `SELECT id, name, details,
    (SELECT count(*) FROM comments WHERE card_id=cards.id) AS commentCount,
    (SELECT json_group_array(json_object('id',u.id,'email',u.email) ORDER BY u.email)
     FROM card_assignees a JOIN users u ON u.id=a.user_id WHERE a.card_id=cards.id) AS assignees
    FROM cards`;
  const cardRows = db.prepare(cardSelect + ' WHERE list_id=? ORDER BY position,id');
  const getCard = db.prepare(cardSelect + ' WHERE id=?');
  const listCards = id => cardRows.all(id).map(cardData);
  const addCard = db.prepare(`INSERT INTO cards(list_id,name,details,position)
    SELECT ?, ?, ?, COALESCE(MAX(position),-1)+1 FROM cards WHERE list_id=? RETURNING id`);
  const editCard = db.prepare('UPDATE cards SET name=?, details=COALESCE(?,details) WHERE list_id=? AND id=? RETURNING id');
  const clearAssignees = db.prepare('DELETE FROM card_assignees WHERE card_id=?');
  const assign = db.prepare('INSERT INTO card_assignees(card_id,user_id) VALUES(?,?)');
  const assigned = db.prepare('SELECT user_id FROM card_assignees WHERE card_id=?');

  function saveCard({parent, target, name, details, assignees, board, account}) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const card = target ? editCard.get(name, details, parent, target) : addCard.get(parent, name, details, parent);
      if (!card) return null;
      if (assignees !== undefined) {
        const previous = new Set(assigned.all(card.id).map(row => row.user_id));
        clearAssignees.run(card.id);
        for (const userId of assignees) {
          assign.run(card.id, userId);
          if (!previous.has(userId)) notifications.add('assigned', userId, account.id, board.id, {cardId:card.id});
        }
      }
      const result = cardData(getCard.get(card.id));
      db.exec('COMMIT');
      return result;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }
  const locateCard = db.prepare('SELECT id FROM cards WHERE list_id=? AND id=?');
  const comments = db.prepare(`SELECT c.id, u.email AS author, c.text, c.created_at AS createdAt
    FROM comments c JOIN users u ON u.id=c.author_id WHERE card_id=? ORDER BY c.id`);
  const addComment = db.prepare(`INSERT INTO comments(card_id,author_id,text,created_at)
    VALUES(?,?,?,?) RETURNING id,text,created_at AS createdAt`);
  const placeCard = db.prepare('UPDATE cards SET list_id=?, position=? WHERE id=?');

  function moveCard(board, source, card, destination, before) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!findList.get(board, destination) || !locateCard.get(source, card)) return null;
      const ids = cardRows.all(destination).map(row => row.id).filter(id => id !== card);
      const index = before === null ? ids.length : ids.indexOf(before);
      if (index < 0) return null;
      ids.splice(index, 0, card);
      ids.forEach((id, position) => placeCard.run(destination, position, id));
      const result = [{id: destination, cards: listCards(destination)}];
      if (source !== destination) result.push({id: source, cards: listCards(source)});
      db.exec('COMMIT');
      return result;
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
    }
  }
  const deleteCard = db.prepare('DELETE FROM cards WHERE list_id=? AND id=? RETURNING id');
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    function reply(status, body) {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    }
    const error = (status, message) => reply(status, {error: message});
    try {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && assets.has(path)) {
        const [name, type] = assets.get(path);
        res.setHeader('Content-Type', type + '; charset=utf-8');
        return res.end(readFileSync(new URL('./public/' + name, import.meta.url)));
      }

      const current = sessionToken(req);
      if (req.method !== 'GET' && (req.headers['content-type'] !== 'application/json' ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host))) {
        return error(403, 'Invalid request.');
      }
      const cardRoute = path.match(/^\/api\/boards\/([1-9]\d*)\/lists\/([1-9]\d*)\/cards(?:\/([1-9]\d*)(\/comments)?)?$/);
      const boardRoute = path.match(/^\/api\/boards(?:\/([1-9]\d*)(?:\/(lists)(?:\/([1-9]\d*))?)?)?$/);
      const shareRoute = path.match(/^\/api\/(?:boards\/([1-9]\d*)\/(members|invitations)|invitations)(?:\/([1-9]\d*))?$/);
      const feedRoute = path.match(/^\/api\/notifications(?:\/([1-9]\d*))?$/);
      if (cardRoute || boardRoute || shareRoute || feedRoute || (req.method === 'GET' && path === '/api/me')) {
        let name, body;
        if (['POST','PATCH','PUT'].includes(req.method)) {
          body = await readBody(cardRoute ? 160000 : 4096);
          if (res.writableEnded) return;
          if (req.method !== 'PUT' && !cardRoute?.[4]) name = typeof body?.name === 'string' ? body.name.trim() : '';
        }
        const account = sessionUser.get(current, Date.now());
        if (path === '/api/me') return reply(200, {email: account?.email ?? null});
        if (!account) return error(401, 'Please log in again.');
        if (feedRoute) {
          return notifications.handle({method:req.method, userId:account.id, target:feedRoute[1], body, reply, error});
        }
        const boardId = (cardRoute || boardRoute || shareRoute)[1];
        const id = Number(boardId);
        const board = Number.isSafeInteger(id) && sharing.findBoard.get(account.id, id);
        if (boardId && !board) return error(404, 'Board not found.');
        if (shareRoute) return sharing.handle({method:req.method, route:shareRoute, board, account, body, reply, error, notifications});
        if (board?.role === 'viewer' && req.method !== 'GET') return error(403, 'Viewers have read-only access.');
        function saved(status, result) {
          boardChanged(boardId ? id : result.id);
          reply(status, result);
        }
        const limit = cardRoute ? 200 : 80;
        if (name !== undefined && (!name || name.length > limit || /[\x00-\x1f]/.test(name))) {
          const field = cardRoute ? 'card title' : boardRoute[2] ? 'list name' : 'board name';
          return error(400, 'Enter a ' + field + ' of 1 to ' + limit + ' characters.');
        }
        if (cardRoute) {
          const parent = Number(cardRoute[2]);
          if (!Number.isSafeInteger(parent) || !findList.get(id, parent)) {
            return error(404, 'List not found.');
          }
          if (cardRoute[4]) {
            const card = Number(cardRoute[3]);
            if (!Number.isSafeInteger(card) || !locateCard.get(parent, card)) return error(404, 'Card not found.');
            if (req.method === 'GET') return reply(200, comments.all(card));
            if (req.method !== 'POST') return error(405, 'Method not allowed.');
            const text = typeof body?.text === 'string' ? body.text.trim() : '';
            if (!text || text.length > 2000 || text.includes('\0')) {
              return error(400, 'Enter a comment of 1 to 2,000 characters.');
            }
            const comment = addComment.get(card, account.id, text, Date.now());
            for (const member of sharing.roster.all(id)) {
              notifications.add('comment', member.id, account.id, id, {cardId:card});
            }
            return saved(201, {...comment, author:account.email});
          }
          let details = null;
          if (name !== undefined && body.details !== undefined) {
            const message = detailError(body.details);
            if (message) return error(400, message);
            const {description, dueDate, labels, checklist} = body.details;
            details = JSON.stringify({description, dueDate, labels, checklist: checklist.map(({text, done}) => ({text, done}))});
          }
          const assignees = body?.assigneeIds;
          if (name !== undefined && assignees !== undefined) {
            const members = new Set(sharing.roster.all(id).map(person => person.id));
            if (!Array.isArray(assignees) || assignees.length !== new Set(assignees).size ||
                assignees.some(userId => !members.has(userId))) {
              return error(400, 'Choose current board members only.');
            }
          }
          if (!cardRoute[3]) {
            if (req.method === 'POST') return saved(201, saveCard({parent, name, details, assignees, board, account}));
            if (req.method === 'GET') return reply(200, listCards(parent));
            return error(405, 'Method not allowed.');
          }
          const target = Number(cardRoute[3]);
          if (!Number.isSafeInteger(target)) return error(404, 'Card not found.');
          if (req.method === 'PUT') {
            const {listId, beforeId} = body ?? {};
            if (!Number.isSafeInteger(listId) || listId < 1 ||
                (beforeId !== null && (!Number.isSafeInteger(beforeId) || beforeId < 1 || beforeId === target))) {
              return error(400, 'Invalid card position.');
            }
            const changed = moveCard(id, parent, target, listId, beforeId);
            return changed ? saved(200, changed) : error(409, 'Could not move card. Reopen the board and try again.');
          }
          let card;
          if (req.method === 'PATCH') card = saveCard({parent, target, name, details, assignees, board, account});
          else if (req.method === 'DELETE') card = deleteCard.get(parent, target);
          else return error(405, 'Method not allowed.');
          if (!card) return error(404, 'Card not found.');
          return saved(200, card);
        }
        const [, , lists, listId] = boardRoute;
        if (lists) {
          if (!listId) {
            if (req.method === 'GET') {
              const rows = boardLists.all(id);
              for (const row of rows) row.cards = listCards(row.id);
              return reply(200, rows);
            }
            if (req.method === 'POST') return saved(201, addList.get(id, name));
            return error(405, 'Method not allowed.');
          }
          const target = Number(listId);
          if (!Number.isSafeInteger(target)) return error(404, 'List not found.');
          let list;
          if (req.method === 'PATCH') list = renameList.get(name, id, target);
          else if (req.method === 'DELETE') list = deleteList.get(id, target);
          else return error(405, 'Method not allowed.');
          return list ? saved(200, list) : error(404, 'List not found.');
        }
        if (!boardId) {
          if (req.method === 'GET') return reply(200, sharing.listBoards.all(account.id));
          if (req.method === 'POST') return saved(201, createBoard.get(account.id, name));
          return error(405, 'Method not allowed.');
        }
        if (req.method === 'GET') return reply(200, board);
        if (board.role !== 'owner') return error(403, 'Only the owner can manage this board.');
        if (req.method === 'PATCH') return saved(200, renameBoard.get(name, account.id, id));
        if (req.method === 'DELETE') {
          const recipients = sharing.roster.all(id).map(member => member.id);
          const invited = db.prepare('SELECT user_id FROM invitations WHERE board_id=?').all(id);
          const removed = deleteBoard.get(account.id, id);
          live.send(recipients, {type:'removed', boardId:id});
          live.send(invited.map(row => row.user_id), {type:'home'});
          return reply(200, removed);
        }
        return error(405, 'Method not allowed.');
      }
      if (req.method !== 'POST' || !['/api/signup','/api/login','/api/logout'].includes(path)) {
        return error(404, 'Not found.');
      }
      function setSession(value, age) {
        res.setHeader('Set-Cookie', 'sid=' + value + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + age);
      }
      if (path === '/api/logout') {
        db.prepare('DELETE FROM sessions WHERE token=?').run(current);
        live.signOut(current);
        setSession('', 0);
        return reply(200, {email: null});
      }

      const ip = req.socket.remoteAddress;
      const limit = attempts.get(ip);
      if (!limit || limit.until <= Date.now()) {
        attempts.set(ip, {count: 1, until: Date.now() + 60000});
      } else if (++limit.count > 15) {
        return error(429, 'Too many attempts. Try again in a minute.');
      }
      async function readBody(maxLength = 4096) {
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > maxLength) return error(413, 'Request too large.');
        }
        try { return JSON.parse(raw); }
        catch { return error(400, 'Invalid request.'); }
      }
      const body = await readBody();
      if (res.writableEnded) return;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = body?.password;
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return error(400, 'Enter a valid email address.');
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
        return error(400, 'Use 8 to 256 characters for your password.');
      }
      const signup = path === '/api/signup';
      const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
      const salt = signup || !user ? random() : user.salt;
      const hash = await derive(password, salt, 64, {N: 32768, maxmem: 64 * 1024 * 1024});
      let id = user?.id;
      if (signup) {
        const result = db.prepare('INSERT INTO users(email,salt,hash) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING').run(email,salt,hash);
        if (!result.changes) return error(409, 'An account with this email already exists. Try logging in.');
        id = result.lastInsertRowid;
      } else if (!user || !timingSafeEqual(user.hash, hash)) {
        return error(401, 'Incorrect email or password.');
      }
      const token = random();
      db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(), current);
      live.signOut(current);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + week * 1000);
      setSession(token, week);
      reply(signup ? 201 : 200, {email});
    } catch (err) {
      console.error(err.message);
      error(500, 'Something went wrong. Please try again.');
    }
  });
  live.attach(server);
  server.on('close', () => db.close());
  return server;
}

if (import.meta.main) {
  mkdirSync('data', {recursive: true});
  const port = Number(process.env.PORT || 3000);
  makeServer('data/tidy.sqlite').listen(port, '127.0.0.1', () => {
    console.log('TaskFlow is running at http://127.0.0.1:' + port);
  });
}
