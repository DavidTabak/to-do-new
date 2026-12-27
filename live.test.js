import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setup } from './testSupport.js';

test('WebSocket upgrades require the app origin and an active session', async t => {
  const {connect, signup, request} = await setup(t);
  const owner = await signup('alice@example.com');
  await assert.rejects(connect(''), /401/);
  await assert.rejects(connect(owner, 'https://example.org'), /403/);
  const client = await connect(owner);
  const closed = once(client, 'close', {signal:AbortSignal.timeout(3000)});
  await request(owner, 'logout', {}, 200);
  assert.equal((await closed)[0], 1008);
  await assert.rejects(connect(owner), /401/);
});

test('only members receive board updates, including moves, comments and removal', async t => {
  const {sharedBoard, connect, signup, request} = await setup(t);
  const {owner, editor, viewer, path, cards, members, to} = await sharedBoard();
  const outsider = await signup('other@example.com');
  const observer = await connect(viewer);
  const stranger = await connect(outsider);
  const received = [];
  const other = [];
  observer.on('message', data => received.push(JSON.parse(data)));
  stranger.on('message', data => other.push(JSON.parse(data)));
  const boardId = Number(path.split('/')[1]);
  const update = async (fn, type = 'board') => {
    const next = once(observer, 'message', {signal:AbortSignal.timeout(3000)});
    const result = await fn();
    assert.deepEqual(JSON.parse((await next)[0]), {type, boardId});
    return result;
  };
  const card = await update(() => request(editor, cards, {name:'New'}));
  const url = cards + '/' + card.id;
  await update(() => request(owner, url + '/comments', {text:'Hello'}));
  await update(() => request(editor, url, {listId:to, beforeId:null}, 200, 'PUT'));
  await update(() => request(owner, path + '/members/' + members[2].id, {}, 200, 'DELETE'), 'removed');
  await request(owner, path, {name:'Private'}, 200, 'PATCH');
  // Round-trip on each socket so assertions include any outstanding messages.
  for (const client of [observer, stranger]) {
    const pong = once(client, 'pong', {signal:AbortSignal.timeout(3000)});
    client.ping();
    await pong;
  }
  assert.equal(received.length, 4);
  assert.deepEqual(other, []);
});
