import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from './server.js';

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'taskflow-test-'));
  let server;
  async function start() {
    server = makeServer(join(dir, 'test.sqlite')).listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  function stop() {
    return new Promise(resolve => server.close(resolve));
  }
  t.after(async () => {
    if (server?.listening) await stop();
    rmSync(dir, {recursive: true});
  });
  await start();
  const credentials = {email:'Alice@example.com', password:'sample password'};
  async function call(action, expected, body, cookie = '', headers = {}, method = body ? 'POST' : 'GET') {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + action, {
      method,
      body: JSON.stringify(body),
      headers: {'Content-Type':'application/json', cookie, ...headers}
    });
    assert.equal(response.status, expected, method + ' ' + action);
    return {data: await response.json(), sid: response.headers.get('set-cookie')?.split(';')[0]};
  }
  return {call, credentials, start, stop};
}

test('email authentication and persistent sessions', async t => {
  const {call, credentials, start, stop} = await setup(t);
  await call('signup', 403, credentials, '', {Origin:'https://example.com'});
  await call('signup', 400, {...credentials, email:'invalid'});
  await call('signup', 400, {...credentials, password:'short'});
  const {sid} = await call('signup', 201, credentials);
  await call('signup', 409, {...credentials, email:'alice@example.com'});
  await stop();
  await start();
  assert.equal((await call('me', 200, undefined, sid)).data.email, 'alice@example.com');
  assert.equal((await call('me', 200)).data.email, null);
  await call('logout', 200, {}, sid);
  assert.equal((await call('me', 200, undefined, sid)).data.email, null);
  await call('login', 401, {...credentials, password:'incorrect'});
  const login = await call('login', 200, credentials);
  assert.notEqual(login.sid, sid);
  assert.equal((await call('me', 200, undefined, login.sid)).data.email, 'alice@example.com');
});

test('boards persist and only their owner can access or change them', async t => {
  const {call, credentials, start, stop} = await setup(t);
  const alice = (await call('signup', 201, credentials)).sid;
  const bob = (await call('signup', 201, {...credentials, email:'bob@example.com'})).sid;
  const list = async sid => (await call('boards', 200, undefined, sid)).data;
  await call('boards', 401);
  await call('boards', 401, {name:'Anonymous'});
  for (const name of ['', '   ', 'a'.repeat(81), 42]) {
    await call('boards', 400, {name}, alice);
  }
  const home = (await call('boards', 201, {name:' Home ', owner_id:2}, alice)).data;
  const work = (await call('boards', 201, {name:'Work'}, alice)).data;
  assert.equal(home.name, 'Home');
  await stop();
  await start();
  assert.deepEqual(await list(alice), [work,home]);
  assert.deepEqual(await list(bob), []);
  const path = 'boards/' + home.id;
  await call(path, 404, undefined, bob);
  await call(path, 404, {name:'Changed'}, bob, {}, 'PATCH');
  await call(path, 404, {}, bob, {}, 'DELETE');
  assert.deepEqual((await call(path, 200, undefined, alice)).data, home);
  await call(path, 403, {}, alice, {Origin:'https://example.com'}, 'DELETE');
  await call(path, 400, {name:' '}, alice, {}, 'PATCH');
  await call(path, 200, {name:'Personal'}, alice, {}, 'PATCH');
  assert.equal((await list(alice))[1].name, 'Personal');
  await call(path, 200, {}, alice, {}, 'DELETE');
  await call(path, 404, undefined, alice);
  assert.deepEqual(await list(alice), [work]);
  await call('logout', 200, {}, alice);
  await call('boards', 401, undefined, alice);
});

test('lists stay ordered, private, and scoped to their board', async t => {
  const {call, credentials, start, stop} = await setup(t);
  const alice = (await call('signup', 201, credentials)).sid;
  const bob = (await call('signup', 201, {...credentials, email:'bob@example.com'})).sid;
  const board = async (name, sid) => 'boards/' + (await call('boards', 201, {name}, sid)).data.id;
  const home = await board('Home', alice);
  const path = home + '/lists';
  const other = await board('Work', alice) + '/lists';
  const bobs = await board('School', bob) + '/lists';
  const read = async () => (await call(path, 200, undefined, alice)).data.map(({id, name}) => ({id, name}));
  assert.deepEqual(await read(), []);
  await call(path, 401);
  await call(path, 404, undefined, bob);
  await call(path, 404, {name:'Test'}, bob);
  for (const name of [' ', 'a'.repeat(81), null]) await call(path, 400, {name}, alice);
  const first = (await call(path, 201, {name:' To do '}, alice)).data;
  const last = (await call(path, 201, {name:'Done'}, alice)).data;
  assert.equal(first.name, 'To do');
  const item = path + '/' + first.id;
  for (const [base, sid] of [[path,bob],[other,alice],[bobs,bob]]) {
    await call(base + '/' + first.id, 404, {name:'Changed'}, sid, {}, 'PATCH');
    await call(base + '/' + first.id, 404, {}, sid, {}, 'DELETE');
  }
  await call(item, 400, {name:''}, alice, {}, 'PATCH');
  assert.deepEqual(await read(), [first,last]);
  await call(item, 200, {name:'Next'}, alice, {}, 'PATCH');
  await stop();
  await start();
  assert.deepEqual(await read(), [{...first, name:'Next'},last]);
  await call(item, 200, {}, alice, {}, 'DELETE');
  assert.deepEqual(await read(), [last]);
  await call(home, 200, {}, alice, {}, 'DELETE');
  await call(path, 404, undefined, alice);
  assert.deepEqual((await call(other, 200, undefined, alice)).data, []);
});

test('cards persist in their list and only the board owner can manage them', async t => {
  const {call, credentials, start, stop} = await setup(t);
  const alice = (await call('signup', 201, credentials)).sid;
  const bob = (await call('signup', 201, {...credentials, email:'bob@example.com'})).sid;
  const create = async (path, name) => (await call(path, 201, {name}, alice)).data;
  const board = await create('boards', 'Home');
  const lists = 'boards/' + board.id + '/lists';
  const todo = await create(lists, 'To do');
  const done = await create(lists, 'Done');
  const path = lists + '/' + todo.id + '/cards';
  const other = lists + '/' + done.id + '/cards';
  await call(path, 401);
  await call(path, 404, undefined, bob);
  await call(path, 404, {name:'Test'}, bob);
  for (const name of [' ', 'x'.repeat(201), null]) await call(path, 400, {name}, alice);
  const first = await create(path, ' Buy bread ');
  const second = await create(path, 'Call Sam');
  assert.equal(first.name, 'Buy bread');
  const item = path + '/' + first.id;
  for (const [url, sid] of [[item, bob], [other + '/' + first.id, alice]]) {
    await call(url, 404, {name:'Changed'}, sid, {}, 'PATCH');
    await call(url, 404, {}, sid, {}, 'DELETE');
  }
  await call(item, 400, {name:''}, alice, {}, 'PATCH');
  assert.deepEqual((await call(path, 200, undefined, alice)).data, [first, second]);
  await call(item, 200, {name:'Buy rye bread'}, alice, {}, 'PATCH');
  await stop();
  await start();
  const rows = (await call(lists, 200, undefined, alice)).data;
  assert.deepEqual(rows[0].cards, [{...first, name:'Buy rye bread'}, second]);
  assert.deepEqual(rows[1].cards, []);
  await call(item, 200, {}, alice, {}, 'DELETE');
  assert.deepEqual((await call(path, 200, undefined, alice)).data, [second]);
  await call(lists + '/' + todo.id, 200, {}, alice, {}, 'DELETE');
  await call(path, 404, undefined, alice);
});

test('card moves persist, reject invalid destinations, and keep boards private', async t => {
  const {call, credentials, start, stop} = await setup(t);
  const alice = (await call('signup', 201, credentials)).sid;
  const bob = (await call('signup', 201, {...credentials, email:'bob@example.com'})).sid;
  const create = async (url, name, sid = alice) => (await call(url, 201, {name}, sid)).data.id;
  const lists = 'boards/' + await create('boards', 'Home') + '/lists';
  const first = await create(lists, 'Open');
  const last = await create(lists, 'Done');
  const outside = await create('boards/' + await create('boards', 'Other') + '/lists', 'Other');
  const privateList = await create('boards/' + await create('boards', 'Private', bob) + '/lists', 'Private', bob);
  const path = id => lists + '/' + id + '/cards';
  const a = await create(path(first), 'A');
  const b = await create(path(first), 'B');
  const c = await create(path(first), 'C');
  const move = (from, card, listId, beforeId, status = 200, sid = alice) =>
    call(path(from) + '/' + card, status, {listId, beforeId}, sid, {}, 'PUT');
  async function order(expected) {
    const rows = (await call(lists, 200, undefined, alice)).data;
    assert.deepEqual(rows.map(list => list.cards.map(card => card.name)), expected);
  }
  await move(first, c, first, a);
  await order([['C','A','B'], []]);
  await move(first, c, first, null);
  await move(first, b, last, null);
  await move(first, a, last, b);
  await order([['C'], ['A','B']]);
  await move(first, c, last, c, 400);
  await move(first, c, last, 999, 409);
  await move(first, c, outside, null, 409);
  await move(first, c, privateList, null, 409);
  await move(first, c, last, null, 404, bob);
  await move(first, c, last, null, 401, '');
  await move(first, a, last, null, 409);
  await move(last, b, last, a);
  await create(path(last), 'D');
  await stop();
  await start();
  await order([['C'], ['B','A','D']]);
});

test('card details survive edits, moves and restarts and can be cleared', async t => {
  const {call, credentials, start, stop} = await setup(t);
  const owner = (await call('signup', 201, credentials)).sid;
  const other = (await call('signup', 201, {...credentials, email:'other@example.com'})).sid;
  const create = async (path, name) => (await call(path, 201, {name}, owner)).data.id;
  const lists = 'boards/' + await create('boards', 'Projects') + '/lists';
  const from = await create(lists, 'Open');
  const to = await create(lists, 'Closed');
  const cards = id => lists + '/' + id + '/cards';
  const details = {
    description:'Pack lunch\nMeet at the trailhead', dueDate:'2028-02-29',
    labels:['Outdoor', 'Family'], checklist:[{text:'Water',done:true}, {text:'Map',done:false}]
  };
  const card = (await call(cards(from), 201, {name:'Hike', details}, owner)).data;
  assert.deepEqual(card.details, details);
  const path = cards(from) + '/' + card.id;
  const patch = (data, status = 200, cookie = owner) => call(path, status, {name:'Walk', ...data}, cookie, {}, 'PATCH');
  await call(cards(from), 404, undefined, other);
  await patch({details}, 404, other);
  for (const invalid of [{dueDate:'2027-02-29'}, {labels:['']}, {checklist:[{text:'Map',done:1}]}, {description:'x'.repeat(5001)}]) {
    await patch({details:{...details,...invalid}}, 400);
  }
  assert.deepEqual((await patch({})).data.details, details);
  details.checklist[1].done = true;
  await patch({details});
  const moved = await call(path, 200, {listId:to, beforeId:null}, owner, {}, 'PUT');
  assert.deepEqual(moved.data[0].cards[0].details, details);
  await stop();
  await start();
  assert.deepEqual((await call(lists, 200, undefined, owner)).data[1].cards[0].details, details);
  const empty = {description:'', dueDate:'', labels:[], checklist:[]};
  await call(cards(to) + '/' + card.id, 200, {name:'Walk', details:empty}, owner, {}, 'PATCH');
  assert.deepEqual((await call(cards(to), 200, undefined, owner)).data[0].details, empty);
});
