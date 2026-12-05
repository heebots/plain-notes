import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveClient } from '../app/drive-client.mjs';
import { syncOnce } from '../app/sync-core.mjs';
import { fakeDrive } from './fake-drive.mjs';
import { device, bytes } from './helpers.mjs';

const files = dev => [...dev.storage.files.keys()].filter(path => path.startsWith('files/')).map(path => path.slice(6));

test('a note written on one device appears on the other', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const image = await pc.vault.addFile('photo.png', bytes('pixels'));
    await pc.vault.createFolder('Work');
    await pc.vault.create({title: 'Meeting', body: 'agenda', folder: 'Work', attachments: [image]});
    const first = await pc.sync();
    assert.equal(first.uploaded, 3);
    await phone.sync();
    assert.equal(phone.list()[0].title, 'Meeting');
    assert.deepEqual(files(phone), [image.hash]);
    assert.deepEqual(phone.vault.folders(), ['Work']);
    assert.equal(drive.byName('notes').length, 1, 'one vault folder layout in Drive');
  } finally { await drive.close(); }
});

test('edits flow both ways and unchanged notes are not transferred again', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const note = await pc.vault.create({title: 'List', body: 'one'});
    await pc.sync(); await phone.sync();
    await phone.vault.update(note.id, {body: 'one two'}, phone.vault.get(note.id).revision);
    await phone.sync();
    const back = await pc.sync();
    assert.equal(back.downloaded, 1);
    assert.equal(pc.vault.get(note.id).body, 'one two');
    const quiet = await pc.sync();
    assert.deepEqual(quiet, {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0});
  } finally { await drive.close(); }
});

test('editing the same note on two devices keeps both versions', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const note = await pc.vault.create({title: 'Plan', body: 'base'});
    await pc.sync(); await phone.sync();
    await pc.vault.update(note.id, {body: 'from pc'}, pc.vault.get(note.id).revision);
    await phone.vault.update(note.id, {body: 'from phone'}, phone.vault.get(note.id).revision);
    await pc.sync();
    const result = await phone.sync();
    assert.equal(result.conflicts, 1);
    assert.equal(phone.vault.get(note.id).body, 'from phone');
    const copy = [...phone.vault.notes.values()].find(item => item.fileConflict);
    assert.equal(copy.body, 'from pc');
    await pc.sync();
    assert.equal(pc.vault.get(note.id).body, 'from phone');
    assert.equal([...pc.vault.notes.values()].find(item => item.fileConflict).body, 'from pc');
  } finally { await drive.close(); }
});

test('deleting forever removes the note and its attachments everywhere', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const secret = await pc.vault.addFile('secret.pdf', bytes('confidential'));
    let note = await pc.vault.create({title: 'Private', body: 'v1', attachments: [secret]});
    note = await pc.vault.update(note.id, {body: 'v2'}, note.revision);
    await pc.sync(); await phone.sync();
    await phone.vault.update(note.id, {body: 'v3'}, phone.vault.get(note.id).revision);
    await phone.sync(); await pc.sync();
    note = await pc.vault.update(note.id, {deleted: true}, pc.vault.get(note.id).revision);
    await pc.sync(); await phone.sync();
    await pc.vault.deleteForever(note.id, note.revision);
    const removed = await pc.sync();
    assert.equal(removed.deletedThere, 2);
    assert.equal([...drive.files.values()].filter(file => file.data).length, 0, 'nothing left in Drive');
    const gone = await phone.sync();
    assert.equal(gone.deletedHere, 2);
    assert.equal(phone.trash().length, 0);
    assert.deepEqual(files(phone), []);
  } finally { await drive.close(); }
});

test('a note edited on one device while deleted on another is kept', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    let note = await pc.vault.create({title: 'Keep me', body: 'x'});
    await pc.sync(); await phone.sync();
    await phone.vault.update(note.id, {body: 'still needed'}, phone.vault.get(note.id).revision);
    note = await pc.vault.update(note.id, {deleted: true}, pc.vault.get(note.id).revision);
    await pc.vault.deleteForever(note.id, note.revision);
    await pc.sync();
    await phone.sync();
    await pc.sync();
    assert.equal(pc.vault.get(note.id).body, 'still needed');
  } finally { await drive.close(); }
});

test('trash state syncs, and restoring on another device works', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    let note = await pc.vault.create({title: 'Old', body: 'x'});
    await pc.sync(); await phone.sync();
    note = await pc.vault.update(note.id, {deleted: true}, note.revision);
    await pc.sync(); await phone.sync();
    assert.equal(phone.trash().length, 1);
    await phone.vault.update(note.id, {deleted: false}, phone.vault.get(note.id).revision);
    await phone.sync(); await pc.sync();
    assert.equal(pc.list().length, 1);
  } finally { await drive.close(); }
});

test('large attachments use resumable upload and many files page correctly', async () => {
  const drive = await fakeDrive({pageSize: 2});
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const big = await pc.vault.addFile('video.bin', new Uint8Array(6 * 1024 * 1024).fill(7));
    await pc.vault.create({title: 'Big', body: '', attachments: [big]});
    for (let i = 0; i < 7; i++) await pc.vault.create({title: 'n' + i, body: String(i)});
    await pc.sync();
    assert.equal(drive.stats.resumable, 1);
    await phone.sync();
    assert.equal(phone.list().length, 8);
    assert.equal((await phone.vault.readFile(big.hash)).length, 6 * 1024 * 1024);
  } finally { await drive.close(); }
});

test('expired access tokens are refreshed once', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    await pc.vault.create({title: 'a', body: 'b'});
    await pc.sync();
    drive.expireTokens();
    await pc.vault.create({title: 'c', body: 'd'});
    const result = await pc.sync();
    assert.equal(result.uploaded, 1);
    assert.ok(drive.stats.unauthorized >= 1);
  } finally { await drive.close(); }
});

test('a reviewed conflict copy can be deleted and the deletion syncs', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const note = await pc.vault.create({title: 'Plan', body: 'base'});
    await pc.sync(); await phone.sync();
    await pc.vault.update(note.id, {body: 'pc'}, pc.vault.get(note.id).revision);
    await phone.vault.update(note.id, {body: 'phone'}, phone.vault.get(note.id).revision);
    await pc.sync(); await phone.sync(); await pc.sync();
    const copy = [...pc.vault.notes.values()].find(item => item.fileConflict);
    await pc.vault.deleteForever(copy.id, copy.revision);
    assert.equal(pc.list().length, 1);
    await pc.sync(); await phone.sync();
    assert.equal([...phone.vault.notes.values()].filter(item => item.fileConflict).length, 0);
  } finally { await drive.close(); }
});

test('unsafe or oversized files in Drive are never written to disk', async () => {
  const { syncable } = await import('../app/sync-core.mjs');
  for (const path of ['notes/..\\..\\evil.md', 'notes/../evil.md', 'notes/a:b.md', 'notes/.hidden.md', 'notes/x\u0000.md', 'files/abc', 'other/x.md']) {
    assert.equal(syncable(path), false, path);
  }
  assert.equal(syncable('notes/2f7c1a9e-1b2c-4d5e-8f90-1234567890ab (conflict from Drive 2026-12-03-08-24-38).md'), true);
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    await pc.sync();
    const notesFolder = drive.byName('notes')[0].id;
    drive.files.set('evil', {id: 'evil', name: '..\\..\\escape.md', parents: [notesFolder], mimeType: 'text/plain', appProperties: {}, data: bytes('x')});
    drive.files.set('huge', {id: 'huge', name: 'huge.md', parents: [notesFolder], mimeType: 'text/plain', appProperties: {}, data: Buffer.alloc(7_000_000, 65)});
    await pc.sync();
    assert.equal([...pc.storage.files.keys()].some(name => name.includes('escape') || name.includes('huge')), false);
  } finally { await drive.close(); }
});

test('a stalled Drive request gives up instead of blocking sync forever', async () => {
  const stalled = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
  });
  const drive = driveClient({token: async () => 'token', fetch: stalled, timeout: 50});
  const started = Date.now();
  // AbortSignal.timeout does not keep Node alive by itself.
  const keepAlive = setTimeout(() => {}, 5000);
  await assert.rejects(drive.open(), error => error.retry === true && /did not respond in time/.test(error.message));
  assert.ok(Date.now() - started < 5000);
  clearTimeout(keepAlive);
});

test('Trash emptied automatically after 30 days is removed on every device and in Drive', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const image = await pc.vault.addFile('old.png', bytes('old pixels'));
    let note = await pc.vault.create({title: 'Old', body: 'x', attachments: [image]});
    note = await pc.vault.update(note.id, {deleted: true}, note.revision);
    await pc.sync(); await phone.sync();
    assert.equal(phone.trash().length, 1);
    await pc.vault.purgeExpiredTrash(Date.parse(note.deletedAt) + 31 * 24 * 60 * 60 * 1000);
    assert.equal(pc.trash().length, 0);
    const result = await pc.sync();
    assert.equal(result.deletedThere, 2, 'note and its attachment leave Drive');
    await phone.sync();
    assert.equal(phone.trash().length, 0);
    assert.deepEqual(files(phone), []);
    assert.equal(drive.byName('Old.md').length + [...drive.files.values()].filter(file => file.name === note.id + '.md').length, 0);
  } finally { await drive.close(); }
});

test('a large first sync works on several files at once and reports progress', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    for (let index = 0; index < 40; index++) {
      const file = await pc.vault.addFile('f' + index + '.txt', bytes('attachment ' + index));
      await pc.vault.create({title: 'Note ' + index, body: 'body ' + index, attachments: [file]});
    }
    const steps = [];
    const first = await syncOnce(pc.store, pc.drive, {device: 'pc', progress: (done, total) => steps.push([done, total])});
    assert.equal(first.uploaded, 80);
    assert.deepEqual(steps.at(-1), [80, 80]);
    assert.equal(steps[0][0], 0);
    const second = await phone.sync();
    assert.equal(second.downloaded, 80);
    assert.equal(phone.vault.list('').length, 40);
  } finally { await drive.close(); }
});
