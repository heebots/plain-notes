import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';

test('extension hands off selected text only to the local app using a one-use request', async () => {
  const records = {};
  let clicked;
  let message;
  let opened;
  const tabCreated = new Promise(resolve => { opened = resolve; });
  const chrome = {
    contextMenus: {onClicked: {addListener: fn => { clicked = fn; }}},
    tabs: {create: async ({url}) => opened(url)},
    runtime: {
      onInstalled: {addListener() {}},
      onMessage: {addListener: fn => { message = fn; }},
    },
    storage: {session: {
      async get(key) { return key === null ? {...records} : {[key]: records[key]}; },
      async set(value) { Object.assign(records, value); },
      async remove(keys) { for (const key of [keys].flat()) delete records[key]; },
    }},
  };
  runInNewContext(readFileSync(new URL('../browser-extension/background.js', import.meta.url), 'utf8'), {
    chrome, URL, console, crypto: {randomUUID},
  });
  const source = 'https://example.test/web-chat';
  clicked({menuItemId:'plain-notes-selection', selectionText:'A selected paragraph', pageUrl:source}, {title:'Web chat'});
  const url = await tabCreated;
  assert.match(url, /^http:\/\/127\.0\.0\.1:43147\/#plain-notes-capture=[a-f0-9-]{36}$/);
  const id = new URL(url).hash.split('=')[1];
  const request = {type:'plain-notes-capture', id};
  assert.equal(message(request, {frameId:0, url:source}, () => assert.fail('Untrusted origin received a response')), undefined);
  const sender = {frameId:0, url};
  const capture = await new Promise(resolve => message(request, sender, resolve));
  assert.equal(capture.text, 'A selected paragraph');
  assert.equal(capture.source, source);
  await new Promise(resolve => message({...request, consume:true}, sender, resolve));
  assert.equal(await new Promise(resolve => message(request, sender, resolve)), null);
});
