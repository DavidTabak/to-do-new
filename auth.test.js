import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from './server.js';

test('email authentication and persistent sessions', async t => {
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
  async function call(action, expected, body, cookie = '', headers = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + action, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: {'Content-Type':'application/json', cookie, ...headers}
    });
    assert.equal(response.status, expected);
    return {data: await response.json(), sid: response.headers.get('set-cookie')?.split(';')[0]};
  }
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
