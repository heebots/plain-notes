import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.mjs';
import { vaultStore, syncService } from '../src/sync.mjs';
import { driveClient } from '../app/drive-client.mjs';
import { syncOnce } from '../app/sync-core.mjs';
import { fakeDrive } from './fake-drive.mjs';

// One "device": its own vault folder and sync state, talking to the shared fake Drive.
function device(drive, name) {
  const root = mkdtempSync(join(tmpdir(), 'plain-notes-' + name + '-'));
  const vault = new Vault(join(root, 'vault'));
  const store = vaultStore(() => vault, join(root, 'sync-state.json'));
  let current = '';
  const client = driveClient({token: async force => (current = force || !current ? drive.issue() : current), base: drive.base});
  return {vault, root, store, drive: client, sync: () => syncOnce(store, client, {device: name}), list: () => vault.list(''), trash: () => vault.list('', true)};
}
const files = vault => readdirSync(join(vault.root, 'files'));
const history = vault => readdirSync(join(vault.root, 'history'));

test('a note written on one device appears on the other', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const image = pc.vault.addFile('photo.png', Buffer.from('pixels'));
    pc.vault.createFolder('Work');
    pc.vault.create({title: 'Meeting', body: 'agenda', folder: 'Work', attachments: [image]});
    const first = await pc.sync();
    assert.equal(first.uploaded, 3);
    await phone.sync();
    phone.vault.refresh();
    assert.equal(phone.list()[0].title, 'Meeting');
    assert.deepEqual(files(phone.vault), [image.hash]);
    assert.deepEqual(phone.vault.listFolders(), ['Work']);
    assert.equal(drive.byName('notes').length, 1, 'one vault folder layout in Drive');
  } finally { await drive.close(); }
});

test('edits flow both ways and unchanged notes are not transferred again', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const note = pc.vault.create({title: 'List', body: 'one'});
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    phone.vault.update(note.id, {body: 'one two'}, phone.vault.get(note.id).revision);
    await phone.sync();
    const back = await pc.sync();
    assert.equal(back.downloaded, 1);
    pc.vault.refresh();
    assert.equal(pc.vault.get(note.id).body, 'one two');
    const quiet = await pc.sync();
    assert.deepEqual(quiet, {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0});
  } finally { await drive.close(); }
});

test('editing the same note on two devices keeps both versions', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const note = pc.vault.create({title: 'Plan', body: 'base'});
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    pc.vault.update(note.id, {body: 'from pc'}, pc.vault.get(note.id).revision);
    phone.vault.update(note.id, {body: 'from phone'}, phone.vault.get(note.id).revision);
    await pc.sync();
    const result = await phone.sync();
    assert.equal(result.conflicts, 1);
    phone.vault.refresh();
    assert.equal(phone.vault.get(note.id).body, 'from phone');
    const copy = [...phone.vault.notes.values()].find(item => item.fileConflict);
    assert.equal(copy.body, 'from pc');
    await pc.sync();
    pc.vault.refresh();
    assert.equal(pc.vault.get(note.id).body, 'from phone');
    assert.equal([...pc.vault.notes.values()].find(item => item.fileConflict).body, 'from pc');
  } finally { await drive.close(); }
});

test('deleting forever removes the note, its history and attachments everywhere', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const secret = pc.vault.addFile('secret.pdf', Buffer.from('confidential'));
    let note = pc.vault.create({title: 'Private', body: 'v1', attachments: [secret]});
    note = pc.vault.update(note.id, {body: 'v2'}, note.revision);
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    phone.vault.update(note.id, {body: 'v3'}, phone.vault.get(note.id).revision);
    await phone.sync(); await pc.sync();
    pc.vault.refresh();
    note = pc.vault.update(note.id, {deleted: true}, pc.vault.get(note.id).revision);
    await pc.sync(); await phone.sync();
    pc.vault.deleteForever(note.id, note.revision);
    const removed = await pc.sync();
    assert.equal(removed.deletedThere, 2);
    assert.equal([...drive.files.values()].filter(file => file.data).length, 0, 'nothing left in Drive');
    const gone = await phone.sync();
    assert.equal(gone.deletedHere, 2);
    phone.vault.refresh();
    assert.equal(phone.trash().length, 0);
    assert.deepEqual(files(phone.vault), []);
    assert.equal(history(phone.vault).filter(name => name.startsWith(note.id)).length, 0, 'history removed on the other device');
  } finally { await drive.close(); }
});

test('a note edited on one device while deleted on another is kept', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    let note = pc.vault.create({title: 'Keep me', body: 'x'});
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    phone.vault.update(note.id, {body: 'still needed'}, phone.vault.get(note.id).revision);
    note = pc.vault.update(note.id, {deleted: true}, pc.vault.get(note.id).revision);
    pc.vault.deleteForever(note.id, note.revision);
    await pc.sync();
    await phone.sync();
    await pc.sync();
    pc.vault.refresh();
    assert.equal(pc.vault.get(note.id).body, 'still needed');
  } finally { await drive.close(); }
});

test('trash state syncs, and restoring on another device works', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    let note = pc.vault.create({title: 'Old', body: 'x'});
    await pc.sync(); await phone.sync();
    note = pc.vault.update(note.id, {deleted: true}, note.revision);
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    assert.equal(phone.trash().length, 1);
    phone.vault.update(note.id, {deleted: false}, phone.vault.get(note.id).revision);
    await phone.sync(); await pc.sync();
    pc.vault.refresh();
    assert.equal(pc.list().length, 1);
  } finally { await drive.close(); }
});

test('large attachments use resumable upload and many files page correctly', async () => {
  const drive = await fakeDrive({pageSize: 2});
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const big = pc.vault.addFile('video.bin', Buffer.alloc(6 * 1024 * 1024, 7));
    pc.vault.create({title: 'Big', body: '', attachments: [big]});
    for (let i = 0; i < 7; i++) pc.vault.create({title: 'n' + i, body: String(i)});
    await pc.sync();
    assert.equal(drive.stats.resumable, 1);
    await phone.sync();
    phone.vault.refresh();
    assert.equal(phone.list().length, 8);
    assert.equal(phone.vault.readFile(big.hash).length, 6 * 1024 * 1024);
  } finally { await drive.close(); }
});

test('expired access tokens are refreshed once', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc');
    pc.vault.create({title: 'a', body: 'b'});
    await pc.sync();
    drive.expireTokens();
    pc.vault.create({title: 'c', body: 'd'});
    const result = await pc.sync();
    assert.equal(result.uploaded, 1);
    assert.ok(drive.stats.unauthorized >= 1);
  } finally { await drive.close(); }
});

test('the desktop service signs in, syncs, and can delete the Drive copy on disconnect', async () => {
  const drive = await fakeDrive();
  try {
    const data = mkdtempSync(join(tmpdir(), 'plain-notes-service-'));
    const vault = new Vault(join(data, 'vault'));
    vault.create({title: 'Hello', body: 'world'});
    const service = syncService({data}, () => vault, {client: {clientId: 'desktop-client', clientSecret: 'x'}, urls: drive.urls, driveBase: drive.base});
    try {
      assert.deepEqual([service.status().configured, service.status().connected], [true, false]);
      const url = new URL(service.begin('http://127.0.0.1:43147/oauth/callback'));
      assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      const state = url.searchParams.get('state');
      await assert.rejects(service.complete(new URL('http://127.0.0.1:43147/oauth/callback?code=good-code&state=wrong')));
      service.begin('http://127.0.0.1:43147/oauth/callback');
      const retry = new URL(service.begin('http://127.0.0.1:43147/oauth/callback'));
      await service.complete(new URL('http://127.0.0.1:43147/oauth/callback?code=good-code&state=' + retry.searchParams.get('state')));
      assert.notEqual(state, retry.searchParams.get('state'));
      assert.equal(service.status().connected, true);
      const account = JSON.parse(readFileSync(join(data, 'google-account.json'), 'utf8'));
      assert.equal(account.refreshToken, 'refresh-1');
      const status = await service.run();
      assert.equal(status.lastError, '');
      assert.ok([...drive.files.values()].some(file => file.data));
      const {removed} = await service.disconnect({deleteCloud: true});
      assert.equal(removed, 1);
      assert.equal(drive.files.size, 0);
      assert.equal(existsSync(join(data, 'google-account.json')), false);
      assert.equal(service.status().connected, false);
      assert.equal(vault.list('')[0].title, 'Hello', 'the local copy stays');
    } finally { service.stop(); }
  } finally { await drive.close(); }
});

test('a reviewed conflict copy can be deleted and the deletion syncs', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const note = pc.vault.create({title: 'Plan', body: 'base'});
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    pc.vault.update(note.id, {body: 'pc'}, pc.vault.get(note.id).revision);
    phone.vault.update(note.id, {body: 'phone'}, phone.vault.get(note.id).revision);
    await pc.sync(); await phone.sync(); await pc.sync();
    pc.vault.refresh();
    const copy = [...pc.vault.notes.values()].find(item => item.fileConflict);
    pc.vault.deleteForever(copy.id, copy.revision);
    assert.equal(pc.list().length, 1);
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    assert.equal([...phone.vault.notes.values()].filter(item => item.fileConflict).length, 0);
  } finally { await drive.close(); }
});

test('the desktop app connects through the loopback callback and syncs edits', async () => {
  const drive = await fakeDrive();
  const { startServer } = await import('../src/server.mjs');
  const { settings } = await import('../src/settings.mjs');
  const data = mkdtempSync(join(tmpdir(), 'plain-notes-server-sync-'));
  const app = await startServer(settings({PLAIN_NOTES_DATA: data}), 0, {remotePort: 0,
    sync: {client: {clientId: 'desktop'}, urls: drive.urls, driveBase: drive.base, interval: 3_600_000}});
  const api = (path, init = {}) => fetch(app.origin + '/api/' + path, {...init, headers: {'X-Plain-Notes': app.token, 'Content-Type': 'application/json'}}).then(r => r.json());
  // fetch() cannot send a navigation request, so use the http module like a browser would.
  const { request } = await import('node:http');
  const navigate = path => new Promise((resolve, reject) => {
    request(app.origin + path, {headers: {'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document'}}, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({status: res.statusCode, text: async () => text}));
    }).on('error', reject).end();
  });
  try {
    assert.equal((await api('sync')).connected, false);
    const {url} = await api('sync/connect', {method: 'POST', body: '{}'});
    const auth = new URL(url);
    assert.equal(auth.searchParams.get('redirect_uri'), app.origin + '/oauth/callback');
    // Google redirects the browser back: a cross-site top-level navigation.
    const back = await navigate('/oauth/callback?code=good-code&state=' + auth.searchParams.get('state'));
    assert.equal(back.status, 200);
    assert.match(await back.text(), /connected/);
    const replay = await navigate('/oauth/callback?code=good-code&state=' + auth.searchParams.get('state'));
    assert.equal(replay.status, 400);
    await api('notes', {method: 'POST', body: JSON.stringify({title: 'Synced', body: 'from the app'})});
    const status = await api('sync/run', {method: 'POST', body: '{}'});
    assert.equal(status.lastError, '');
    assert.equal(drive.byName('notes').length, 1);
    assert.ok([...drive.files.values()].some(file => file.data?.toString().includes('from the app')));
    // Other devices reaching this computer cannot touch the Google connection.
    const remote = await fetch(app.origin + '/api/sync', {headers: {'X-Plain-Notes': app.token, 'X-Forwarded-For': '1.2.3.4'}});
    assert.equal(remote.status, 403);
  } finally { app.server.close(); await drive.close(); }
});

test('unsafe or oversized files in Drive are never written to disk', async () => {
  const { syncable } = await import('../app/sync-core.mjs');
  for (const path of ['notes/..\\..\\evil.md', 'notes/../evil.md', 'notes/a:b.md', 'notes/.hidden.md', 'notes/x\u0000.md', 'files/abc', 'other/x.md']) {
    assert.equal(syncable(path), false, path);
  }
  assert.equal(syncable('notes/2f7c1a9e-1b2c-4d5e-8f90-1234567890ab (conflict from Drive 2026-12-03-08-24-38).md'), true);
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc');
    await pc.sync();
    const notesFolder = drive.byName('notes')[0].id;
    drive.files.set('evil', {id: 'evil', name: '..\\..\\escape.md', parents: [notesFolder], mimeType: 'text/plain', appProperties: {}, data: Buffer.from('x')});
    drive.files.set('huge', {id: 'huge', name: 'huge.md', parents: [notesFolder], mimeType: 'text/plain', appProperties: {}, data: Buffer.alloc(7_000_000, 65)});
    await pc.sync();
    assert.equal(existsSync(join(pc.root, 'escape.md')), false);
    assert.equal(readdirSync(join(pc.vault.root, 'notes')).some(name => name.includes('escape') || name.includes('huge')), false);
  } finally { await drive.close(); }
});

test('a stalled Drive request gives up instead of blocking sync forever', async () => {
  const stalled = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  });
  const drive = driveClient({token: async () => 'token', fetch: stalled, timeout: 50});
  const started = Date.now();
  // AbortSignal.timeout does not keep Node alive by itself; the running app's server does.
  const keepAlive = setTimeout(() => {}, 5000);
  await assert.rejects(drive.open(), error => error.retry === true && /did not respond in time/.test(error.message));
  assert.ok(Date.now() - started < 5000);
  clearTimeout(keepAlive);
});

test('Trash emptied automatically after 30 days is removed on every device and in Drive', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    const image = pc.vault.addFile('old.png', Buffer.from('old pixels'));
    let note = pc.vault.create({title: 'Old', body: 'x', attachments: [image]});
    note = pc.vault.update(note.id, {deleted: true}, note.revision);
    await pc.sync(); await phone.sync();
    phone.vault.refresh();
    assert.equal(phone.trash().length, 1);
    pc.vault.purgeExpiredTrash(Date.parse(note.deletedAt) + 31 * 24 * 60 * 60 * 1000);
    assert.equal(pc.trash().length, 0);
    const result = await pc.sync();
    assert.equal(result.deletedThere, 2, 'note and its attachment leave Drive');
    await phone.sync();
    phone.vault.refresh();
    assert.equal(phone.trash().length, 0);
    assert.deepEqual(files(phone.vault), []);
    assert.equal(history(phone.vault).some(name => name.startsWith(note.id)), false);
    assert.equal(drive.byName('Old.md').length + [...drive.files.values()].filter(file => file.name === note.id + '.md').length, 0);
  } finally { await drive.close(); }
});

test('a large first sync works on several files at once and reports progress', async () => {
  const drive = await fakeDrive();
  try {
    const pc = device(drive, 'pc'), phone = device(drive, 'phone');
    for (let index = 0; index < 40; index++) {
      const file = pc.vault.addFile('f' + index + '.txt', Buffer.from('attachment ' + index));
      pc.vault.create({title: 'Note ' + index, body: 'body ' + index, attachments: [file]});
    }
    const steps = [];
    const first = await syncOnce(pc.store, pc.drive, {device: 'pc', progress: (done, total) => steps.push([done, total])});
    assert.equal(first.uploaded, 80);
    assert.deepEqual(steps.at(-1), [80, 80]);
    assert.equal(steps[0][0], 0);
    const second = await phone.sync();
    assert.equal(second.downloaded, 80);
    phone.vault.refresh();
    assert.equal(phone.vault.list().length, 40);
  } finally { await drive.close(); }
});
