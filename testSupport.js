import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { makeServer } from './server.js';

export async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'taskflow-test-'));
  let server;
  const clients = [];
  async function start() {
    server = makeServer(join(dir, 'test.sqlite')).listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  function stop() {
    for (const client of clients) client.terminate();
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
  const signup = async email => (await call('signup', 201, {...credentials, email})).sid;
  const request = async (sid, path, body, status = body ? 201 : 200, method) =>
    (await call(path, status, body, sid, {}, method)).data;
  async function sharedBoard() {
    const owner = await signup('owner@example.com');
    const editor = await signup('editor@example.com');
    const viewer = await signup('viewer@example.com');
    const path = 'boards/' + (await request(owner, 'boards', {name:'Project'})).id;
    for (const [sid, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
      const invite = await request(owner, path + '/invitations', {email:role + '@example.com', role});
      await request(sid, 'invitations/' + invite.id, {action:'accept'}, 200);
    }
    const lists = path + '/lists';
    const from = (await request(owner, lists, {name:'Open'})).id;
    const to = (await request(owner, lists, {name:'Done'})).id;
    const {members} = await request(owner, path + '/members');
    return {owner, editor, viewer, path, members, lists, from, to, cards:lists + '/' + from + '/cards'};
  }
  async function connect(cookie, origin) {
    const host = '127.0.0.1:' + server.address().port;
    const client = new WebSocket('ws://' + host + '/live', {
      headers:{cookie}, origin:origin ?? 'http://' + host
    });
    clients.push(client);
    await once(client, 'open');
    return client;
  }
  return {call, credentials, start, stop, signup, request, sharedBoard, connect};
}
