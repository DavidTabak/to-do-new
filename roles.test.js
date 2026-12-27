import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './testSupport.js';

test('roles come from the owner, restrict every write, and can be changed or revoked', async t => {
  const {signup, request, start, stop} = await setup(t);
  const owner = await signup('owner@example.com');
  const email = 'member@example.com';
  const member = await signup(email);
  const board = await request(owner, 'boards', {name:'Trips'});
  const path = 'boards/' + board.id;
  assert.equal(board.role, 'owner');
  await request(owner, path + '/invitations', {email, role:'owner'}, 400);
  const invite = await request(owner, path + '/invitations', {email, role:'viewer'});
  await request(member, 'invitations/' + invite.id, {action:'accept', role:'owner'}, 200);
  const {members} = await request(owner, path + '/members');
  assert.deepEqual(members.map(person => person.role), ['owner','viewer']);
  const resource = path + '/members/' + members[1].id;
  const change = (sid, role, status) => request(sid, resource, {role}, status, 'PATCH');
  const lists = path + '/lists';
  const list = lists + '/' + (await request(owner, lists, {name:'Next'})).id;
  const cards = list + '/cards';
  const card = cards + '/' + (await request(owner, cards, {name:'Plan'})).id;
  assert.equal((await request(member, lists))[0].cards[0].name, 'Plan');
  for (const url of [path, list, card]) {
    await request(member, url, {name:'Forbidden'}, 403, 'PATCH');
    await request(member, url, {}, 403, 'DELETE');
  }
  await request(member, lists, {name:'Forbidden'}, 403);
  await request(member, cards, {name:'Forbidden'}, 403);
  await request(member, card, {listId:1, beforeId:null}, 403, 'PUT');
  await change(member, 'editor', 403);
  await change(owner, 'owner', 400);
  await request(owner, path + '/members/' + members[0].id, {role:'viewer'}, 400, 'PATCH');
  await change(owner, 'editor', 200);
  await stop();
  await start();
  assert.equal((await request(member, path)).role, 'editor');
  await request(member, card, {name:'Edited'}, 200, 'PATCH');
  await request(member, list, {name:'Updated'}, 200, 'PATCH');
  await request(member, path, {name:'Forbidden'}, 403, 'PATCH');
  await request(member, resource, {}, 403, 'DELETE');
  await change(owner, 'viewer', 200);
  await request(member, lists, {name:'Forbidden'}, 403);
  await request(owner, resource, {}, 200, 'DELETE');
  await request(member, path, undefined, 404);
  assert.deepEqual(await request(member, 'boards'), []);
});
