import assert from 'node:assert/strict';
// The extension hands a selection to the Plain Notes app, served here like GitHub Pages.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const root = mkdtempSync(join(tmpdir(), 'plain-extension-'));
const project = fileURLToPath(new URL('../', import.meta.url));
const serve = spawn(process.execPath, ['scripts/serve.mjs', join(root, 'site')], {cwd: project, env: {...process.env, PORT: '0'}, stdio: ['ignore', 'pipe', 'inherit']});
const server = {close: done => { serve.kill(); done(); }};
const appUrl = await new Promise((resolve, reject) => {
  serve.stdout.on('data', chunk => { const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\/plain-notes\/app\//)?.[0]; if (url) resolve(url); });
  serve.on('exit', code => reject(new Error('serve exited ' + code)));
});
const origin = appUrl.replace(/\/$/, '');
const extension = join(root, 'extension');
cpSync(fileURLToPath(new URL('../browser-extension', import.meta.url)), extension, {recursive:true});
for (const name of ['manifest.json', 'background.js']) {
  const path = join(extension, name);
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll('https://heebots.github.io/plain-notes/app/', appUrl));
}
let context;
try {
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    channel:'chromium',
    args:['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  const [initial] = context.pages();
  await initial.goto(appUrl);
  await initial.locator('#welcomeContinue').click();
  if (await initial.locator('#welcomeFolderStep').isVisible()) await initial.locator('#welcomeFolderLater').click();
  await initial.locator('#skipWelcome').click();
  await initial.locator('.shell').waitFor({state:'visible'});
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
  await cancelled.waitForURL(appUrl);
  await initial.reload();
  await initial.locator('.shell').waitFor({state:'visible'});
  assert.equal(await initial.locator('.note').count(), 0);
  const saved = await capture();
  await saved.locator('#selectionCaptureDialog .primary').click();
  await saved.waitForURL(appUrl);
  await saved.getByText('A selected excerpt from a conversation', {exact:true}).last().waitFor();
  assert.equal(await saved.locator('#source').getAttribute('href'), 'https://example.test/chat');
  await saved.reload();
  await saved.getByRole('button', {name:/Extension smoke/}).click();
  await saved.locator('#body').getByText('A selected excerpt from a conversation', {exact:true}).waitFor();
  console.log('Passed Chromium extension handoff to the Plain Notes app: cancellation, saving on the device, persistence, source link.');
} finally {
  await context?.close();
  await new Promise(resolve => server.close(resolve));
  rmSync(root, {recursive:true, force:true});
}
