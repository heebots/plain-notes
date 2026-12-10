import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceVault } from '../app/device-backend.mjs';
import { memoryVault, bytes, text } from './helpers.mjs';

test('notes persist across reopening the storage, with search in Korean and English', async () => {
  const {storage, vault} = await memoryVault();
  const note = await vault.create({title: '회의 정리', body: '# Journal\n서울에서 열린 회의', tags: ['project'], folder: 'Work', favorite: true});
  assert.match(text((await storage.get('notes/' + note.id + '.md')).bytes), /\n# Journal/);
  const reopened = await deviceVault(storage);
  for (const term of ['회의', '울에서', 'jour', 'project', 'Work']) assert.equal(reopened.list(term)[0]?.id, note.id, term);
  assert.equal(reopened.list('unknown').length, 0);
  assert.equal(reopened.get(note.id).favorite, true);
});

test('stale writes are refused; trash and restore keep the note', async () => {
  const {vault} = await memoryVault();
  const note = await vault.create({title: 'Initial', body: 'original'});
  const next = await vault.update(note.id, {body: 'changed'}, note.revision);
  await assert.rejects(vault.update(note.id, {body: 'stale'}, note.revision), {status: 409});
  const removed = await vault.update(note.id, {deleted: true}, next.revision);
  assert.equal(vault.list('changed').length, 0);
  assert.equal(vault.list('', true)[0].id, note.id);
  assert.ok(removed.deletedAt);
  const restored = await vault.update(note.id, {deleted: false}, removed.revision);
  assert.equal(restored.deletedAt, null);
  assert.equal(vault.list('changed')[0].id, note.id);
});

test('deleting forever needs Trash and an unchanged note, and removes unused attachments', async () => {
  const {storage, vault} = await memoryVault();
  const shared = await vault.addFile('shared.png', bytes('shared'));
  const own = await vault.addFile('own.png', bytes('own'));
  const keep = await vault.create({title: 'Keep', attachments: [shared]});
  const doomed = await vault.create({title: 'Delete', attachments: [shared, own]});
  await assert.rejects(vault.deleteForever(doomed.id, doomed.revision), {status: 409});
  const trashed = await vault.update(doomed.id, {deleted: true}, doomed.revision);
  await assert.rejects(vault.deleteForever(doomed.id, doomed.revision), {status: 409});
  await vault.deleteForever(doomed.id, trashed.revision);
  assert.throws(() => vault.get(doomed.id), {status: 404});
  assert.ok(await storage.get('files/' + shared.hash), 'still used by another note');
  assert.equal(await storage.get('files/' + own.hash), null);
  assert.equal(vault.get(keep.id).title, 'Keep');
});

test('Trash empties itself 30 days after deletion', async () => {
  const {vault} = await memoryVault();
  const note = await vault.create({title: 'Old'});
  const trashed = await vault.update(note.id, {deleted: true}, note.revision);
  const expires = Date.parse(trashed.deletedAt) + 30 * 24 * 60 * 60 * 1000;
  await vault.purgeExpiredTrash(expires - 1);
  assert.equal(vault.list('', true).length, 1);
  await vault.purgeExpiredTrash(expires);
  assert.equal(vault.list('', true).length, 0);
});

test('Empty Trash checks that Trash has not changed', async () => {
  const {vault} = await memoryVault();
  const a = await vault.create({title: 'A'});
  await vault.update(a.id, {deleted: true}, a.revision);
  const snapshot = vault.trashSnapshot(vault.list('', true));
  const b = await vault.create({title: 'B'});
  await vault.update(b.id, {deleted: true}, b.revision);
  await assert.rejects(vault.emptyTrash(snapshot.revision), {status: 409});
  const current = vault.trashSnapshot(vault.list('', true));
  assert.equal((await vault.emptyTrash(current.revision)).deleted.length, 2);
  assert.equal(vault.list('', true).length, 0);
});

test('batch folders, favorites, tags and trash preserve other note data', async () => {
  const {vault} = await memoryVault();
  const first = await vault.create({title: 'First', body: 'Keep this body', tags: ['existing']});
  const second = await vault.create({title: 'Second', tags: ['project']});
  const unrelated = await vault.create({title: 'Unrelated', folder: 'Old'});
  const ids = [first.id, second.id, first.id];
  assert.deepEqual(await vault.applyToNotes({ids, action: 'folder', value: 'Work'}), {changed: 2, skipped: 0});
  assert.deepEqual(await vault.applyToNotes({ids, action: 'favorites'}), {changed: 2, skipped: 0});
  assert.deepEqual(await vault.applyToNotes({ids, action: 'tag', value: 'project'}), {changed: 1, skipped: 0});
  assert.deepEqual(vault.get(first.id).tags, ['existing', 'project']);
  assert.equal(vault.get(first.id).body, 'Keep this body');
  assert.equal(vault.get(second.id).folder, 'Work');
  assert.deepEqual(await vault.applyToNotes({ids, action: 'trash'}), {changed: 2, skipped: 0});
  assert.deepEqual(await vault.applyToNotes({ids, action: 'trash'}), {changed: 0, skipped: 2});
  assert.equal(vault.get(unrelated.id).folder, 'Old');
  await assert.rejects(vault.applyToNotes({ids, action: 'rename'}), {status: 400});
});

test('folders are validated and survive reopening', async () => {
  const {storage, vault} = await memoryVault();
  assert.equal(await vault.createFolder('  아이디어 / Ideas  '), '아이디어 / Ideas');
  await assert.rejects(vault.createFolder(''), {status: 400});
  await assert.rejects(vault.createFolder('bad\nname'), {status: 400});
  assert.deepEqual((await deviceVault(storage)).folders(), ['아이디어 / Ideas']);
});

test('folders can be renamed (joining an existing one) and deleted, keeping or trashing their notes', async () => {
  const {storage, vault} = await memoryVault();
  await vault.createFolder('Trip');
  await vault.createFolder('Travel');
  const a = await vault.create({title: 'A', folder: 'Trip'});
  const b = await vault.create({title: 'B', folder: 'Travel'});
  const renamed = await vault.renameFolder('Trip', 'Travel');
  assert.deepEqual(renamed, {name: 'Travel', changed: 1});
  assert.equal(vault.get(a.id).folder, 'Travel');
  assert.deepEqual(vault.folders(), ['Travel']);
  assert.equal(await storage.get('folders/' + (await import('../app/note-format.mjs')).sha256Hex('Trip') + '.json'), null);
  // Delete, keeping the notes: they stay, without a folder.
  await vault.createFolder('Work');
  const c = await vault.create({title: 'C', folder: 'Work'});
  assert.deepEqual(await vault.deleteFolder('Work', 'keep'), {changed: 1});
  assert.equal(vault.get(c.id).folder, '');
  assert.ok(!vault.folders().includes('Work'));
  // Delete with the notes: they go to Trash, still in their folder, so restoring brings it back.
  assert.deepEqual(await vault.deleteFolder('Travel', 'trash'), {changed: 2});
  for (const id of [a.id, b.id]) assert.equal(vault.get(id).deleted, true);
  assert.equal(vault.get(b.id).folder, 'Travel');
  assert.deepEqual(vault.folders(), []);
  await assert.rejects(vault.deleteFolder('Travel', 'everything'), {status: 400});
});

test('a tag can be renamed on every note, or removed from every note', async () => {
  const {vault} = await memoryVault();
  const a = await vault.create({title: 'A', tags: ['todo', 'home']});
  const b = await vault.create({title: 'B', tags: ['home']});
  assert.deepEqual(await vault.renameTag('todo', 'home'), {name: 'home', changed: 1});
  assert.deepEqual(vault.get(a.id).tags, ['home']);
  assert.deepEqual(await vault.renameTag('home', ''), {name: '', changed: 2});
  assert.deepEqual(vault.get(a.id).tags, []);
  assert.deepEqual(vault.get(b.id).tags, []);
});
