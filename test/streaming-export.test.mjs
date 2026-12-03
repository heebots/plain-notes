import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.mjs';
import { settings } from '../src/settings.mjs';
import { unzip } from '../src/zip.mjs';

async function app() {
  const data = mkdtempSync(join(tmpdir(), 'plain-notes-server-'));
  const {server, origin, token} = await startServer(settings({PLAIN_NOTES_DATA: data}), 0);
  const api = async (path, {method = 'GET', data: body, raw, headers = {}} = {}) => fetch(origin + '/api/' + path, {
    method, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    headers: {'X-Plain-Notes': token, ...(body === undefined ? {} : {'Content-Type': 'application/json'}), ...headers},
  });
  return {server, origin, api};
}

test('export links are single use and produce a valid backup', async () => {
  const {server, origin, api} = await app();
  try {
    const file = await (await api('files', {method: 'POST', raw: Buffer.from('picture'), headers: {'X-Filename': 'p.png'}})).json();
    await api('notes', {method: 'POST', data: {title: 'one', body: 'hello', attachments: [file]}});
    const {url} = await (await api('export-ticket', {method: 'POST', data: {format: 'zip'}})).json();
    const response = await fetch(origin + url);
    assert.equal(response.status, 200);
    const entries = unzip(Buffer.from(await response.arrayBuffer()));
    assert.equal([...entries.keys()].filter(name => name.startsWith('notes/')).length, 1);
    assert.ok(entries.has('files/' + file.hash));
    assert.equal((await fetch(origin + url)).status, 410);
  } finally { server.close(); }
});

test('backups larger than the old 160 MB limit stream successfully', async () => {
  const {server, origin, api} = await app();
  try {
    const attachments = [];
    for (let i = 0; i < 5; i++) {
      const bytes = Buffer.alloc(38 * 1024 * 1024, i + 1);
      attachments.push(await (await api('files', {method: 'POST', raw: bytes, headers: {'X-Filename': i + '.bin'}})).json());
    }
    await api('notes', {method: 'POST', data: {title: 'big', body: '', attachments}});
    const {url} = await (await api('export-ticket', {method: 'POST', data: {}})).json();
    const response = await fetch(origin + url);
    assert.equal(response.status, 200);
    let size = 0;
    for await (const chunk of response.body) size += chunk.length;
    assert.ok(size > 190 * 1024 * 1024);
  } finally { server.close(); }
});

test('download links need no session header but still reject foreign sites', async () => {
  const {server, origin, api} = await app();
  try {
    await api('notes', {method: 'POST', data: {title: 'x', body: 'y'}});
    const {url} = await (await api('export-ticket', {method: 'POST', data: {format: 'md'}})).json();
    assert.equal((await fetch(origin + url, {headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403);
    assert.equal((await api('export', {method: 'POST', data: {format: 'txt'}})).status, 200);
  } finally { server.close(); }
});

test('a background app stops after its windows stop checking in', async () => {
  const data = mkdtempSync(join(tmpdir(), 'plain-notes-idle-'));
  const {server} = await startServer(settings({PLAIN_NOTES_DATA: data}), 0, {idleShutdown: 1});
  const closed = new Promise(resolve => server.once('close', resolve));
  const result = await Promise.race([closed.then(() => 'closed'), new Promise(resolve => setTimeout(() => resolve('running'), 40_000))]);
  if (result !== 'closed') server.close();
  assert.equal(result, 'closed');
});
