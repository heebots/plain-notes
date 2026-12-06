import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceVault, wireStorage, vaultSyncStore } from '../app/device-backend.mjs';
import { folderStore } from '../app/folder-store.mjs';
import { memoryStorage, bytes, text } from './helpers.mjs';
import { fakeFolder } from './fake-folder.mjs';

async function computer(handle) {
  const storage = memoryStorage();
  const wiring = wireStorage(storage);
  const vault = await deviceVault(storage);
  const mirror = wiring.attach(vault);
  if (handle) await mirror.use(folderStore(handle));
  return {storage, vault, mirror};
}

test('notes are saved as ordinary files in the chosen folder, attachments only there', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  const photo = await pc.vault.addFile('beach.jpg', bytes('a photo'));
  await pc.vault.createFolder('Travel');
  const note = await pc.vault.create({title: 'Weekend: plan?', body: '![p](attachment:' + photo.hash + ')', folder: 'Travel', attachments: [photo]});
  await pc.vault.createFolder('Empty');
  await pc.mirror.settle();
  assert.deepEqual(folder.tree(), ['Attachments/', 'Attachments/beach.jpg', 'Empty/', 'Travel/', 'Travel/Weekend plan.md']);
  assert.match(folder.text('Travel/Weekend plan.md'), /^<!-- plain-notes .*-->\n!\[p\]/);
  // The attachment's bytes now live only in the folder; opening it reads from there.
  assert.equal((await pc.storage.info('files/' + photo.hash)).folder, true);
  assert.equal(pc.storage.files.get('files/' + photo.hash).bytes, null);
  assert.equal(text(await pc.vault.readFile(photo.hash)), 'a photo');
  // Renaming, moving to Trash and deleting forever follow in the folder.
  let current = await pc.vault.update(note.id, {title: 'Weekend'}, note.revision);
  await pc.mirror.settle();
  assert.ok(folder.tree().includes('Travel/Weekend.md'));
  assert.ok(!folder.tree().includes('Travel/Weekend plan.md'));
  current = await pc.vault.update(note.id, {deleted: true}, current.revision);
  await pc.mirror.settle();
  assert.ok(folder.tree().includes('Trash/Weekend.md'));
  await pc.vault.deleteForever(note.id, current.revision);
  await pc.mirror.settle();
  assert.ok(!folder.tree().some(path => path.endsWith('.md')));
  assert.ok(!folder.tree().includes('Attachments/beach.jpg'), 'its attachment goes too');
});

test('after the browser\'s data is cleared, choosing the same folder brings everything back', async () => {
  const folder = fakeFolder();
  const before = await computer(folder);
  const scan = await before.vault.addFile('scan.pdf', bytes('%PDF scan'));
  const kept = await before.vault.create({title: 'Receipt', body: 'paid', attachments: [scan]});
  await before.vault.create({title: 'Idea', body: 'x'});
  await before.mirror.settle();
  // A fresh browser profile: nothing stored, the same folder chosen again.
  const after = await computer(folder);
  assert.equal(await after.mirror.restorable(), 2);
  assert.equal(await after.mirror.restore(), 2);
  assert.equal(after.vault.get(kept.id).body, 'paid');
  assert.equal(text(await after.vault.readFile(scan.hash)), '%PDF scan');
  await after.mirror.reconcile();
  assert.deepEqual(folder.tree().filter(path => path.endsWith('.md')).sort(), ['Idea.md', 'Receipt.md'], 'nothing written twice');
});

test('a file already in the folder is never overwritten', async () => {
  const folder = fakeFolder();
  const mine = await folder.getFileHandle('Notes.md', {create: true});
  const writer = await mine.createWritable(); await writer.write(bytes('my own file')); await writer.close();
  const pc = await computer(folder);
  await pc.vault.create({title: 'Notes', body: 'from Plain Notes'});
  await pc.mirror.settle();
  assert.equal(folder.text('Notes.md'), 'my own file');
  assert.match(folder.text('Notes (2).md'), /from Plain Notes/);
});

test('stopping the folder brings attachments back into the browser first', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  const file = await pc.vault.addFile('a.txt', bytes('attachment'));
  await pc.vault.create({title: 'A', body: '', attachments: [file]});
  await pc.mirror.settle();
  assert.equal(pc.storage.files.get('files/' + file.hash).bytes, null);
  await pc.mirror.release();
  assert.equal(text(pc.storage.files.get('files/' + file.hash).bytes), 'attachment');
  assert.equal(pc.mirror.chosen, false);
});

test('sync reads attachments kept in the folder and never treats them as Drive placeholders', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  const file = await pc.vault.addFile('b.bin', bytes('bytes'));
  await pc.vault.create({title: 'B', body: '', attachments: [file]});
  await pc.mirror.settle();
  const store = vaultSyncStore(pc.storage, pc.vault);
  assert.deepEqual(await store.stubs(), []);
  assert.equal(text(await store.read('files/' + file.hash)), 'bytes');
});

test('an attachment that arrives before its note waits for the note, so it keeps its name', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  const photo = await pc.vault.addFile('beach.jpg', bytes('a photo'));
  await pc.mirror.settle();
  assert.ok(!folder.tree().some(path => path.startsWith('Attachments/') && path !== 'Attachments/'), 'not saved under its hash');
  await pc.vault.create({title: 'Trip', body: '![p](attachment:' + photo.hash + ')', attachments: [photo]});
  await pc.mirror.settle();
  await pc.mirror.settle();
  assert.ok(folder.tree().includes('Attachments/beach.jpg'), folder.tree().join());
  assert.equal(text(await pc.vault.readFile(photo.hash)), 'a photo');
});

test('changing folders moves the notes and removes Plain Notes files from the old folder', async () => {
  const before = fakeFolder('Old'), after = fakeFolder('New');
  const pc = await computer(before);
  const photo = await pc.vault.addFile('beach.jpg', bytes('a photo'));
  await pc.vault.create({title: 'Trip', folder: 'Travel', body: '![p](attachment:' + photo.hash + ')', attachments: [photo]});
  await pc.vault.createFolder('Empty');
  await pc.mirror.settle();
  // Files the person put in the old folder themselves.
  await folderStore(before).write('my list.txt', bytes('mine'));
  await folderStore(before).write('Travel/tickets.pdf', bytes('pdf'));
  const steps = [];
  pc.mirror.onProgress((done, total) => steps.push([done, total]));
  assert.deepEqual(await pc.mirror.moveTo(folderStore(after)), {left: 0});
  pc.mirror.onProgress(null);
  assert.ok(steps.length > 0 && steps.at(-1)[0] === steps.at(-1)[1], 'the move reports how far it has come: ' + JSON.stringify(steps));
  await pc.mirror.settle();
  assert.deepEqual(after.tree(), ['Attachments/', 'Attachments/beach.jpg', 'Empty/', 'Travel/', 'Travel/Trip.md']);
  assert.deepEqual(before.tree(), ['Travel/', 'Travel/tickets.pdf', 'my list.txt'], 'only the person\'s own files stay');
  assert.equal(text(await pc.vault.readFile(photo.hash)), 'a photo', 'the attachment is read from the new folder');
  // Choosing the same folder again changes nothing; a folder inside the current one is refused.
  assert.deepEqual(await pc.mirror.moveTo(folderStore(after)), {left: 0});
  assert.ok(after.tree().includes('Travel/Trip.md'));
  const inner = await after.getDirectoryHandle('Inner', {create: true});
  await assert.rejects(pc.mirror.moveTo(folderStore(inner)), {code: 'nested'});
  assert.ok(after.tree().includes('Attachments/beach.jpg'), 'nothing was removed');
});

test('stop using the folder, then choose it again: its files are taken back, not written twice', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  const photo = await pc.vault.addFile('beach.jpg', bytes('a photo'));
  await pc.vault.create({title: 'Trip', folder: 'Travel', body: '![p](attachment:' + photo.hash + ')', attachments: [photo]});
  await pc.vault.create({title: 'Loose', body: 'x'});
  await pc.mirror.settle();
  const before = folder.tree();
  await pc.mirror.release();
  // Edited while the folder was not used.
  const loose = pc.vault.list('').find(note => note.title === 'Loose');
  await pc.vault.update(loose.id, {body: 'changed'}, loose.revision);
  await pc.mirror.use(folderStore(folder));
  assert.equal(await pc.mirror.adopt(), 3);
  await pc.mirror.reconcile();
  assert.deepEqual(folder.tree(), before, 'no "(2)" copies');
  assert.match(folder.text('Loose.md'), /changed/, 'the edit reaches the same file');
  assert.equal((await pc.storage.info('files/' + photo.hash)).folder, true, 'the attachment is kept only in the folder again');
  assert.equal(text(await pc.vault.readFile(photo.hash)), 'a photo');
});
