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
  const steps = [];
  pc.mirror.onProgress((done, total) => steps.push([done, total]));
  await pc.mirror.release();
  pc.mirror.onProgress(null);
  assert.deepEqual(steps.at(-1), [1, 1], 'stopping reports how far it has come');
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

test('renaming or deleting a folder leaves no empty folder behind; same titles get unique names when written together', async () => {
  const folder = fakeFolder();
  const pc = await computer(folder);
  await pc.vault.createFolder('Trip');
  const notes = [];
  for (let i = 0; i < 8; i++) notes.push(await pc.vault.create({title: 'Packing', body: 'list ' + i, folder: 'Trip'}));
  await pc.mirror.settle();
  const tripFiles = folder.tree().filter(path => path.startsWith('Trip/') && path.endsWith('.md'));
  assert.equal(new Set(tripFiles).size, 8, 'eight files, none overwritten');
  await pc.vault.renameFolder('Trip', 'Travel');
  await pc.mirror.settle();
  assert.ok(!folder.tree().some(path => path.startsWith('Trip/')), 'the old folder is gone');
  assert.equal(folder.tree().filter(path => path.startsWith('Travel/') && path.endsWith('.md')).length, 8);
  await pc.vault.deleteFolder('Travel', 'trash');
  await pc.mirror.settle();
  assert.ok(!folder.tree().some(path => path.startsWith('Travel/')));
  assert.equal(folder.tree().filter(path => path.startsWith('Trash/') && path.endsWith('.md')).length, 8);
  // A folder the person also keeps their own files in is left alone.
  await pc.vault.createFolder('Mine');
  await pc.mirror.settle();
  await (await folder.getDirectoryHandle('Mine')).getFileHandle('own.txt', {create: true});
  await pc.vault.deleteFolder('Mine', 'keep');
  await pc.mirror.settle();
  assert.ok(folder.tree().includes('Mine/own.txt'));
});
