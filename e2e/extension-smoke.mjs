import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from '../src/server.mjs';
import { settings } from '../src/settings.mjs';

const root = mkdtempSync(join(tmpdir(), 'plain-extension-'));
const {server, origin} = await startServer(settings({PLAIN_NOTES_DATA:join(root, 'data')}));
const extension = join(root, 'extension');
cpSync(fileURLToPath(new URL('../browser-extension', import.meta.url)), extension, {recursive:true});
for (const name of ['manifest.json', 'background.js', 'handoff.js']) {
  const path = join(extension, name);
  // Use a random port to isolate the fixture from the user's running app.
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll('http://127.0.0.1:43147', origin));
}
let context;
try {
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    channel:'chromium',
    args:['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const [initial] = context.pages();
  await initial.goto(origin);
  await initial.locator('#welcomeContinue').click();
  await initial.locator('#skipWelcome').click();
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  assert.match(worker.url(), /chrome-extension:\/\/.*\/background\.js$/);

  async function capture() {
    const [page] = await Promise.all([
      context.waitForEvent('page'),
      worker.evaluate(async () => {
        // Exercise the real handler behind the context menu without clicking browser chrome.
        await saveSelection({selectionText:'A selected excerpt from a conversation', pageUrl:'https://example.test/chat'}, {title:'Extension smoke'});
      }),
    ]);
    await page.locator('#selectionCaptureDialog').waitFor({state:'visible'});
    assert.equal(await page.locator('#selectionCaptureForm textarea').inputValue(), 'A selected excerpt from a conversation');
    assert.equal(await page.locator('#selectionCaptureForm input[name="source"]').inputValue(), 'https://example.test/chat');
    assert.ok(!page.url().includes('selected'));
    return page;
  }

  const cancelled = await capture();
  await cancelled.locator('#selectionCaptureDialog [data-close]').click();
  await cancelled.waitForURL(origin + '/');
  await initial.reload();
  await initial.locator('.shell').waitFor({state:'visible'});
  assert.equal(await initial.locator('.note').count(), 0);
  const saved = await capture();
  await saved.locator('#selectionCaptureDialog .primary').click();
  await saved.waitForURL(origin + '/');
  await saved.getByText('A selected excerpt from a conversation', {exact:true}).last().waitFor();
  assert.equal(await saved.locator('#source').getAttribute('href'), 'https://example.test/chat');
  await saved.reload();
  await saved.getByRole('button', {name:/Extension smoke/}).click();
  await saved.locator('#body').getByText('A selected excerpt from a conversation', {exact:true}).waitFor();
  console.log('Passed installed Chromium extension handoff, cancellation, persistence, and source link.');
} finally {
  await context?.close();
  await new Promise(resolve => server.close(resolve));
  rmSync(root, {recursive:true, force:true});
}
