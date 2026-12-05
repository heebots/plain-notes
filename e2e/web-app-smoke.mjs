// End-to-end test of the browser app as published on the website: build _site, serve it
// under /plain-notes/ like GitHub Pages, and check notes, attachments, import, export,
// Google Drive sync (against a stand-in Drive), reloads, offline use and installability.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fakeDrive } from '../test/fake-drive.mjs';
import { unzip, zip } from '../src/zip.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'plain-web-'));
const site = join(root, 'site');
execFileSync(process.execPath, ['scripts/build-web-app.mjs', site], {cwd: project, env: {...process.env, GOOGLE_WEB_CLIENT_ID: 'test-client.apps.googleusercontent.com'}});
const types = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json'};
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!path.startsWith('/plain-notes/')) { res.writeHead(404).end(); return; }
  let file = normalize(join(site, path.slice('/plain-notes/'.length)));
  if (!file.startsWith(site)) { res.writeHead(403).end(); return; }
  if (path.endsWith('/')) file = join(file, 'index.html');
  let content;
  try { content = readFileSync(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type': types[extname(file)] || 'application/octet-stream'}).end(content);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + /** @type {any} */ (server.address()).port;
const drive = await fakeDrive();
const browser = await chromium.launch({headless: true, executablePath: process.env.PLAIN_TEST_CHROME});
try {
  const context = await browser.newContext({viewport: {width: 1300, height: 860}, acceptDownloads: true});
  // Google Drive goes to the stand-in; nothing else leaves the machine.
  await context.route(/^https?:\/\//, async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname === 'www.googleapis.com') {
      try { return await route.fulfill({response: await route.fetch({url: drive.base + url.pathname + url.search})}); }
      catch { return undefined; } // The test is shutting down.
    }
    return route.abort();
  });
  const token = drive.issue();
  await context.addInitScript(value => {
    /** @type {any} */ (globalThis).__PLAIN_NOTES_TEST_TOKENS__ = {request: async () => value, signOut() {}};
  }, token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const wait = (selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [selector, text]);

  await page.goto(origin + '/plain-notes/app/');
  await wait('#listHeading', 'All notes');
  assert.equal(await page.locator('html').getAttribute('data-platform'), 'web');
  // Installable: manifest and icons are served, and the service worker takes over.
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  await page.waitForFunction(async () => Boolean(await navigator.serviceWorker.getRegistration()?.then(r => r?.active)));

  // First run without signing in: notes stay in this browser.
  await page.locator('#welcomeDialog').waitFor({state: 'visible'});
  await page.locator('#welcomeName').fill('Sam');
  await page.locator('#welcomeContinue').click();
  await page.locator('#welcomeStorage').waitFor({state: 'visible'});
  assert.equal(await page.locator('#welcomeCloud').isVisible(), true);
  await wait('#welcomeStorage .hint', 'No Plain Notes sign-in is needed');
  await page.locator('#skipWelcome').click();
  await wait('#empty', 'No sign-in needed');
  await page.locator('#new').click();
  await page.locator('#body[contenteditable="true"]').waitFor();
  await page.locator('#title').fill('Browser note');
  await page.locator('#body').pressSequentially('Kept in this browser');
  await wait('#saveStatus', 'Saved');
  await page.reload();
  await wait('#list', 'Browser note');

  // Import works in the browser: a Markdown ZIP with an image, and an ENEX notebook.
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const archive = zip(new Map([['Trip/Packing.md', Buffer.from('# Packing\n\n![pic](pixel.png)\n- [ ] camera')], ['Trip/pixel.png', pixel]]));
  await page.locator('#importInput').setInputFiles({name: 'Obsidian.zip', mimeType: 'application/zip', buffer: archive});
  await wait('#list', 'Packing');
  const enex = '<?xml version="1.0"?><en-export><note><title>From Evernote</title><content><![CDATA[<en-note><div>Hello <b>world</b></div><en-todo checked="true"/>done</en-note>]]></content><tag>travel</tag></note></en-export>';
  await page.locator('#importInput').setInputFiles({name: 'Notebook.enex', mimeType: 'application/xml', buffer: Buffer.from(enex)});
  await wait('#list', 'From Evernote');
  await page.locator('#list').getByText('Packing').first().click();
  await page.waitForFunction(() => document.querySelector('#body img')?.src.startsWith('blob:'));

  // Export from the browser: a full ZIP backup that the computer app can read.
  await page.locator('#transferToggle').click();
  await page.locator('#export').click();
  await page.locator('#exportDialog').waitFor({state: 'visible'});
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#confirmExport').click()]);
  assert.equal(download.suggestedFilename(), 'Plain-Notes.zip');
  const exported = unzip(readFileSync(await download.path()));
  assert.equal([...exported.keys()].filter(name => name.startsWith('notes/')).length, 3);
  assert.ok([...exported.keys()].some(name => name.startsWith('files/')));

  // Google Drive sync, then everything survives a reload.
  await page.locator('#settings').click();
  await wait('#deviceStorageText', 'In this browser on this device');
  await wait('#driveSettingsStatus', 'Off');
  assert.equal(await page.locator('#installApp').isVisible(), true);
  await page.locator('#installApp').click();
  await wait('#installHint', 'Install page as app');
  await page.locator('#settingsAccountCloud').click();
  await page.locator('#cloudAccountDialog').waitFor({state: 'visible'});
  await page.locator('#driveConnect').click();
  await wait('#driveStatus', 'On · last synced');
  assert.equal(drive.byName('Plain Notes').length, 1);
  assert.ok([...drive.files.values()].filter(file => file.data && file.name.endsWith('.md')).length >= 3);
  await page.keyboard.press('Escape');
  await wait('#syncBadgeText', 'Synced');

  // Offline: the installed app still opens and edits are kept.
  await context.setOffline(true);
  await page.reload();
  await wait('#list', 'Browser note');
  await context.setOffline(false);

  assert.deepEqual(errors, []);
  await context.unrouteAll({behavior: 'ignoreErrors'});
  console.log('Web app smoke test passed');
} finally {
  await browser.close();
  server.close();
  await drive.close();
  rmSync(root, {recursive: true, force: true});
}
