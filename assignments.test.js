import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './testSupport.js';

test('assign multiple current members, keep assignments on moves, clear them on removal', async t => {
  const {sharedBoard, signup, request, start, stop} = await setup(t);
  const {owner, editor, viewer, path, members, lists, to, cards} = await sharedBoard();
  const [alice, bob, chris] = members;
  const name = 'Lunch';
  const assigned = {name, assigneeIds:[chris.id, alice.id]};
  const outsider = await signup('outsider@example.com');
  const other = await request(outsider, 'boards', {name:'Private'});
  const [guest] = (await request(outsider, 'boards/' + other.id + '/members')).members;
  await request(owner, path + '/invitations', {email:guest.email});
  for (const assigneeIds of [[guest.id], [bob.id,bob.id], null, ['1'], {}, [0]]) {
    await request(owner, cards, {name, assigneeIds}, 400);
  }
  assert.deepEqual(await request(owner, cards), []);
  const card = await request(editor, cards, assigned);
  assert.deepEqual(card.assignees.map(user => user.email), [alice.email, chris.email]);
  const url = cards + '/' + card.id;
  await request(viewer, url, assigned, 403, 'PATCH');
  await request(owner, url, {name:'Should fail', assigneeIds:[guest.id]}, 400, 'PATCH');
  assert.deepEqual(await request(owner, cards), [card]);
  await request(owner, url, {name:'Next'}, 200, 'PATCH');
  const moved = await request(editor, url, {listId:to, beforeId:null}, 200, 'PUT');
  assert.deepEqual(moved[0].cards[0].assignees, card.assignees);
  await stop();
  await start();
  const destination = lists + '/' + to + '/cards';
  assert.deepEqual((await request(viewer, destination))[0].assignees, card.assignees);
  await request(owner, path + '/members/' + chris.id, {}, 200, 'DELETE');
  assert.deepEqual((await request(owner, destination))[0].assignees, [card.assignees[0]]);
  const cleared = await request(editor, destination + '/' + card.id, {name, assigneeIds:[]}, 200, 'PATCH');
  assert.deepEqual(cleared, {id:card.id, name});
});
