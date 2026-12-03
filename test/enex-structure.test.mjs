import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.mjs';
import { importFiles, enmlToMarkdown } from '../src/exchange.mjs';
import { readTableBlock } from '../app/table-format.mjs';

const enex = content => Buffer.from(`<?xml version="1.0"?><en-export><note><title>T</title><content><![CDATA[<en-note>${content}</en-note>]]></content></note></en-export>`);
const importOne = content => {
  const vault = new Vault(mkdtempSync(join(tmpdir(), 'plain-notes-import-')));
  importFiles(vault, new Map([['n.enex', enex(content)]]));
  return vault.list('')[0].body;
};

test('Evernote checkboxes become one checklist', () => {
  const body = importOne('<div><en-todo checked="true"/>Done item</div><div><en-todo checked="false"/>Open item</div><div><en-todo/>Third</div>');
  assert.equal(body, '- [x] Done item\n- [ ] Open item\n- [ ] Third');
});

test('Evernote tables keep rows and columns', () => {
  const body = importOne('<p>Before</p><table><tr><td>Name</td><td>Qty</td></tr><tr><td>A &amp; B</td><td><div>1</div><div>2</div></td></tr><tr><td>C | D</td></tr></table><p>After</p>');
  const lines = body.split('\n');
  const start = lines.findIndex(line => line.startsWith('|'));
  const table = readTableBlock(lines, start);
  assert.deepEqual(table.headers, ['Name', 'Qty']);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[1][1], '');
  assert.ok(body.startsWith('Before') && body.endsWith('After'));
});

test('checkbox inside a table cell is kept as a symbol', () => {
  assert.match(enmlToMarkdown('<table><tr><td>H</td></tr><tr><td><en-todo checked="true"/>x</td></tr></table>'), /☑ x/);
});

test('nested tables are flattened into the outer cell', () => {
  const body = enmlToMarkdown('<table><tr><td>Outer</td></tr><tr><td><table><tr><td>in1</td><td>in2</td></tr></table></td></tr></table>');
  assert.match(body, /in1 in2/);
  assert.doesNotMatch(body, /@@PLAINNOTES/);
});
