import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString('hex');
const digest = token => createHash('sha256').update(token).digest('hex');
const week = 7 * 86400;
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/tasks.svg', ['tasks.svg', 'image/svg+xml']]
]);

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
  `);
  const sessionUser = db.prepare('SELECT id, email FROM users JOIN sessions ON users.id = sessions.user_id WHERE token=? AND expires>?');
  const listBoards = db.prepare('SELECT id, name FROM boards WHERE owner_id=? ORDER BY id DESC');
  const findBoard = db.prepare('SELECT id, name FROM boards WHERE owner_id=? AND id=?');
  const createBoard = db.prepare('INSERT INTO boards(owner_id,name) VALUES(?,?) RETURNING id,name');
  const renameBoard = db.prepare('UPDATE boards SET name=? WHERE owner_id=? AND id=? RETURNING id,name');
  const deleteBoard = db.prepare('DELETE FROM boards WHERE owner_id=? AND id=? RETURNING id');
  const boardLists = db.prepare('SELECT id, name FROM lists WHERE board_id=? ORDER BY id');
  const addList = db.prepare('INSERT INTO lists(board_id,name) VALUES(?,?) RETURNING id,name');
  const renameList = db.prepare('UPDATE lists SET name=? WHERE board_id=? AND id=? RETURNING id,name');
  const deleteList = db.prepare('DELETE FROM lists WHERE board_id=? AND id=? RETURNING id');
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

      const cookie = req.headers.cookie?.match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/);
      const current = digest(cookie?.[1] ?? '');
      if (req.method !== 'GET' && (req.headers['content-type'] !== 'application/json' ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host))) {
        return error(403, 'Invalid request.');
      }
      const boardRoute = path.match(/^\/api\/boards(?:\/([1-9]\d*)(?:\/(lists)(?:\/([1-9]\d*))?)?)?$/);
      if (boardRoute || (req.method === 'GET' && path === '/api/me')) {
        let name;
        if (boardRoute && ['POST','PATCH'].includes(req.method)) {
          const body = await readBody();
          if (res.writableEnded) return;
          name = typeof body?.name === 'string' ? body.name.trim() : '';
        }
        const account = sessionUser.get(current, Date.now());
        if (!boardRoute) return reply(200, {email: account?.email ?? null});
        if (!account) return error(401, 'Please log in again.');
        const owner = account.id;
        const [, boardId, lists, listId] = boardRoute;
        const id = Number(boardId);
        if (boardId && !Number.isSafeInteger(id)) return error(404, 'Board not found.');
        if (name !== undefined && (!name || name.length > 80 || /[\x00-\x1f]/.test(name))) {
          return error(400, 'Enter a ' + (lists ? 'list' : 'board') + ' name of 1 to 80 characters.');
        }
        if (lists) {
          if (!findBoard.get(owner, id)) return error(404, 'Board not found.');
          if (!listId) {
            if (req.method === 'GET') return reply(200, boardLists.all(id));
            if (req.method === 'POST') return reply(201, addList.get(id, name));
            return error(405, 'Method not allowed.');
          }
          const target = Number(listId);
          if (!Number.isSafeInteger(target)) return error(404, 'List not found.');
          let list;
          if (req.method === 'PATCH') list = renameList.get(name, id, target);
          else if (req.method === 'DELETE') list = deleteList.get(id, target);
          else return error(405, 'Method not allowed.');
          return list ? reply(200, list) : error(404, 'List not found.');
        }
        if (!boardId) {
          if (req.method === 'GET') return reply(200, listBoards.all(owner));
          if (req.method === 'POST') return reply(201, createBoard.get(owner, name));
          return error(405, 'Method not allowed.');
        }
        let board;
        switch (req.method) {
          case 'GET': board = findBoard.get(owner, id); break;
          case 'PATCH': board = renameBoard.get(name, owner, id); break;
          case 'DELETE': board = deleteBoard.get(owner, id); break;
          default: return error(405, 'Method not allowed.');
        }
        return board ? reply(200, board) : error(404, 'Board not found.');
      }
      if (req.method !== 'POST' || !['/api/signup','/api/login','/api/logout'].includes(path)) {
        return error(404, 'Not found.');
      }
      function setSession(value, age) {
        res.setHeader('Set-Cookie', 'sid=' + value + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + age);
      }
      if (path === '/api/logout') {
        db.prepare('DELETE FROM sessions WHERE token=?').run(current);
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
      async function readBody() {
        let raw = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 4096) return error(413, 'Request too large.');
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
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, Date.now() + week * 1000);
      setSession(token, week);
      reply(signup ? 201 : 200, {email});
    } catch (err) {
      console.error(err.message);
      error(500, 'Something went wrong. Please try again.');
    }
  });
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
