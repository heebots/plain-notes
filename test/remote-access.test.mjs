import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { startServer } from '../src/server.mjs';
import { settings } from '../src/settings.mjs';
import { remoteOrigin } from '../src/remote.mjs';

const publicOrigin = 'https://notes.example.ts.net';
// Send a request the way a reverse proxy would: to the loopback port, with forwarding headers.
function call(port, path, {method = 'GET', headers = {}, body} = {}) {
  const all = Object.fromEntries(Object.entries({'X-Forwarded-For': '100.64.0.7', 'X-Forwarded-Host': 'notes.example.ts.net', ...headers}).filter(([, value]) => value !== undefined));
  return new Promise((resolve, reject) => {
    const req = request({host: '127.0.0.1', port, path, method, headers: all}, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString()}));
    });
    req.on('error', reject);
    req.end(body);
  });
}
async function app() {
  const data = mkdtempSync(join(tmpdir(), 'plain-notes-remote-'));
  const started = await startServer(settings({PLAIN_NOTES_DATA: data}), 0, {remotePort: 0});
  const local = (path, init = {}) => fetch(started.origin + '/api/' + path, {...init, headers: {'X-Plain-Notes': started.token, 'Content-Type': 'application/json', ...init.headers}});
  return {...started, local};
}
async function enable(env) {
  const response = await env.local('remote', {method: 'POST', body: JSON.stringify({origin: publicOrigin, enabled: true})});
  const state = await response.json();
  assert.equal(response.status, 200);
  assert.ok(state.port);
  return state.port;
}
async function pair(env, port) {
  const {code} = await (await env.local('remote/pairing', {method: 'POST', body: '{}'})).json();
  const paired = await call(port, '/api/pair', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: publicOrigin}, body: JSON.stringify({code, name: 'Phone'})});
  assert.equal(paired.status, 201, paired.text);
  const cookie = paired.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
  return cookie.split(';')[0];
}
const sessionOf = page => page.match(/name="plain-notes-session" content="([a-f0-9]{64})"/)?.[1];

test('remote addresses must be https origins without a path', () => {
  assert.equal(remoteOrigin('https://pc.tailnet.ts.net/'), 'https://pc.tailnet.ts.net');
  for (const value of ['http://pc.example', 'https://pc.example/notes', 'https://user:pw@pc.example', 'ftp://x', 'nonsense']) {
    assert.throws(() => remoteOrigin(value), {status: 400});
  }
});

test('the remote port stays closed until access is turned on', async () => {
  const env = await app();
  try {
    assert.equal(env.remote.server.listening, false);
    const state = await (await env.local('remote')).json();
    assert.equal(state.enabled, false);
    assert.equal(state.port, null);
  } finally { env.server.close(); }
});

test('an unpaired device only sees the pairing page and cannot use the API', async () => {
  const env = await app();
  try {
    const port = await enable(env);
    const page = await call(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.text, /pairForm/);
    assert.equal(sessionOf(page.text), undefined);
    assert.equal(page.headers['strict-transport-security'], 'max-age=31536000');
    assert.equal((await call(port, '/api/notes', {headers: {'X-Plain-Notes': env.token}})).status, 401);
    assert.equal((await call(port, '/api/notes')).status, 401);
  } finally { env.server.close(); }
});

test('pairing issues a device cookie that unlocks the app on that device', async () => {
  const env = await app();
  try {
    const port = await enable(env);
    await env.local('notes', {method: 'POST', body: JSON.stringify({title: 'Shared', body: 'from the PC'})});
    const cookie = await pair(env, port);
    const page = await call(port, '/', {headers: {Cookie: cookie}});
    const session = sessionOf(page.text);
    assert.ok(session);
    assert.notEqual(session, env.token);
    assert.match(page.text, /name="plain-notes-mode" content="remote"/);
    const notes = await call(port, '/api/notes', {headers: {Cookie: cookie, 'X-Plain-Notes': session}});
    assert.equal(notes.status, 200);
    assert.equal(JSON.parse(notes.text).notes[0].title, 'Shared');
    // The cookie alone is not enough: the page's session header is required too.
    assert.equal((await call(port, '/api/notes', {headers: {Cookie: cookie}})).status, 403);
    // The local token does not work on the remote port.
    assert.equal((await call(port, '/api/notes', {headers: {Cookie: cookie, 'X-Plain-Notes': env.token}})).status, 403);
  } finally { env.server.close(); }
});

test('paired devices cannot administer the server', async () => {
  const env = await app();
  try {
    const port = await enable(env);
    const cookie = await pair(env, port);
    const session = sessionOf((await call(port, '/', {headers: {Cookie: cookie}})).text);
    const headers = {Cookie: cookie, 'X-Plain-Notes': session, 'Content-Type': 'application/json', Origin: publicOrigin};
    for (const [method, path] of [['POST', '/api/quit'], ['POST', '/api/settings'], ['GET', '/api/remote'], ['POST', '/api/remote/pairing'], ['POST', '/api/remote']]) {
      assert.equal((await call(port, path, {method, headers, body: '{}'})).status, 403, method + ' ' + path);
    }
    assert.equal(env.server.listening, true);
    const config = JSON.parse((await call(port, '/api/settings', {headers})).text);
    assert.equal(config.path, '');
  } finally { env.server.close(); }
});

test('cross-site requests and foreign origins are rejected on the remote port', async () => {
  const env = await app();
  try {
    const port = await enable(env);
    const cookie = await pair(env, port);
    const session = sessionOf((await call(port, '/', {headers: {Cookie: cookie}})).text);
    const evil = await call(port, '/api/notes', {method: 'POST', headers: {Cookie: cookie, 'X-Plain-Notes': session, 'Content-Type': 'application/json', Origin: 'https://evil.example'}, body: '{}'});
    assert.equal(evil.status, 403);
    const crossSite = await call(port, '/api/notes', {headers: {Cookie: cookie, 'X-Plain-Notes': session, 'Sec-Fetch-Site': 'cross-site'}});
    assert.equal(crossSite.status, 403);
  } finally { env.server.close(); }
});

test('pairing codes are single use, expire after five wrong attempts, and devices can be removed', async () => {
  const env = await app();
  try {
    const port = await enable(env);
    const pairWith = code => call(port, '/api/pair', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({code})});
    assert.equal((await pairWith('AAAA-AAAA')).status, 410);
    const {code} = await (await env.local('remote/pairing', {method: 'POST', body: '{}'})).json();
    for (let i = 0; i < 5; i++) assert.equal((await pairWith('WRNG-CODE')).status, 401);
    assert.equal((await pairWith(code)).status, 410);
    const cookie = await pair(env, port);
    assert.equal((await pairWith(code)).status, 410);
    const {devices} = await (await env.local('remote')).json();
    assert.equal(devices.length, 1);
    assert.equal(devices[0].name, 'Phone');
    assert.equal((await env.local('remote/devices/' + devices[0].id, {method: 'DELETE'})).status, 200);
    const after = await call(port, '/', {headers: {Cookie: cookie}});
    assert.match(after.text, /pairForm/);
  } finally { env.server.close(); }
});

test('turning access off closes the remote port', async () => {
  const env = await app();
  try {
    await enable(env);
    await env.local('remote', {method: 'POST', body: JSON.stringify({enabled: false})});
    assert.equal(env.remote.server.listening, false);
  } finally { env.server.close(); }
});

test('the local port refuses requests that came through a reverse proxy', async () => {
  const env = await app();
  try {
    const port = Number(new URL(env.origin).port);
    const page = await call(port, '/', {headers: {Host: '127.0.0.1:' + port}});
    assert.equal(page.status, 403);
    assert.equal(sessionOf(page.text), undefined);
    const tailscale = await call(port, '/', {headers: {Host: '127.0.0.1:' + port, 'X-Forwarded-For': undefined, 'X-Forwarded-Host': undefined, 'Tailscale-User-Login': 'me@example.com'}});
    assert.equal(tailscale.status, 403);
  } finally { env.server.close(); }
});

test('remote settings survive a restart and paired devices stay paired', async () => {
  const data = mkdtempSync(join(tmpdir(), 'plain-notes-remote-restart-'));
  const first = await startServer(settings({PLAIN_NOTES_DATA: data}), 0, {remotePort: 0});
  const local = (env, path, init = {}) => fetch(env.origin + '/api/' + path, {...init, headers: {'X-Plain-Notes': env.token, 'Content-Type': 'application/json'}});
  const firstPort = (await (await local(first, 'remote', {method: 'POST', body: JSON.stringify({origin: publicOrigin, enabled: true})})).json()).port;
  const cookie = await pair({local: (path, init) => local(first, path, init)}, firstPort);
  first.server.close();
  const second = await startServer(settings({PLAIN_NOTES_DATA: data}), 0, {remotePort: 0});
  try {
    await second.remote.ready();
    const port = second.remote.server.address().port;
    const page = await call(port, '/', {headers: {Cookie: cookie}});
    assert.ok(sessionOf(page.text));
  } finally { second.server.close(); }
});
