import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault, HISTORY_LIMIT, HISTORY_INTERVAL } from '../src/vault.mjs';

const fresh = () => new Vault(mkdtempSync(join(tmpdir(), 'plain-notes-test-')));
const historyCount = vault => readdirSync(join(vault.root, 'history')).length;

test('autosave bursts keep only the window start and the latest revision', () => {
  const vault = fresh();
  let note = vault.create({title: 'a', body: ''});
  const first = note.revision;
  for (let i = 0; i < 50; i++) note = vault.update(note.id, {body: 'v' + i}, note.revision);
  assert.equal(historyCount(vault), 2);
  assert.equal(vault.getRevision(note.id, first).body, '');
  assert.equal(vault.getRevision(note.id, note.revision).body, 'v49');
  // The chain skips removed intermediate snapshots.
  assert.equal(note.parentRevision, first);
});

test('snapshots are capped per note', () => {
  const vault = fresh();
  let note = vault.create({title: 'a', body: ''});
  for (let i = 0; i < HISTORY_LIMIT + 15; i++) {
    for (const entry of vault.historyIndex().get(note.id) || []) {
      entry.time -= HISTORY_INTERVAL + 1;
      if (entry.start) entry.start -= HISTORY_INTERVAL + 1;
    }
    note = vault.update(note.id, {body: 'v' + i}, note.revision);
  }
  assert.equal(historyCount(vault), HISTORY_LIMIT);
});

test('moving to trash always keeps the prior version', () => {
  const vault = fresh();
  let note = vault.create({title: 'a', body: 'one'});
  note = vault.update(note.id, {body: 'two'}, note.revision);
  note = vault.update(note.id, {body: 'three'}, note.revision);
  note = vault.update(note.id, {deleted: true}, note.revision);
  const bodies = vault.revisions(note.id).map(item => vault.getRevision(note.id, item.revision).body);
  assert.ok(bodies.includes('three'));
});

test('search finds words, prefixes, substrings and Korean text', () => {
  const vault = fresh();
  vault.create({title: '회의록', body: '다음 주 출시 일정'});
  vault.create({title: 'Grocery', body: 'apples and bananas'});
  assert.equal(vault.list('출시')[0].title, '회의록');
  assert.equal(vault.list('appl')[0].title, 'Grocery');
  assert.equal(vault.list('nanas')[0].title, 'Grocery');
  assert.equal(vault.list('zz').length, 0);
});

test('index follows edits, trash and restore', () => {
  const vault = fresh();
  let note = vault.create({title: 'alpha', body: 'needle'});
  note = vault.update(note.id, {body: 'haystack'}, note.revision);
  assert.equal(vault.list('needle').length, 0);
  assert.equal(vault.list('haystack').length, 1);
  note = vault.update(note.id, {deleted: true}, note.revision);
  assert.equal(vault.list('haystack').length, 0);
  vault.update(note.id, {deleted: false}, note.revision);
  assert.equal(vault.list('haystack').length, 1);
});

test('external edits are detected and never overwritten', () => {
  const vault = fresh();
  const note = vault.create({title: 'a', body: 'mine'});
  const file = join(vault.root, 'notes', note.id + '.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('mine', 'theirs'));
  assert.throws(() => vault.update(note.id, {body: 'overwrite'}, note.revision), {status: 409});
  assert.equal(vault.get(note.id).body, 'theirs');
});

test('sync conflict copies appear as separate read-only notes', () => {
  const vault = fresh();
  const note = vault.create({title: 'a', body: 'x'});
  const file = join(vault.root, 'notes', note.id + '.md');
  writeFileSync(join(vault.root, 'notes', note.id + ' (1).md'), readFileSync(file));
  vault.refresh(true);
  const copy = [...vault.notes.values()].find(item => item.fileConflict);
  assert.ok(copy);
  assert.throws(() => vault.update(copy.id, {body: 'y'}, copy.revision), {status: 409});
});

test('permanent delete removes attachments no other note uses', () => {
  const vault = fresh();
  const own = vault.addFile('own.png', Buffer.from('own'));
  const shared = vault.addFile('shared.png', Buffer.from('shared'));
  vault.create({title: 'keeper', body: '![x](attachment:' + shared.hash + ')', attachments: [shared]});
  let note = vault.create({title: 'gone', body: '', attachments: [own, shared]});
  note = vault.update(note.id, {deleted: true}, note.revision);
  vault.deleteForever(note.id, note.revision);
  assert.equal(existsSync(join(vault.root, 'files', own.hash)), false);
  assert.equal(existsSync(join(vault.root, 'files', shared.hash)), true);
});

test('attachments referenced only by another note history are kept', () => {
  const vault = fresh();
  const image = vault.addFile('i.png', Buffer.from('img'));
  let other = vault.create({title: 'other', body: '', attachments: [image]});
  other = vault.update(other.id, {attachments: [], body: 'removed'}, other.revision);
  let note = vault.create({title: 'gone', body: '', attachments: [image]});
  note = vault.update(note.id, {deleted: true}, note.revision);
  vault.deleteForever(note.id, note.revision);
  assert.equal(existsSync(join(vault.root, 'files', image.hash)), true);
});

test('empty trash removes notes, snapshots and their files', () => {
  const vault = fresh();
  const image = vault.addFile('i.png', Buffer.from('img2'));
  let note = vault.create({title: 'gone', body: '', attachments: [image]});
  note = vault.update(note.id, {deleted: true}, note.revision);
  const result = vault.emptyTrash(vault.trashSnapshot(vault.list('', true)).revision);
  assert.deepEqual(result.deleted, [note.id]);
  assert.equal(historyCount(vault), 0);
  assert.equal(existsSync(join(vault.root, 'files', image.hash)), false);
});

test('a new Vault instance reads what another instance wrote', () => {
  const vault = fresh();
  const note = vault.create({title: 'shared', body: 'from mcp'});
  const other = new Vault(vault.root);
  assert.equal(other.get(note.id).body, 'from mcp');
});

test('existing vaults with many snapshots are trimmed to the newest ones', async () => {
  const { utimesSync } = await import('node:fs');
  const { digest, encode } = await import('../src/vault.mjs');
  const vault = fresh();
  const note = vault.create({title: 'old', body: 'x'});
  for (let i = 0; i < 30; i++) {
    const raw = encode({...note, body: 'v' + i, revision: undefined});
    const path = join(vault.root, 'history', note.id + '.' + digest(raw) + '.md');
    writeFileSync(path, raw);
    utimesSync(path, new Date(2020, 0, 1 + i), new Date(2020, 0, 1 + i));
  }
  const reopened = new Vault(vault.root);
  reopened.purgeExpiredTrash();
  const kept = readdirSync(join(vault.root, 'history')).map(name => readFileSync(join(vault.root, 'history', name), 'utf8'));
  assert.equal(kept.length, HISTORY_LIMIT);
  assert.ok(kept.some(raw => raw.endsWith('\nv29')) && !kept.some(raw => raw.endsWith('\nv0')));
});
