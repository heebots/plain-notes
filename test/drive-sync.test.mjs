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
    const {driveUsage} = await pc.storage.meta('syncState');
    assert.equal(driveUsage.files, 3, 'what the Drive folder holds, for the sync window');
    assert.ok(driveUsage.bytes > 6);
    await phone.sync();
    assert.equal(phone.list()[0].title, 'Meeting');
    assert.deepEqual(files(phone), [image.hash]);
    assert.deepEqual(phone.vault.folders(), ['Work']);
    // Drive is laid out for people: folder, title, attachment name.
    const marker = [...pc.storage.files.keys()].find(path => path.startsWith('folders/')).slice(8);
    assert.deepEqual(drive.tree(), ['Plain Notes/.plain-notes/' + marker, 'Plain Notes/Attachments/photo.png', 'Plain Notes/Work/Meeting.md']);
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
    assert.deepEqual(quiet, {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0, arranged: 0});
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
    assert.deepEqual(drive.tree(), [], 'nothing left in the Plain Notes folder');
    assert.equal([...drive.files.values()].filter(file => file.data && file.trashed).length, 2, 'both kept in Drive\'s trash for 30 days');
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
    const root = drive.byName('Plain Notes')[0].id;
    const label = path => ({plainNotesIn: root, plainNotesPath: path});
    drive.files.set('evil', {id: 'evil', name: 'evil.md', parents: [root], mimeType: 'text/plain', appProperties: label('notes/..\\..\\escape.md'), data: bytes('x')});
    drive.files.set('huge', {id: 'huge', name: 'huge.md', parents: [root], mimeType: 'text/plain', appProperties: label('notes/huge.md'), data: Buffer.alloc(7_000_000, 65)});
    drive.logChange('evil'); drive.logChange('huge');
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
    const first = await syncOnce(pc.store, pc.drive, {device: 'pc', progress: (done, total, parts) => steps.push([done, total, parts])});
    assert.equal(first.uploaded, 80);
    assert.deepEqual(steps.at(-1)[2], {notes: {done: 40, total: 40}, files: {done: 40, total: 40}}, 'notes and attachments are counted apart, as in Settings');
    assert.ok(steps.some(([done, total]) => done === 80 && total === 80));
    assert.equal(steps[0][0], 0);
    const second = await phone.sync();
    assert.equal(second.downloaded, 40, 'notes come down; attachments stay in Drive until opened');
    assert.equal(phone.vault.list('').length, 40);
    assert.equal((await phone.store.stubs()).length, 40);
  } finally { await drive.close(); }
});

test('Drive names and places follow titles, folders and Trash', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const plan = await pc.vault.create({title: 'Plan: Q1/Q2?', body: 'a'});
    await pc.vault.create({title: 'Plan: Q1/Q2?', body: 'b'});
    await pc.vault.create({title: '', body: 'no title'});
    await pc.vault.createFolder('Empty');
    await pc.sync();
    const notes = drive.tree().filter(path => path.endsWith('.md'));
    assert.deepEqual(notes, ['Plain Notes/Plan Q1 Q2 (2).md', 'Plain Notes/Plan Q1 Q2.md', 'Plain Notes/Untitled.md']);
    const firstNames = drive.tree();
    assert.equal(drive.byName('Empty').length, 1, 'an empty folder shows in Drive');

    await phone.sync();
    const current = phone.vault.get(plan.id);
    await phone.vault.update(plan.id, {title: 'Roadmap', folder: 'Work'}, current.revision);
    await phone.sync();
    assert.ok(drive.tree().includes('Plain Notes/Work/Roadmap.md'));
    assert.equal(drive.tree().filter(path => path.includes('Plan Q1 Q2')).length, 1, 'the other note keeps its name');
    assert.ok(firstNames.length > 0);

    await phone.vault.update(plan.id, {deleted: true}, phone.vault.get(plan.id).revision);
    await phone.sync();
    assert.ok(drive.tree().includes('Plain Notes/Trash/Roadmap.md'));
    assert.equal(drive.byName('Work').length, 0, 'a folder nothing lives in goes to Drive\'s trash');

    // Renaming in Drive never confuses sync: the vault path travels in the file's properties.
    await pc.sync();
    assert.equal(pc.vault.get(plan.id).title, 'Roadmap');
    assert.equal(pc.vault.get(plan.id).deleted, true);
    const quiet = await pc.sync();
    assert.equal(quiet.uploaded + quiet.downloaded + quiet.arranged, 0);
  } finally { await drive.close(); }
});

test('files in the old Drive layout are kept and moved into the readable one', async () => {
  const drive = await fakeDrive();
  try {
    // What versions before 0.5.0-alpha.2 wrote: notes/, files/ and folders/ named by vault path.
    const old = await device(drive, 'old');
    const image = await old.vault.addFile('scan.pdf', bytes('%PDF'));
    const note = await old.vault.create({title: 'Receipt', body: 'paid', folder: 'Home', attachments: [image]});
    const root = 'legacy-root';
    drive.files.set(root, {id: root, name: 'Plain Notes', mimeType: 'application/vnd.google-apps.folder', parents: [], appProperties: {plainNotesVault: '1'}});
    for (const name of ['notes', 'files', 'folders']) drive.files.set('legacy-' + name, {id: 'legacy-' + name, name, mimeType: 'application/vnd.google-apps.folder', parents: [root], appProperties: {}});
    for (const [path, data] of old.storage.files) {
      if (!/^(notes|files|folders)\//.test(path)) continue;
      const folder = path.slice(0, path.indexOf('/'));
      const id = 'old-' + path.replace(/[/.]/g, '-');
      drive.files.set(id, {id, name: path.slice(folder.length + 1), parents: ['legacy-' + folder], mimeType: 'application/octet-stream', appProperties: {}, data: Buffer.from(data.bytes)});
    }

    const phone = await device(drive, 'phone');
    const first = await phone.sync();
    assert.equal(phone.vault.get(note.id).body, 'paid');
    assert.equal(first.arranged, 2, 'the note and the attachment are moved; nothing is uploaded again');
    assert.equal(first.uploaded, 0);
    assert.deepEqual(drive.tree(), ['Plain Notes/Attachments/scan.pdf', 'Plain Notes/Home/Receipt.md']);
    assert.equal(drive.byName('notes').length, 0, 'the empty old folders go to Drive\'s trash');
    assert.equal(drive.files.get('old-notes-' + note.id + '-md').name, 'Receipt.md', 'the same Drive file, renamed');

    await phone.vault.update(note.id, {body: 'paid in full'}, phone.vault.get(note.id).revision);
    await phone.sync();
    const pc = await device(drive, 'pc');
    await pc.sync();
    assert.equal(pc.vault.get(note.id).body, 'paid in full');
  } finally { await drive.close(); }
});

test('opening the app reads notes, never attachments', async () => {
  const {deviceVault} = await import('../app/device-backend.mjs');
  const {memoryStorage} = await import('./helpers.mjs');
  const storage = memoryStorage();
  const first = await deviceVault(storage);
  const photo = await first.addFile('photo.jpg', new Uint8Array(500_000).fill(1));
  await first.create({title: 'Trip', body: 'sea', attachments: [photo]});
  storage.reads.length = 0;
  const again = await deviceVault(storage);
  assert.equal(again.list('')[0].title, 'Trip');
  assert.deepEqual(storage.reads.filter(path => path.startsWith('files/')), []);
});

test('after the first sync, only changes are read and transferred', async () => {
  const drive = await fakeDrive({pageSize: 1000});
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const notes = [];
    for (let index = 0; index < 30; index++) notes.push(await pc.vault.create({title: 'Note ' + index, body: 'body ' + index}));
    await pc.sync(); await phone.sync();
    // Nothing changed: one request to Drive's change log, no listing, nothing read.
    const before = {...drive.stats};
    phone.storage.reads.length = 0;
    const writes = {...phone.storage.writes};
    const quiet = await phone.sync();
    assert.deepEqual(phone.storage.writes, writes, 'a quiet sync writes nothing on the device');
    assert.deepEqual(quiet, {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0, arranged: 0});
    assert.equal(drive.stats.requests - before.requests, 1);
    assert.equal(drive.stats.lists, before.lists);
    assert.deepEqual(phone.storage.reads, []);
    // One note edited on the PC: the phone downloads that note and reads nothing else.
    await pc.vault.update(notes[7].id, {body: 'edited'}, pc.vault.get(notes[7].id).revision);
    const up = await pc.sync();
    assert.equal(up.uploaded, 1);
    phone.storage.reads.length = 0;
    const entriesBefore = phone.storage.writes.syncEntries;
    const down = await phone.sync();
    assert.equal(down.downloaded, 1);
    assert.ok(phone.storage.writes.syncEntries - entriesBefore <= 2, 'only that note\'s bookkeeping is written, not all 30');
    assert.equal(phone.vault.get(notes[7].id).body, 'edited');
    assert.ok(phone.storage.reads.every(path => path === 'notes/' + notes[7].id + '.md'), phone.storage.reads.join());
    assert.equal(drive.stats.lists, before.lists, 'no full listing after the first sync');
  } finally { await drive.close(); }
});

test('attachments from other devices stay in Drive until opened, and space can be freed again', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const photo = await pc.vault.addFile('photo.jpg', bytes('a photo'));
    await pc.vault.create({title: 'Trip', body: '![photo](attachment:' + photo.hash + ')', attachments: [photo]});
    await pc.sync();
    await phone.sync();
    assert.deepEqual(await phone.store.stubs(), ['files/' + photo.hash]);
    const downloads = drive.stats.requests;
    assert.equal(new TextDecoder().decode(await phone.vault.readFile(photo.hash)), 'a photo');
    assert.ok(drive.stats.requests > downloads, 'downloaded when opened');
    assert.deepEqual(await phone.store.stubs(), [], 'and kept on the device');
    const again = drive.stats.requests;
    await phone.vault.readFile(photo.hash);
    assert.equal(drive.stats.requests, again, 'the second time it comes from the device');
    // A placeholder never looks like a deletion: the Drive copy stays.
    await phone.sync(); await pc.sync();
    assert.equal(drive.tree().includes('Plain Notes/Attachments/photo.jpg'), true);
    // Deleting the note forever still removes the attachment everywhere.
    const note = phone.list()[0];
    const trashed = await phone.vault.update(note.id, {deleted: true}, note.revision);
    await phone.vault.deleteForever(note.id, trashed.revision);
    await phone.sync();
    assert.equal(drive.tree().includes('Plain Notes/Attachments/photo.jpg'), false);
  } finally { await drive.close(); }
});

test('a device can keep every attachment for offline use', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    for (let index = 0; index < 5; index++) {
      const file = await pc.vault.addFile('f' + index, bytes('file ' + index));
      await pc.vault.create({title: 'N' + index, body: '', attachments: [file]});
    }
    await pc.sync();
    await phone.sync();
    assert.equal((await phone.store.stubs()).length, 5);
    const kept = await phone.sync({keepAttachments: true});
    assert.equal(kept.downloaded, 5);
    assert.equal((await phone.store.stubs()).length, 0);
  } finally { await drive.close(); }
});

test('sync starts over cleanly when the change log expires, and stops when the Drive folder is deleted', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    const note = await pc.vault.create({title: 'Keep me', body: 'x'});
    await pc.sync();
    const state = await pc.storage.meta('syncState');
    await pc.storage.meta('syncState', {...state, pageToken: '999999'});
    const restarted = await pc.sync();
    assert.equal(restarted.uploaded + restarted.downloaded, 0, 'a full comparison finds nothing to transfer');
    // The Plain Notes folder is deleted (Delete synced notes on another device, or in Drive):
    // this device stops syncing instead of making a new folder from its notes.
    const root = drive.byName('Plain Notes')[0];
    drive.files.delete(root.id);
    for (const file of [...drive.files.values()]) if (file.parents.includes(root.id)) drive.files.delete(file.id);
    drive.logChange(root.id);
    await assert.rejects(pc.sync(), {vaultGone: true});
    assert.equal(drive.byName('Plain Notes').length, 0, 'no new folder');
    assert.equal(pc.vault.get(note.id).title, 'Keep me', 'the notes here stay');
    // Connecting again (which starts without the old sync state) puts the notes back.
    await pc.storage.meta('syncState', null);
    await pc.storage.clearSync();
    const rebuilt = await pc.sync();
    assert.equal(rebuilt.uploaded, 1);
    assert.ok(drive.tree().includes('Plain Notes/Keep me.md'));
    assert.equal(pc.vault.get(note.id).title, 'Keep me');
  } finally { await drive.close(); }
});

test('sync bookkeeping saved by the previous version is split into small records', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    await pc.vault.create({title: 'Old', body: 'x'});
    await pc.sync();
    // How 0.5.0-alpha.3 kept it: everything in one record.
    const meta = await pc.storage.meta('syncState');
    const base = {}, remote = {};
    for (const [key, value] of pc.storage.sync) (key.startsWith('b:') ? base : remote)[key.slice(2)] = value;
    const {generation, hasRemote, ...rest} = meta;
    await pc.storage.meta('syncState', {...rest, base, remote});
    pc.storage.sync.clear();
    const fresh = await device(drive, 'pc-reopened');
    for (const [path, record] of pc.storage.files) fresh.storage.files.set(path, record);
    await fresh.storage.meta('syncState', await pc.storage.meta('syncState'));
    const quiet = await fresh.sync();
    assert.equal(quiet.uploaded + quiet.downloaded, 0);
    assert.ok(fresh.storage.sync.size >= 2);
    assert.equal((await fresh.storage.meta('syncState')).base, undefined);
  } finally { await drive.close(); }
});

test('an attachment removed from its note is removed from the device and from Drive', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    const shared = await pc.vault.addFile('shared.png', bytes('shared'));
    const own = await pc.vault.addFile('own.pdf', bytes('own'));
    const note = await pc.vault.create({title: 'A', body: '![s](attachment:' + shared.hash + ')', attachments: [shared, own]});
    await pc.vault.create({title: 'B', body: '', attachments: [shared]});
    await pc.sync();
    assert.equal(drive.tree().filter(path => path.includes('Attachments/')).length, 2);
    await pc.vault.update(note.id, {attachments: [], body: 'no files'}, note.revision);
    assert.equal(await pc.vault.hasFile(own.hash), false, 'unused attachment removed');
    assert.equal(await pc.vault.hasFile(shared.hash), true, 'still used by note B');
    await pc.sync();
    assert.deepEqual(drive.tree().filter(path => path.includes('Attachments/')), ['Plain Notes/Attachments/shared.png']);
  } finally { await drive.close(); }
});

test('exporting does not fill the device with attachments that are only in Drive', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const big = await pc.vault.addFile('scan.pdf', bytes('scan'));
    await pc.vault.create({title: 'Scan', body: '', attachments: [big]});
    await pc.sync(); await phone.sync();
    const {exportFromVault} = await import('../app/web-exchange.mjs');
    const result = await exportFromVault(phone.vault, null, 'zip');
    assert.ok(result);
    assert.deepEqual(await phone.store.stubs(), ['files/' + big.hash], 'still a placeholder after export');
  } finally { await drive.close(); }
});

test('a note deleted by mistake can be restored from Drive\'s trash and comes back everywhere', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    const note = await pc.vault.create({title: 'Important', body: 'keep this'});
    await pc.sync(); await phone.sync();
    const trashed = await pc.vault.update(note.id, {deleted: true}, pc.vault.get(note.id).revision);
    await pc.vault.deleteForever(note.id, trashed.revision);
    await pc.sync(); await phone.sync();
    assert.equal(phone.list().length + phone.trash().length, 0, 'gone everywhere');
    const inTrash = [...drive.files.values()].find(file => file.trashed && file.name === 'Important.md');
    assert.ok(inTrash, 'kept in Drive\'s trash, not deleted');
    // Restore in drive.google.com: Trash -> Restore.
    inTrash.trashed = false;
    drive.logChange(inTrash.id);
    await phone.sync(); await pc.sync();
    assert.equal(phone.vault.get(note.id).body, 'keep this');
    assert.equal(pc.vault.get(note.id).body, 'keep this');
  } finally { await drive.close(); }
});

test('when two devices each made a Plain Notes folder, every device uses the oldest one', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), phone = await device(drive, 'phone');
    await pc.vault.create({title: 'From the computer', body: 'one'});
    await pc.sync();
    // A second Plain Notes folder, made a moment later, whose id happens to sort first.
    drive.files.set('a0', {created: 1e9, id: 'a0', name: 'Plain Notes', mimeType: 'application/vnd.google-apps.folder', parents: [], appProperties: {plainNotesVault: '1'}});
    await phone.vault.create({title: 'From the phone', body: 'two'});
    await phone.sync();
    await pc.sync();
    assert.deepEqual(pc.list().map(note => note.title).sort(), ['From the computer', 'From the phone']);
    assert.deepEqual(phone.list().map(note => note.title).sort(), ['From the computer', 'From the phone']);
  } finally { await drive.close(); }
});

test('deleting the synced notes removes Plain Notes files one by one and keeps files it did not create', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    const photo = await pc.vault.addFile('photo.png', bytes('png'));
    await pc.vault.create({title: 'Trip', folder: 'Travel', body: '![p](attachment:' + photo.hash + ')', attachments: [photo]});
    await pc.vault.create({title: 'Loose', body: 'x'});
    await pc.sync();
    const root = [...drive.files.values()].find(file => file.appProperties?.plainNotesVault === '1');
    const travel = [...drive.files.values()].find(file => file.name === 'Travel');
    // A file the person put in the Travel folder in Drive: Plain Notes cannot see or delete it.
    drive.files.set('mine', {created: 1e9, id: 'mine', name: 'my scan.pdf', mimeType: 'application/pdf', parents: [travel.id], foreign: true, data: Buffer.from('pdf')});
    assert.deepEqual(await pc.drive.removeVault(), {removed: 0, kept: 1});
    const left = [...drive.files.values()].map(file => file.name).sort();
    assert.deepEqual(left, ['Plain Notes', 'Travel', 'my scan.pdf'], 'only the person\'s file and the folders holding it remain');
    assert.ok(drive.files.has(root.id));
    // Without such files, the whole folder goes.
    drive.files.delete('mine');
    assert.deepEqual(await pc.drive.removeVault(), {removed: 1, kept: 0});
    assert.equal(drive.files.size, 0);
  } finally { await drive.close(); }
});

test('when Drive loses many notes at once, they are put back instead of deleted on this device', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    for (let i = 0; i < 30; i++) await pc.vault.create({title: 'Note ' + i, body: 'text ' + i});
    await pc.sync();
    // Most of the Drive copy disappears (a delete that stopped halfway, or a mistake in Drive).
    const noteFiles = [...drive.files.values()].filter(file => file.name.startsWith('Note '));
    for (const file of noteFiles.slice(0, 25)) await pc.drive.remove(file.id);
    const summary = await pc.sync();
    assert.equal(pc.list().length, 30, 'nothing deleted on this device');
    assert.equal(summary.restoredThere, 25);
    assert.equal([...drive.files.values()].filter(file => file.name.startsWith('Note ')).length, 30, 'put back in Drive');
    // An ordinary deletion of a couple of notes elsewhere still reaches this device.
    for (const file of [...drive.files.values()].filter(file => file.name.startsWith('Note ')).slice(0, 2)) await pc.drive.trash(file.id);
    await pc.sync();
    assert.equal(pc.list().length, 28);
  } finally { await drive.close(); }
});

test('disconnect and connect again: notes are matched with Drive, not uploaded twice', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    const photo = await pc.vault.addFile('photo.png', bytes('png'));
    for (let i = 0; i < 5; i++) await pc.vault.create({title: 'Note ' + i, body: 'text ' + i, attachments: i ? [] : [photo]});
    await pc.sync();
    const before = drive.files.size;
    // Disconnect forgets what was synced, as the app does.
    await pc.storage.meta('syncState', null);
    await pc.storage.clearSync();
    const steps = [];
    const summary = await pc.sync({progress: (done, total, parts) => steps.push(parts)});
    assert.ok(steps.length && steps.every(parts => parts.comparing), 'reported as comparing, not as sending everything again');
    assert.equal(drive.files.size, before, 'no second copies in Drive');
    assert.equal(summary.uploaded, 0);
    assert.equal(summary.conflicts, 0);
    assert.equal(pc.list().length, 5, 'no copies on this device');
  } finally { await drive.close(); }
});

test('attachments that were only in a deleted Drive copy are counted apart, not reported as sent', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc'), laptop = await device(drive, 'laptop');
    const photo = await pc.vault.addFile('photo.jpg', bytes('a photo'));
    await pc.vault.create({title: 'Trip', body: '![photo](attachment:' + photo.hash + ')', attachments: [photo]});
    await pc.sync();
    await laptop.sync();
    assert.deepEqual(await laptop.store.stubs(), ['files/' + photo.hash], 'the laptop never opened the photo');
    // The Drive copy is deleted, then the laptop connects again and fills a new one.
    const root = drive.byName('Plain Notes')[0];
    drive.files.delete(root.id);
    for (const file of [...drive.files.values()]) if (file.parents.includes(root.id)) drive.files.delete(file.id);
    drive.logChange(root.id);
    await laptop.storage.meta('syncState', null);
    await laptop.storage.clearSync();
    const steps = [];
    const summary = await laptop.sync({progress: (done, total, parts) => steps.push(parts)});
    assert.equal(summary.unavailable, 1, 'the photo is in neither the laptop nor Drive');
    assert.equal(steps.at(-1)?.files.total ?? 0, 0, 'and is not counted as an attachment sent');
    assert.ok(drive.tree().includes('Plain Notes/Trip.md'));
    // The device that has it brings it back once it connects again.
    await pc.storage.meta('syncState', null);
    await pc.storage.clearSync();
    await pc.sync();
    assert.ok(drive.tree().includes('Plain Notes/Attachments/photo.jpg'));
    assert.equal((await laptop.sync()).unavailable, undefined);
  } finally { await drive.close(); }
});

test('an attachment the browser may not read (notes folder without permission) is counted and sent later', async () => {
  const drive = await fakeDrive();
  try {
    const pc = await device(drive, 'pc');
    const photo = await pc.vault.addFile('photo.jpg', bytes('a photo'));
    await pc.vault.create({title: 'Trip', body: '', attachments: [photo]});
    // The folder is not readable for now: the attachment's bytes can't be read.
    const read = pc.store.read;
    pc.store.read = async path => path.startsWith('files/') ? null : read(path);
    const blocked = await pc.sync();
    assert.equal(blocked.notUploaded, 1);
    assert.equal(drive.tree().includes('Plain Notes/Attachments/photo.jpg'), false);
    // Permission back: the next sync sends it.
    pc.store.read = read;
    const later = await pc.sync();
    assert.equal(later.notUploaded, undefined);
    assert.ok(drive.tree().includes('Plain Notes/Attachments/photo.jpg'));
  } finally { await drive.close(); }
});
