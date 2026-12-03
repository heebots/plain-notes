import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Vault, encode } from '../src/vault.mjs';
import { importFiles, exportVault } from '../src/exchange.mjs';
import { downloadNotes } from '../src/portable-export.mjs';
import { decodeTableCell, readTableBlock, writeTableBlock } from '../app/table-format.mjs';
import { archivePath, zip, unzip } from '../src/zip.mjs';
import { capture } from '../src/ai.mjs';
import { settings } from '../src/settings.mjs';
import { cleanRichMarkup, richPrefix } from '../app/rich-format.mjs';

function vault(t) {
  const root = mkdtempSync(join(tmpdir(), 'plain-notes-'));
  const store = new Vault(root);
  t.after(() => {
    store.db.close();
    rmSync(root, {recursive: true, force: true});
  });
  return store;
}

test('rich Markdown exports keep safe styles, merged cells, and portable image references', t => {
  const source = vault(t);
  const restored = vault(t);
  const image = source.addFile('sample.png', Buffer.from('image fixture'));
  const markup = '<figure><img data-attachment="' + image.hash + '" style="width:40%" onerror="alert(1)"><figcaption>Caption</figcaption></figure>' +
    '<table><tr><td colspan="2"><strong>Cell</strong></td></tr></table><p style="text-align:center;position:fixed"><mark>Highlighted</mark><a href="javascript:alert(1)">text</a></p>';
  const body = richPrefix + markup;
  const note = source.create({title:'Rich note', body, attachments:[image]});
  const sanitized = cleanRichMarkup(markup);
  assert.match(sanitized, /width:40%.*Caption.*colspan="2".*text-align:center/);
  assert.doesNotMatch(sanitized, /onerror|position:fixed|javascript:/);
  const html = unzip(downloadNotes(source, [note.id], 'html').bytes);
  const htmlText = [...html].find(([name]) => name.endsWith('.html'))[1].toString();
  assert.match(htmlText, /<img style="width:40%" src="\.\.\/files\//);
  assert.match(htmlText, /<td colspan="2"><strong>Cell<\/strong><\/td>/);
  assert.doesNotMatch(htmlText, /onerror|javascript:/);
  const markdown = downloadNotes(source, [note.id], 'md').bytes;
  assert.equal(importFiles(restored, new Map([['Notes.zip', markdown]])).imported, 1);
  const transferred = restored.list()[0];
  assert.match(transferred.body, new RegExp('data-attachment="' + image.hash + '"'));
  assert.deepEqual(restored.readFile(transferred.attachments[0].hash), Buffer.from('image fixture'));
});

test('two offline vault copies keep both edits when their history files converge', t => {
  const pc = vault(t);
  const mobile = vault(t);
  const original = pc.create({title:'Sync test', body:'Shared baseline'});
  const options = {encoding:'utf8'};
  const pathFor = (store, directory, filename) => join(store.root, directory, filename);
  const copy = (from, to, directory, filename) => writeFileSync(pathFor(to, directory, filename), readFileSync(pathFor(from, directory, filename)));
  copy(pc, mobile, 'notes', original.id + '.md');
  copy(pc, mobile, 'history', original.id + '.' + original.revision + '.md');
  const left = pc.update(original.id, {body:'PC offline edit'}, original.revision);
  const right = mobile.update(original.id, {body:'Second device offline edit'}, original.revision);
  copy(mobile, pc, 'history', original.id + '.' + right.revision + '.md');
  copy(pc, mobile, 'history', original.id + '.' + left.revision + '.md');
  copy(mobile, pc, 'notes', original.id + '.md');
  assert.equal(pc.get(original.id).body, 'Second device offline edit');
  assert.equal(pc.revisions(original.id).find(item => item.revision === left.revision).alternate, true);
  assert.equal(mobile.getRevision(original.id, left.revision).body, 'PC offline edit');
  const recovered = pc.create(pc.getRevision(original.id, left.revision));
  assert.notEqual(recovered.id, original.id);
  assert.equal(recovered.body, 'PC offline edit');
  assert.equal(pc.get(original.id).revision, right.revision);
  writeFileSync(pathFor(pc, 'history', original.id + '.' + left.revision + '.md'), 'incomplete transfer', options);
  assert.throws(() => pc.getRevision(original.id, left.revision), {status:409});
  assert.ok(!pc.revisions(original.id).some(item => item.revision === left.revision));
});

test('portable export provides standalone files and bundles selected attachments safely', t => {
  const store = vault(t);
  const standalone = store.create({title:'Test <script>', body:'**Bold**\n<script>bad()</script>\n[Safe](https://example.test/)\n[Unsafe](javascript:bad)'});
  const md = downloadNotes(store, [standalone.id], 'md');
  assert.equal(md.name, 'Plain-Notes-Selected.md');
  assert.match(md.bytes.toString(), /# Test <script>\n\n\*\*Bold\*\*/);
  const txt = downloadNotes(store, [standalone.id], 'txt');
  assert.equal(txt.name, 'Plain-Notes-Selected.txt');
  assert.match(txt.bytes.toString(), /\nBold\n/);
  assert.doesNotMatch(txt.bytes.toString(), /\*\*Bold\*\*/);
  const html = downloadNotes(store, [standalone.id], 'html');
  assert.equal(html.name, 'Plain-Notes-Selected.html');
  assert.match(html.bytes.toString(), /<strong>Bold<\/strong>/);
  assert.match(html.bytes.toString(), /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html.bytes.toString(), /href="https:\/\/example\.test\/"/);
  assert.doesNotMatch(html.bytes.toString(), /<script>|href="javascript:/);
  const task = store.create({title:'Checklist', body:'- [x] Done\n- [ ] Open\n\n~~Later~~'});
  const taskHtml = downloadNotes(store, [task.id], 'html').bytes.toString();
  assert.match(taskHtml, /☑ Done\n☐ Open/);
  assert.match(taskHtml, /<s>Later<\/s>/);
  const attachment = store.addFile('문서 #1.pdf', Buffer.from('fixture'));
  const attached = store.create({title:'Attached', attachments:[attachment], body:'[Download](attachment:' + attachment.hash + ')'});
  for (const format of ['md','txt','html']) {
    const exported = downloadNotes(store, [attached.id], format);
    assert.equal(exported.name, 'Plain-Notes-Selected-' + format + '.zip');
    const entries = unzip(exported.bytes);
    assert.equal(entries.size, 2);
    const asset = [...entries.keys()].find(key => key.startsWith('files/'));
    const note = [...entries.keys()].find(key => key.startsWith('notes/'));
    assert.equal(entries.get(asset).toString(), 'fixture');
    assert.ok(entries.get(note).toString().includes('../files/' + encodeURIComponent(asset.slice(6))));
  }
  assert.throws(() => downloadNotes(store, [standalone.id], '../../wrong'), {status:400});
});

test('Markdown tables round-trip empty and multiline fields with escaped separators', t => {
  const original = [['[x]', 'Ordering | supplies', '', 'From C:\\tools\nCheck <br> & confirm']];
  const todo = writeTableBlock([], original, true);
  const parsed = readTableBlock(todo.split('\n'), 0);
  assert.equal(parsed.todo, true);
  assert.deepEqual(parsed.rows.map(row => row.map(decodeTableCell)), original);
  const grid = writeTableBlock(['One', 'Two'], [['', '|']]);
  assert.deepEqual(readTableBlock(grid.split('\n'), 0).rows, [['', '|']]);
  const store = vault(t);
  const note = store.create({title:'Table fixture', body: todo + '\n\n' + grid + '\n\n<u>Under</u> <span style="color:#355982">Blue</span>'});
  const html = downloadNotes(store, [note.id], 'html').bytes.toString();
  assert.match(html, /<td>☑<\/td><td>Ordering \| supplies<\/td><td><\/td>/);
  assert.match(html, /Check &lt;br&gt; &amp; confirm/);
  assert.match(html, /<u>Under<\/u> <span style="color:#355982">Blue<\/span>/);
});
const input = items => new Map(items.map(([name, data]) => [name, Buffer.from(data)]));

test('Markdown persists across reopen, with FTS for Korean and English', t => {
  const store = vault(t);
  const note = store.create({title: '회의 정리', body: '# Journal\n서울에서 열린 회의', tags: ['project'], folder: 'Work', favorite: true});
  assert.match(readFileSync(join(store.root, 'notes', note.id + '.md'), 'utf8'), /\n# Journal/);
  const reopened = new Vault(store.root);
  t.after(() => reopened.db.close());
  for (const term of ['회의','울에서','jour','project','Work','"회의"']) assert.equal(reopened.list(term)[0]?.id, note.id, term);
  assert.equal(reopened.list('unknown').length, 0);
  assert.equal(reopened.get(note.id).favorite, true);
  const path = join(store.root, 'notes', note.id + '.md');
  writeFileSync(path, '\uFEFF' + readFileSync(path, 'utf8').replaceAll('\n', '\r\n'));
  assert.equal(reopened.get(note.id).title, '회의 정리');
});
test('stale writes, trash, restore, external duplicates and revision history', t => {
  const store = vault(t);
  const note = store.create({title: 'Initial', body: 'original'});
  const next = store.update(note.id, {body: 'changed'}, note.revision);
  assert.throws(() => store.update(note.id, {body: 'stale'}, note.revision), {status: 409});
  assert.match(readFileSync(join(store.root, 'history', note.id + '.' + note.revision + '.md'), 'utf8'), /original$/);
  assert.match(readFileSync(join(store.root, 'history', note.id + '.' + next.revision + '.md'), 'utf8'), /changed$/);
  writeFileSync(join(store.root, 'notes', note.id + ' Conflict.md'), encode({...next, body: 'other version'}));
  writeFileSync(join(store.root, 'notes', 'Broken.md'), '<!-- plain-notes {broken');
  const conflict = store.list('other version')[0];
  assert.equal(conflict.fileConflict, note.id + ' Conflict.md');
  assert.throws(() => store.update(conflict.id, {}, conflict.revision), {status: 409});
  assert.deepEqual(store.issues, ['Broken.md']);
  assert.throws(() => exportVault(store), {status: 409});
  const removed = store.update(note.id, {deleted: true}, next.revision);
  assert.equal(store.list('changed').length, 0);
  assert.equal(store.list('', true)[0].id, note.id);
  const restored = store.update(note.id, {deleted: false}, removed.revision);
  assert.equal(restored.id, store.list('changed')[0].id);
});

test('imports TXT, HTML, Obsidian properties and attachment, and nested Notion ZIP', t => {
  const store = vault(t);
  const notion = zip(input([['Page.md', '# Welcome\n\n![photo](files/test.png)'], ['files/test.png', 'png bytes']]));
  const inner = zip(new Map([['Notion export.zip', notion]]));
  const uploads = input([
    ['daily.txt', 'A quick thought'],
    ['web.html', '<title>Example</title><script>ignored()</script><p><strong>Hello</strong> world.</p>'],
    ['Obsidian/Folder/start.md', '---\ncreated: 2024-04-07\ntags:\n  - project\n  - 한국어\n---\n# Start\n![[paper.pdf]]'],
    ['Obsidian/Folder/paper.pdf', 'bytes'],
  ]);
  uploads.set('Export.zip', inner);
  const source = Buffer.from(uploads.get('Obsidian/Folder/start.md'));
  assert.equal(importFiles(store, uploads).imported, 4);
  assert.deepEqual(source, uploads.get('Obsidian/Folder/start.md'));
  const note = store.list('Start')[0];
  assert.equal(note.folder, 'Obsidian/Folder');
  assert.deepEqual(note.tags, ['project', '한국어']);
  assert.equal(note.created, '2024-04-07T00:00:00.000Z');
  assert.equal(store.readFile(note.attachments[0].hash).toString(), 'bytes');
  assert.match(store.list('Welcome')[0].body, /attachment:/);
  assert.match(store.list('Example')[0].body, /\*\*Hello\*\*/);
  assert.equal(store.list('ignored').length, 0);
});
test('ENEX preserves UTF-8, metadata, resource and ENML reference', t => {
  const store = vault(t);
  const payload = Buffer.from('resource bytes');
  const md5 = createHash('md5').update(payload).digest('hex');
  const enex = '<!DOCTYPE en-export SYSTEM "http://example.test/dtd"><en-export><note><title>기록 &amp; Notes</title>' +
    '<content><![CDATA[<en-note><div>Hello</div><en-media hash="' + md5 + '" type="application/pdf"/></en-note>]]></content>' +
    '<created>20240517T142115Z</created><updated>20240518T142115Z</updated><tag>archive</tag><note-attributes><source-url>https://example.com/note</source-url></note-attributes>' +
    '<resource><data encoding="base64">' + payload.toString('base64') + '</data><mime>application/pdf</mime><resource-attributes><file-name>paper.pdf</file-name></resource-attributes></resource></note></en-export>';
  assert.equal(importFiles(store, input([['archive.enex', enex]])).imported, 1);
  const [note] = store.list();
  assert.equal(note.title, '기록 & Notes');
  assert.equal(note.created, '2024-05-17T14:21:15.000Z');
  assert.equal(note.updated, '2024-05-18T14:21:15.000Z');
  assert.deepEqual(note.tags, ['archive']);
  assert.equal(note.source, 'https://example.com/note');
  assert.match(note.body, /attachment:/);
  assert.deepEqual(store.readFile(note.attachments[0].hash), payload);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(enex, 'utf16le')]);
  assert.equal(importFiles(store, new Map([['utf16.enex', utf16]])).imported, 1);
  assert.equal(store.list('기록').length, 2);
});

test('truncated ENEX, inconsistent ZIP headers and import limits leave the vault intact', t => {
  const target = vault(t);
  const original = target.create({title:'Keep', body:'Original text'});
  const enex = '<en-export><note><title>Candidate</title><content><![CDATA[<en-note>text</en-note>]]></content></note>';
  for (const malformed of [enex, enex + '<note><title>Incomplete</title></en-export>']) {
    assert.throws(() => importFiles(target, new Map([['damaged.enex', Buffer.from(malformed)]])), {status:400});
  }
  assert.throws(() => importFiles(target, new Map([['too-large.enex', Buffer.alloc(120 * 1024 * 1024 + 1)]])), {status:413});
  const valid = zip(new Map([['note.txt', Buffer.from('candidate')]]));
  const namesDiffer = Buffer.from(valid);
  namesDiffer[30] = 'N'.charCodeAt(0);
  const expandedLength = Buffer.from(valid);
  const directoryOffset = expandedLength.readUInt32LE(expandedLength.length - 6);
  expandedLength.writeUInt32LE(161 * 1024 * 1024, directoryOffset + 24);
  for (const damaged of [valid.subarray(0, -1), namesDiffer, expandedLength]) {
    assert.throws(() => importFiles(target, new Map([['damaged.zip', damaged]])), {status:400});
  }
  assert.deepEqual(target.list().map(note => note.id), [original.id]);
  assert.equal(target.get(original.id).body, 'Original text');
  assert.equal(importFiles(target, new Map([['repaired.enex', Buffer.from(enex + '</en-export>')]])).imported, 1);
});
test('full ZIP transfer excludes Trash while preserving note data and checking integrity', t => {
  const original = vault(t);
  const target = vault(t);
  const attach = original.addFile('이미지.png', Buffer.from('data'));
  const note = original.create({title: 'Keep', body: '# Backup', folder: 'Work', created: '2024-05-17', attachments: [attach]});
  const trash = original.create({title: 'Trashed'});
  original.update(trash.id, {deleted: true}, trash.revision);
  const bundle = exportVault(original);
  assert.equal(unzip(bundle).size, 2);
  assert.equal(importFiles(target, new Map([['Backup.zip', bundle]])).imported, 1);
  assert.equal(target.list()[0].title, note.title);
  assert.equal(target.list('', true).length, 0);
  assert.equal(target.list()[0].created, note.created);
  assert.equal(target.list()[0].folder, 'Work');
  assert.equal(target.list()[0].attachments[0].name, '이미지.png');
  assert.throws(() => archivePath('../outside'), {status: 400});
  assert.throws(() => unzip(bundle.subarray(0, -5)), {status: 400});
  const corrupt = Buffer.from(bundle);
  corrupt[100] ^= 1;
  assert.throws(() => unzip(corrupt), {status: 400});
  writeFileSync(join(original.root, 'files', attach.hash), 'broken');
  assert.throws(() => exportVault(original), {status: 409});
});
test('AI capture validates URLs and saves a distinct note for both scopes', t => {
  const store = vault(t);
  capture(store, {scope: 'thread', summary: 'Decision', source: 'https://example.test/thread'});
  const note = capture(store, {scope: 'excerpt', summary: 'Result', excerpt: 'Selected text', source: 'https://example.test/thread'});
  assert.match(note.body, /Selected text$/);
  assert.equal(note.source, 'https://example.test/thread');
  assert.equal(store.list().length, 2);
  assert.throws(() => capture(store, {scope: 'thread', summary: 'Unsafe', source: 'javascript:1'}), {status: 400});
});
test('stdio MCP discovery, save, search and read, with no update or delete', t => {
  const store = vault(t);
  const note = store.create({title: 'Review', body: 'Meeting notes'});
  const frames = [
    {id: 1, method: 'initialize', params: {protocolVersion: '2025-11-25'}},
    {method: 'notifications/initialized'},
    {id: 2, method: 'tools/list'},
    {id: 3, method: 'tools/call', params: {name: 'search_notes', arguments: {query: 'meeting'}}},
    {id: 4, method: 'tools/call', params: {name: 'read_note', arguments: {id: note.id}}},
    {id: 5, method: 'tools/call', params: {name: 'save_conversation', arguments: {scope: 'thread', summary: 'New AI note', source: 'https://example.test/thread'}}},
    {id: 6, method: 'tools/call', params: {name: 'delete_note', arguments: {id: note.id}}},
  ].map(frame => JSON.stringify({jsonrpc: '2.0', ...frame})).join('\n');
  const env = {...process.env, PLAIN_NOTES_VAULT: store.root};
  const defaultClient = spawnSync(process.execPath, ['src/mcp.mjs'], {input: frames, encoding: 'utf8', env: {...env, PLAIN_NOTES_MCP_READ: '0'}});
  assert.equal(defaultClient.status, 0, defaultClient.stderr);
  const [, defaultTools, blockedSearch, blockedRead, defaultSave] = defaultClient.stdout.trim().split('\n').map(JSON.parse);
  assert.deepEqual(defaultTools.result.tools.map(tool => tool.name), ['save_conversation']);
  assert.equal(blockedSearch.error.code, -32602);
  assert.equal(blockedRead.error.code, -32602);
  assert.equal(defaultSave.result.isError, false);
  const child = spawnSync(process.execPath, ['src/mcp.mjs'], {input: frames, encoding: 'utf8', env: {...env, PLAIN_NOTES_MCP_READ: '1'}});
  assert.equal(child.status, 0, child.stderr);
  const [initialized, listed, searched, read, saved, forbidden] = child.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(initialized.result.protocolVersion, '2025-11-25');
  assert.deepEqual(listed.result.tools.map(tool => tool.name), ['search_notes', 'read_note', 'save_conversation']);
  assert.equal(JSON.parse(searched.result.content[0].text)[0].id, note.id);
  assert.equal(JSON.parse(read.result.content[0].text).body, 'Meeting notes');
  assert.equal(saved.result.isError, false);
  assert.equal(store.list('New AI note')[0].source, 'https://example.test/thread');
  assert.equal(forbidden.error.code, -32602);
});

test('vault settings persist outside the vault and can be pinned', t => {
  const store = vault(t);
  const config = settings({PLAIN_NOTES_DATA: join(store.root, 'settings')});
  const selected = join(store.root, 'synced folder');
  assert.equal(config.set(selected).toLowerCase(), selected.toLowerCase());
  assert.equal(config.current().toLowerCase(), selected.toLowerCase());
  assert.throws(() => config.set('relative'), {status: 400});
  assert.throws(() => config.set('//host/share'), {status: 400});
  assert.throws(() => settings({PLAIN_NOTES_VAULT: selected}).set(store.root), {status: 409});
  assert.ok(readdirSync(config.data).includes('settings.json'));
});

test('empty folders survive reopen and legacy import but are omitted from exports', t => {
  const original = vault(t);
  const target = vault(t);
  assert.equal(original.createFolder('  아이디어 / Ideas  '), '아이디어 / Ideas');
  assert.equal(original.createFolder('아이디어 / Ideas'), '아이디어 / Ideas');
  assert.throws(() => original.createFolder(''), {status: 400});
  assert.throws(() => original.createFolder('bad\nname'), {status: 400});
  const reopened = new Vault(original.root);
  t.after(() => reopened.db.close());
  assert.deepEqual(reopened.listFolders(), ['아이디어 / Ideas']);
  assert.equal(unzip(exportVault(reopened)).size, 0);
  const marker = readdirSync(join(original.root, 'folders'))[0];
  const bundle = zip(new Map([['folders/' + marker, readFileSync(join(original.root, 'folders', marker))]]));
  assert.deepEqual(importFiles(target, new Map([['Folders.zip', bundle]])), {imported: 0, folders: 1});
  assert.deepEqual(target.listFolders(), ['아이디어 / Ideas']);
  assert.equal(target.list().length, 0);
});

test('Trash retention starts on deletion, resets after restore and removes note history', t => {
  const store = vault(t);
  const active = store.create({title: 'Keep'});
  const manual = store.create({title: 'Delete now'});
  assert.throws(() => store.deleteForever(active.id, active.revision), {status: 409});
  const trashed = store.update(manual.id, {deleted: true}, manual.revision);
  assert.throws(() => store.deleteForever(manual.id, manual.revision), {status: 409});
  store.deleteForever(trashed.id, trashed.revision);
  assert.throws(() => store.get(manual.id), {status: 404});
  assert.ok(!readdirSync(join(store.root, 'history')).some(name => name.startsWith(manual.id + '.')));

  const imported = store.create({title: 'Old Trash', deleted: true}, true);
  store.purgeExpiredTrash();
  const pending = store.get(imported.id);
  assert.ok(pending.deletedAt);
  const restored = store.update(imported.id, {deleted: false}, pending.revision);
  assert.equal(restored.deletedAt, null);
  store.applyToNotes({ids: [restored.id], action: 'trash'});
  const expires = Date.parse(store.get(imported.id).deletedAt) + 30 * 24 * 60 * 60 * 1000;
  store.purgeExpiredTrash(expires - 1);
  assert.equal(store.list('', true).length, 1);
  store.purgeExpiredTrash(expires);
  assert.equal(store.list('', true).length, 0);
  assert.deepEqual(store.list().map(note => note.id), [active.id]);
  assert.ok(!readdirSync(join(store.root, 'history')).some(name => name.startsWith(imported.id + '.')));
});

test('batch folders, favorites, tags and trash preserve other note data', t => {
  const store = vault(t);
  const first = store.create({title: 'First', body: 'Keep this body', tags: ['existing']});
  const second = store.create({title: 'Second', tags: ['project']});
  const unrelated = store.create({title: 'Unrelated', folder: 'Old'});
  const ids = [first.id, second.id, first.id];
  assert.deepEqual(store.applyToNotes({ids, action: 'folder', value: 'Work'}), {changed: 2, skipped: 0});
  assert.deepEqual(store.applyToNotes({ids, action: 'favorites'}), {changed: 2, skipped: 0});
  assert.deepEqual(store.applyToNotes({ids, action: 'tag', value: 'project'}), {changed: 1, skipped: 0});
  assert.deepEqual(store.get(first.id).tags, ['existing', 'project']);
  assert.deepEqual(store.get(second.id).tags, ['project']);
  assert.equal(store.get(first.id).body, 'Keep this body');
  assert.equal(store.get(second.id).folder, 'Work');
  assert.equal(store.get(first.id).favorite, true);
  assert.deepEqual(store.applyToNotes({ids, action: 'trash'}), {changed: 2, skipped: 0});
  assert.deepEqual(store.applyToNotes({ids, action: 'trash'}), {changed: 0, skipped: 2});
  assert.equal(store.get(unrelated.id).folder, 'Old');
  assert.throws(() => store.applyToNotes({ids: ['../other'], action: 'trash'}), {status: 400});
});

