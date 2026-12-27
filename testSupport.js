import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from './server.js';

export async function setup(t) {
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
  const signup = async email => (await call('signup', 201, {...credentials, email})).sid;
  const request = async (sid, path, body, status = body ? 201 : 200, method) =>
    (await call(path, status, body, sid, {}, method)).data;
  return {call, credentials, start, stop, signup, request};
}
