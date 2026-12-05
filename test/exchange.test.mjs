import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { importIntoVault, exportFromVault, readBatch } from '../app/web-exchange.mjs';
import { unzip, zip, archivePath } from '../app/web-zip.mjs';
import { md5Hex } from '../app/md5.mjs';
import { decodeTableCell, readTableBlock, writeTableBlock } from '../app/table-format.mjs';
import { cleanRichMarkup, richPrefix } from '../app/rich-format.mjs';
import { memoryVault, bytes, text, blobBytes } from './helpers.mjs';

const input = items => new Map(items.map(([name, data]) => [name, typeof data === 'string' ? bytes(data) : data]));
const zipBytes = async entries => blobBytes(zip([...entries]));
const exported = async (vault, ids, format) => {
  const {blob, name} = await exportFromVault(vault, ids, format);
  return {name, bytes: await blobBytes(blob)};
};

test('MD5 matches Node for the sizes ENEX resources use', () => {
  for (const size of [0, 3, 55, 56, 64, 1000, 70_000]) {
    const data = new Uint8Array(size).map((_, index) => index * 7);
    assert.equal(md5Hex(data), createHash('md5').update(data).digest('hex'));
  }
});

test('ZIP files written here are read back, and damaged ones are refused', async () => {
  const archive = await zipBytes(new Map([['a.txt', bytes('one')], ['dir/b.txt', bytes('two')]]));
  const entries = await unzip(archive);
  assert.equal(text(entries.get('dir/b.txt')), 'two');
  await assert.rejects(unzip(archive.subarray(0, -5)), {status: 400});
  const corrupt = archive.slice(); corrupt[40] ^= 1;
  await assert.rejects(unzip(corrupt), {status: 400});
  assert.throws(() => archivePath('../outside'), {status: 400});
});

test('imports TXT, HTML, Obsidian properties and attachment, and nested Notion ZIP', async () => {
  const {vault} = await memoryVault();
  const notion = await zipBytes(input([['Page.md', '# Welcome\n\n![photo](files/test.png)'], ['files/test.png', 'png bytes']]));
  const outer = await zipBytes(new Map([['Notion export.zip', notion]]));
  const uploads = input([
    ['daily.txt', 'A quick thought'],
    ['web.html', '<title>Example</title><script>ignored()</script><p><strong>Hello</strong> world.</p>'],
    ['Obsidian/Folder/start.md', '---\ncreated: 2024-04-07\ntags:\n  - project\n  - 한국어\n---\n# Start\n![[paper.pdf]]'],
    ['Obsidian/Folder/paper.pdf', 'bytes'],
    ['Export.zip', outer],
  ]);
  assert.equal((await importIntoVault(vault, uploads)).imported, 4);
  const note = vault.list('Start')[0];
  assert.equal(note.folder, 'Obsidian/Folder');
  assert.deepEqual(note.tags, ['project', '한국어']);
  assert.equal(note.created, '2024-04-07T00:00:00.000Z');
  assert.equal(text(await vault.readFile(note.attachments[0].hash)), 'bytes');
  assert.match(vault.list('Welcome')[0].body, /attachment:/);
  assert.match(vault.list('Example')[0].body, /\*\*Hello\*\*/);
  assert.equal(vault.list('ignored').length, 0);
});

test('ENEX keeps UTF-8 and UTF-16, metadata, the resource and its reference', async () => {
  const {vault} = await memoryVault();
  const payload = bytes('resource bytes');
  const md5 = createHash('md5').update(payload).digest('hex');
  const enex = '<en-export><note><title>기록 &amp; Notes</title>' +
    '<content><![CDATA[<en-note><div>Hello</div><en-media hash="' + md5 + '" type="application/pdf"/></en-note>]]></content>' +
    '<created>20240517T142115Z</created><updated>20240518T142115Z</updated><tag>archive</tag><note-attributes><source-url>https://example.com/note</source-url></note-attributes>' +
    '<resource><data encoding="base64">' + Buffer.from(payload).toString('base64') + '</data><mime>application/pdf</mime><resource-attributes><file-name>paper.pdf</file-name></resource-attributes></resource></note></en-export>';
  assert.equal((await importIntoVault(vault, input([['archive.enex', enex]]))).imported, 1);
  const [note] = vault.list();
  assert.equal(note.title, '기록 & Notes');
  assert.equal(note.created, '2024-05-17T14:21:15.000Z');
  assert.deepEqual(note.tags, ['archive']);
  assert.equal(note.source, 'https://example.com/note');
  assert.match(note.body, /attachment:/);
  assert.deepEqual(await vault.readFile(note.attachments[0].hash), payload);
  const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from(enex, 'utf16le')]);
  assert.equal((await importIntoVault(vault, new Map([['utf16.enex', utf16]]))).imported, 1);
  assert.equal(vault.list('기록').length, 2);
});

test('damaged ENEX and ZIP files leave the notes untouched', async () => {
  const {vault} = await memoryVault();
  const original = await vault.create({title: 'Keep', body: 'Original text'});
  const enex = '<en-export><note><title>Candidate</title><content><![CDATA[<en-note>text</en-note>]]></content></note>';
  for (const malformed of [enex, enex + '<note><title>Incomplete</title></en-export>']) {
    await assert.rejects(importIntoVault(vault, input([['damaged.enex', malformed]])), {status: 400});
  }
  const valid = await zipBytes(new Map([['note.txt', bytes('candidate')]]));
  const namesDiffer = valid.slice(); namesDiffer[30] = 'N'.charCodeAt(0);
  for (const damaged of [valid.subarray(0, -1), namesDiffer]) {
    await assert.rejects(importIntoVault(vault, new Map([['damaged.zip', damaged]])), {status: 400});
  }
  assert.deepEqual(vault.list().map(note => note.id), [original.id]);
  assert.equal((await importIntoVault(vault, input([['repaired.enex', enex + '</en-export>']]))).imported, 1);
});

test('a ZIP backup keeps note data and attachments and leaves out Trash', async () => {
  const {vault: original} = await memoryVault();
  const {vault: target} = await memoryVault();
  const attach = await original.addFile('이미지.png', bytes('data'));
  const note = await original.create({title: 'Keep', body: '# Backup', folder: 'Work', created: '2024-05-17', attachments: [attach]});
  const trash = await original.create({title: 'Trashed'});
  await original.update(trash.id, {deleted: true}, trash.revision);
  const backup = await exported(original, undefined, 'zip');
  assert.equal(backup.name, 'Plain-Notes.zip');
  assert.equal((await unzip(backup.bytes)).size, 2);
  assert.equal((await importIntoVault(target, new Map([['Backup.zip', backup.bytes]]))).imported, 1);
  const restored = target.list()[0];
  assert.equal(restored.title, note.title);
  assert.equal(restored.created, note.created);
  assert.equal(restored.folder, 'Work');
  assert.equal(restored.attachments[0].name, '이미지.png');
  assert.equal(target.list('', true).length, 0);
});

test('Markdown, text and HTML exports: standalone files, bundled attachments, safe HTML', async () => {
  const {vault} = await memoryVault();
  const standalone = await vault.create({title: 'Test <script>', body: '**Bold**\n<script>bad()</script>\n[Safe](https://example.test/)\n[Unsafe](javascript:bad)'});
  const md = await exported(vault, [standalone.id], 'md');
  assert.equal(md.name, 'Plain-Notes-Selected.md');
  assert.match(text(md.bytes), /# Test <script>\n\n\*\*Bold\*\*/);
  const txt = await exported(vault, [standalone.id], 'txt');
  assert.match(text(txt.bytes), /\nBold\n/);
  const html = text((await exported(vault, [standalone.id], 'html')).bytes);
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html, /href="https:\/\/example\.test\/"/);
  assert.doesNotMatch(html, /<script\b|href="javascript:/i);
  const attachment = await vault.addFile('문서 #1.pdf', bytes('fixture'));
  const attached = await vault.create({title: 'Attached', attachments: [attachment], body: '[Download](attachment:' + attachment.hash + ')'});
  for (const format of ['md', 'txt', 'html']) {
    const bundle = await exported(vault, [attached.id], format);
    assert.equal(bundle.name, 'Plain-Notes-Selected-' + format + '.zip');
    const entries = await unzip(bundle.bytes);
    const asset = [...entries.keys()].find(key => key.startsWith('files/'));
    const note = [...entries.keys()].find(key => key.startsWith('notes/'));
    assert.equal(text(entries.get(asset)), 'fixture');
    assert.ok(text(entries.get(note)).includes('../files/' + encodeURIComponent(asset.slice(6))));
  }
  await assert.rejects(exportFromVault(vault, [standalone.id], '../../wrong'), {status: 400});
});

test('rich notes keep safe styles in exports and come back from a Markdown export', async () => {
  const {vault: source} = await memoryVault();
  const {vault: restored} = await memoryVault();
  const image = await source.addFile('sample.png', bytes('image fixture'));
  const markup = '<figure><img data-attachment="' + image.hash + '" style="width:40%" onerror="alert(1)"><figcaption>Caption</figcaption></figure>' +
    '<table><tr><td colspan="2"><strong>Cell</strong></td></tr></table><p style="text-align:center;position:fixed"><mark>Highlighted</mark><a href="javascript:alert(1)">text</a></p>';
  const note = await source.create({title: 'Rich note', body: richPrefix + markup, attachments: [image]});
  const sanitized = cleanRichMarkup(markup);
  assert.match(sanitized, /width:40%.*Caption.*colspan="2".*text-align:center/);
  assert.doesNotMatch(sanitized, /onerror|position:fixed|javascript:/);
  const html = await unzip((await exported(source, [note.id], 'html')).bytes);
  const page = text([...html].find(([name]) => name.endsWith('.html'))[1]);
  assert.match(page, /<img style="width:40%" src="\.\.\/files\//);
  assert.doesNotMatch(page, /onerror|javascript:/);
  const markdown = (await exported(source, [note.id], 'md')).bytes;
  assert.equal((await importIntoVault(restored, new Map([['Notes.zip', markdown]]))).imported, 1);
  const back = restored.list()[0];
  assert.match(back.body, new RegExp('data-attachment="' + image.hash + '"'));
  assert.deepEqual(await restored.readFile(back.attachments[0].hash), bytes('image fixture'));
});

test('Markdown tables round-trip empty and multiline fields with escaped separators', async () => {
  const original = [['[x]', 'Ordering | supplies', '', 'From C:\\tools\nCheck <br> & confirm']];
  const todo = writeTableBlock([], original, true);
  const parsed = readTableBlock(todo.split('\n'), 0);
  assert.equal(parsed.todo, true);
  assert.deepEqual(parsed.rows.map(row => row.map(decodeTableCell)), original);
  const grid = writeTableBlock(['One', 'Two'], [['', '|']]);
  assert.deepEqual(readTableBlock(grid.split('\n'), 0).rows, [['', '|']]);
  const {vault} = await memoryVault();
  const note = await vault.create({title: 'Table fixture', body: todo + '\n\n' + grid + '\n\n<u>Under</u> <span style="color:#355982">Blue</span>'});
  const html = text((await exported(vault, [note.id], 'html')).bytes);
  assert.match(html, /<td>☑<\/td><td>Ordering \| supplies<\/td><td><\/td>/);
  assert.match(html, /Check &lt;br&gt; &amp; confirm/);
  assert.match(html, /<u>Under<\/u> <span style="color:#355982">Blue<\/span>/);
});

test('the upload format from the interface is read strictly', () => {
  const manifest = bytes(JSON.stringify([{path: 'a.md', size: 3}, {path: 'a.md', size: 2}]));
  const header = new Uint8Array(4); new DataView(header.buffer).setUint32(0, manifest.length, true);
  const batch = new Uint8Array([...header, ...manifest, ...bytes('abc'), ...bytes('de')]);
  const entries = readBatch(batch);
  assert.deepEqual([...entries.keys()], ['a.md', 'a (2).md']);
  assert.throws(() => readBatch(batch.subarray(0, -1)), {status: 400});
});
