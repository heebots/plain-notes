import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { once } from 'node:events';
import { startServer } from '../src/server.mjs';
import { settings } from '../src/settings.mjs';
import { unzip } from '../src/zip.mjs';
import { Vault } from '../src/vault.mjs';

test('a retired provider leaves the saved vault path intact', t => {
  const root = mkdtempSync(join(tmpdir(), 'plain-old-provider-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const vault = join(root, 'existing notes');
  writeFileSync(join(root, 'settings.json'), JSON.stringify({vault, provider: 'retired-provider'}));
  const config = settings({PLAIN_NOTES_DATA: root});
  assert.equal(config.current(), vault);
  assert.equal(config.provider(), '');
});

test('HTTP session, note CRUD, attachments, import batch, and ZIP export', async t => {
  const root = mkdtempSync(join(tmpdir(), 'plain-http-'));
  const config = settings({PLAIN_NOTES_DATA: root});
  const seed = new Vault(config.current());
  const expired = seed.create({title: 'Expired', deleted: true, deletedAt: '2000-01-01'}, true);
  seed.db.close();
  const {server, token, origin} = await startServer(config);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    rmSync(root, {recursive: true, force: true});
  });
  const call = (path, options = {}) => fetch(origin + path, {...options, headers: {'X-Plain-Notes': token, ...options.headers}});
  const json = (path, method, value) => call(path, {method, body: JSON.stringify(value), headers: {'Content-Type': 'application/json'}});
  assert.equal((await call('/api/notes/' + expired.id)).status, 404);
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await page.text(), new RegExp(token));
  assert.equal((await fetch(origin + '/api/notes')).status, 403);
  assert.equal((await call('/api/notes', {headers: {Origin: 'https://elsewhere.example'}})).status, 403);
  assert.equal((await call('/api/notes', {headers: {'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate'}})).status, 403);
  const navigate = await new Promise(resolve => request(origin, {headers: {'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate'}}, response => {
    response.resume();
    resolve(response.statusCode);
  }).end());
  assert.equal(navigate, 200);
  const foreignHost = await new Promise(resolve => request(origin, {headers: {Host: 'elsewhere.example'}}, response => {
    response.resume();
    resolve(response.statusCode);
  }).end());
  assert.equal(foreignHost, 403);
  const file = await (await call('/api/files', {method: 'POST', body: 'asset', headers: {'X-Filename': encodeURIComponent('한글.txt')}})).json();
  const created = await json('/api/notes', 'POST', {title: '회의', body: '한국어 검색', attachments: [file]});
  assert.equal(created.status, 201);
  const note = await created.json();
  const path = '/api/notes/' + note.id;
  const listed = await (await call('/api/notes?q=' + encodeURIComponent('검색'))).json();
  assert.equal(listed.notes[0].id, note.id);
  assert.equal((await (await call('/api/files/' + file.hash)).text()), 'asset');
  assert.equal((await json(path, 'PATCH', {patch: {body: 'bad'}, revision: 'stale'})).status, 409);
  assert.equal((await json(path, 'PATCH', {patch: {body: 'revised'}, revision: note.revision})).status, 200);
  const bytes = Buffer.from('Folder import works');
  const manifest = Buffer.from(JSON.stringify([{path: 'Notebook/Daily.txt', size: bytes.length}]));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(manifest.length);
  const imported = await call('/api/import-batch', {method: 'POST', body: Buffer.concat([size, manifest, bytes])});
  assert.equal(imported.status, 201);
  assert.equal((await imported.json()).imported, 1);
  assert.equal((await (await call('/api/notes?q=Folder')).json()).notes[0].folder, 'Notebook');
  const backup = await call('/api/export');
  assert.equal(backup.status, 200);
  assert.equal(unzip(Buffer.from(await backup.arrayBuffer())).size, 3);
  const selected = await json('/api/export', 'POST', {ids: [note.id]});
  assert.equal(selected.status, 200);
  assert.match(selected.headers.get('content-disposition'), /Plain-Notes-Selected\.zip/);
  assert.deepEqual([...unzip(Buffer.from(await selected.arrayBuffer())).keys()], ['notes/' + note.id + '.md', 'files/' + file.hash]);
  assert.equal((await json('/api/export', 'POST', {ids: []})).status, 400);
  const html = await json('/api/export', 'POST', {ids: [note.id], format:'html'});
  assert.match(html.headers.get('content-disposition'), /Plain-Notes-Selected-html\.zip/);
  const htmlItems = unzip(Buffer.from(await html.arrayBuffer()));
  assert.ok([...htmlItems.keys()].some(path => path.endsWith('.html')));
  assert.equal((await json('/api/export', 'POST', {format:'invalid'})).status, 400);
  const latest = await (await call(path)).json();
  const deleted = await (await json(path, 'PATCH', {patch: {deleted: true}, revision: latest.revision})).json();
  assert.equal(deleted.deleted, true);
  assert.equal((await (await call('/api/notes?trash=1')).json()).notes[0].id, note.id);
  const preview = await (await call('/api/trash')).json();
  assert.equal(preview.count, 1);
  const added = await (await json('/api/notes', 'POST', {title: 'New Trash item'})).json();
  const addedPath = '/api/notes/' + added.id;
  await json(addedPath, 'PATCH', {patch: {deleted: true}, revision: added.revision});
  assert.equal((await json('/api/trash', 'DELETE', {revision: preview.revision})).status, 409);
  assert.equal((await (await call('/api/notes?trash=1&q=unmatched')).json()).trashCount, 2);
  const confirmed = await (await call('/api/trash')).json();
  assert.equal((await (await json('/api/trash', 'DELETE', confirmed)).json()).deleted.length, 2);
  assert.equal((await call(path)).status, 404);
  assert.equal((await call(addedPath)).status, 404);
  assert.equal((await (await call('/api/notes')).json()).notes.length, 1);
  const current = (await call('/api/settings')).headers.get('X-Plain-Vault');
  const started = once(server, 'request');
  const upload = request(origin + '/api/notes', {
    method: 'POST',
    headers: {'X-Plain-Notes':token, 'X-Plain-Vault':current, 'Content-Type':'application/json'},
  });
  const pendingResponse = once(upload, 'response');
  upload.write('{"title":');
  await started;
  const changed = await json('/api/settings', 'POST', {path: join(root, 'new vault')});
  upload.end('"Late note"}');
  const [late] = await pendingResponse;
  late.resume();
  assert.equal(late.statusCode, 412);
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('X-Plain-Vault'), current);
  assert.equal((await call('/api/notes', {headers: {'X-Plain-Vault': current}})).status, 412);
  const folder = await json('/api/folders', 'POST', {name: 'Empty folder'});
  assert.equal(folder.status, 201);
  assert.deepEqual(await folder.json(), {name: 'Empty folder'});
  const newVault = await (await call('/api/notes')).json();
  assert.deepEqual(newVault.folders, ['Empty folder']);
  assert.deepEqual(newVault.notes, []);
  const absent = join(root, 'not downloaded');
  assert.equal((await json('/api/settings', 'POST', {path:absent, provider:'google', mode:'open'})).status, 400);
  const cloud = join(root, 'cloud sample');
  assert.equal((await json('/api/settings', 'POST', {path:cloud, provider:'google', mode:'create'})).status, 200);
  assert.equal((await json('/api/settings', 'POST', {path:cloud, provider:'google', mode:'create'})).status, 409);
  const opened = await json('/api/settings', 'POST', {path:cloud, provider:'google', mode:'open'});
  assert.equal(opened.status, 200);
  assert.equal((await opened.json()).provider, 'google');
  assert.equal(settings({PLAIN_NOTES_DATA: root}).provider(), 'google');
});


test('the app started for a window stops soon after its last window closes, but not on reload', async t => {
  const root = mkdtempSync(join(tmpdir(), 'plain-notes-close-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const config = settings({PLAIN_NOTES_VAULT: join(root, 'vault'), PLAIN_NOTES_DATA: join(root, 'data')});
  const {server, token, origin} = await startServer(config, 0, {idleShutdown: 15 * 60_000});
  t.after(() => { if (server.listening) server.close(); });
  const beat = id => fetch(origin + '/api/heartbeat', {method: 'POST', headers: {'X-Plain-Notes': token, 'Content-Type': 'application/json'}, body: JSON.stringify({window: id})});
  const close = (id, sentToken = token) => fetch(origin + '/api/closing', {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: JSON.stringify({token: sentToken, window: id})});
  const closed = once(server, 'close');

  // A wrong token cannot close the app.
  assert.equal((await close('window-a', 'x'.repeat(token.length))).status, 403);
  // Two windows; closing one keeps the app running.
  await beat('window-a'); await beat('window-b');
  assert.equal((await close('window-a')).status, 204);
  await new Promise(resolve => setTimeout(resolve, 5600));
  assert.equal(server.listening, true);
  // Closing the last window and reloading (a new window checks in) keeps it running.
  assert.equal((await close('window-b')).status, 204);
  await beat('window-c');
  await new Promise(resolve => setTimeout(resolve, 5600));
  assert.equal(server.listening, true);
  // Closing the last window for good stops the app a few seconds later.
  assert.equal((await close('window-c')).status, 204);
  await closed;
});
