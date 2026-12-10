// End-to-end test of Plain Notes as published: build the website, serve it under
// /plain-notes/ like GitHub Pages, and use the app in Chromium. Covers first run, the
// editor, search, folders, tags, Trash, import, export, Google Drive sync against a
// stand-in Drive, deleting the Drive copy, the panes, sharing, reload, offline and install.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fakeDrive } from '../test/fake-drive.mjs';
import { unzip, zip } from '../app/web-zip.mjs';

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
const app = origin + '/plain-notes/app/';
const drive = await fakeDrive();
const browser = await chromium.launch({headless: true, executablePath: process.env.PLAIN_TEST_CHROME});
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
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
    // fresh() says whether the hour-long token is still good; the test makes it run out.
    const g = /** @type {any} */ (globalThis);
    g.__PLAIN_NOTES_TEST_TOKENS__ = {
      request: async () => { g.tokenRequests = (g.tokenRequests || 0) + 1; g.tokenExpired = false; return value; },
      fresh: () => g.tokenExpired ? '' : value, forget() {}, signOut() {},
    };
    // The folder picker cannot be clicked in a test: use the browser's private file system instead.
    /** @type {any} */ (globalThis).__PLAIN_NOTES_TEST_FOLDER__ = true;
  }, token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  const wait = (selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [selector, text]);
  const saved = () => wait('#saveStatus', 'Saved');

  await page.goto(app);
  await wait('#listHeading', 'All notes');
  // Installable: manifest with a share target, icons, and a service worker for offline use.
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.share_target.params.text, 'share-text');
  await page.waitForFunction(async () => Boolean(await navigator.serviceWorker.getRegistration()?.then(r => r?.active)));

  // First run: no sign-in, notes saved on this device.
  await page.locator('#welcomeDialog').waitFor({state: 'visible'});
  await page.locator('#welcomeName').fill('Sam');
  await page.locator('#welcomeContinue').click();
  // Step 2: this device only, a notes folder (on a computer) or sync; the browser-storage
  // warning says when browser storage can be erased.
  await page.locator('#welcomeStorage').waitFor({state: 'visible'});
  assert.equal(await page.locator('#welcomeFolder').isVisible(), true);
  await wait('#welcomeStorage .hint', 'No Plain Notes sign-in is needed');
  assert.equal(await page.locator('#welcomeBrowserWarning').isVisible(), true);
  await page.locator('#skipWelcome').click();
  await wait('#empty', 'No sign-in needed. Notes are saved only on this device.');
  assert.equal(await page.locator('#empty').getByText('Write down your thoughts').count(), 0);
  await wait('#storageLine', 'Saved on this device');

  // Editor: Markdown shortcuts, autosave, reload.
  await page.locator('#new').click();
  await page.locator('#body[contenteditable="true"]').waitFor();
  await page.locator('#title').fill('Browser note');
  await page.locator('#body').pressSequentially('# Heading');
  await wait('#body h1', 'Heading');
  await page.locator('#body').press('Enter');
  await page.locator('#body').pressSequentially('**bold** words');
  await wait('#body strong', 'bold');
  // Text typed after the shortcut is plain again, and a list still starts on the next line.
  assert.equal(await page.locator('#body strong').textContent(), 'bold');
  await page.locator('#body').press('Enter');
  await page.locator('#body').pressSequentially('- item');
  await wait('#body li', 'item');
  await saved();
  // Autosave updates only this note's line in the list, in place.
  const line = await page.locator('#list .note').first().elementHandle();
  await wait('#list', 'bold words');
  assert.equal(await line?.evaluate(node => node.isConnected), true, 'the list item was updated, not rebuilt');
  await page.reload();
  await wait('#list', 'Browser note');
  // With notes, the empty editor gives the usual hint instead of the first-run text.
  await wait('#emptyText', 'Write down your thoughts');

  // Search, folders and tags.
  await page.locator('#addFolder').click();
  await page.locator('#folderName').fill('Work');
  await page.locator('#folderForm button.primary').click();
  await wait('#folders', 'Work');
  await page.locator('#home').click();
  await page.locator('#search').fill('bold');
  await wait('#list', 'Browser note');
  await page.locator('#search').fill('nothing like this');
  await wait('#list', 'No notes');
  await page.locator('#search').fill('');
  await page.locator('#foldersToggle').click();
  assert.equal(await page.locator('#folders').isVisible(), false);
  await page.locator('#foldersToggle').click();
  assert.equal(await page.locator('#folders').isVisible(), true);

  // Panes fold to an icon rail and a thin strip, and come back.
  await page.locator('#toggleSidebar').click();
  assert.equal(await page.locator('.shell').getAttribute('data-sidebar'), 'rail');
  assert.equal(await page.locator('#brandName').isVisible(), false);
  assert.equal(await page.locator('#new').isVisible(), true);
  await page.locator('#toggleList').click();
  assert.equal(await page.locator('.shell').getAttribute('data-list'), 'rail');
  assert.equal(await page.locator('#search').isVisible(), false);
  await page.waitForTimeout(500); // Let the choice reach on-device storage.
  await page.reload();
  await wait('#listHeading', 'All notes');
  assert.equal(await page.locator('.shell').getAttribute('data-sidebar'), 'rail', 'the choice is remembered');
  assert.equal(await page.locator('.shell').getAttribute('data-list'), 'rail');
  await page.locator('#toggleSidebar').click();
  await page.waitForFunction(() => document.querySelector('.shell').dataset.sidebar === undefined);
  await page.locator('#toggleList').click();
  await page.waitForFunction(() => document.querySelector('.shell').dataset.list === undefined);
  assert.equal(await page.locator('#search').isVisible(), true);

  // Trash: delete, then delete forever.
  await page.locator('#new').click();
  await page.locator('#title').fill('Temporary');
  await saved();
  await page.locator('#trash').click();
  await page.locator('#navigation').getByRole('button', {name: 'Trash'}).click();
  await page.locator('.note').filter({hasText: 'Temporary'}).click();
  await page.locator('#deleteForever').click();
  await page.locator('.note').filter({hasText: 'Temporary'}).waitFor({state: 'hidden'});
  await page.locator('#home').click();

  // Import: a Markdown ZIP with an image, and an Evernote notebook.
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const archive = await bytesOf(zip([['Trip/Packing.md', Buffer.from('# Packing\n\n![pic](pixel.png)\n- [ ] camera')], ['Trip/pixel.png', pixel]]));
  await page.locator('#importInput').setInputFiles({name: 'Obsidian.zip', mimeType: 'application/zip', buffer: Buffer.from(archive)});
  await wait('#list', 'Packing');
  const enex = '<?xml version="1.0"?><en-export><note><title>From Evernote</title><content><![CDATA[<en-note><div>Hello <b>world</b></div><en-todo checked="true"/>done</en-note>]]></content><tag>travel</tag></note></en-export>';
  await page.locator('#importInput').setInputFiles({name: 'Notebook.enex', mimeType: 'application/xml', buffer: Buffer.from(enex)});
  await wait('#list', 'From Evernote');
  await wait('#tags', 'travel');
  // Google Keep from Takeout: the JSON is read and its .html copy skipped; a checklist stays one.
  const keepJson = JSON.stringify({title: 'Keep list', isTrashed: false, isPinned: true, userEditedTimestampUsec: 1733400000000000, listContent: [{text: 'eggs', isChecked: true}], labels: [{name: 'groceries'}]});
  const takeout = await bytesOf(zip([['Takeout/Keep/Keep list.json', Buffer.from(keepJson)], ['Takeout/Keep/Keep list.html', Buffer.from('<html><title>Keep list</title></html>')]]));
  await page.locator('#importInput').setInputFiles({name: 'takeout.zip', mimeType: 'application/zip', buffer: Buffer.from(takeout)});
  await wait('#list', 'Keep list');
  assert.equal(await page.locator('#list .note').filter({hasText: 'Keep list'}).count(), 1);
  // Word: headings and emphasis come through.
  const wordXml = '<w:document xmlns:w="w"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>From Word</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold</w:t></w:r><w:r><w:t xml:space="preserve"> text</w:t></w:r></w:p></w:body></w:document>';
  const docx = await bytesOf(zip([['word/document.xml', Buffer.from(wordXml)]]));
  await page.locator('#importInput').setInputFiles({name: 'Report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(docx)});
  await wait('#list', 'From Word');
  await page.locator('#list').getByText('From Word').first().click();
  await wait('#body strong', 'Bold');
  await page.locator('#list').getByText('Packing').first().click();
  await page.waitForFunction(() => document.querySelector('#body img')?.src.startsWith('blob:'));
  // Print / PDF: the printed page shows only the note, with its title as a heading.
  await wait('#printNote', 'Print / PDF');
  await page.emulateMedia({media: 'print'});
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await wait('#printTitle', 'Packing');
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  assert.equal(await page.locator('.textbar').isVisible(), false);
  assert.equal(await page.locator('#body img').isVisible(), true);
  await page.emulateMedia({media: 'screen'});

  // Export: one window to choose what (selected notes, one folder, everything) and the format.
  await page.locator('#transferToggle').click();
  await page.locator('#export').click();
  await page.locator('#exportDialog').waitFor({state: 'visible'});
  await wait('#exportDialog legend', 'What to export');
  assert.equal(await page.locator('#exportScopeAll').isChecked(), true);
  await wait('#exportSelectedLabel', 'Selected notes (1)');
  await wait('#exportDrive', 'Tip: turn on Sync with Google Drive');
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#confirmExport').click()]);
  assert.match(download.suggestedFilename(), /^Plain-Notes-\d{4}-\d{2}-\d{2}\.zip$/);
  const exported = await unzip(new Uint8Array(readFileSync(await download.path())));
  assert.equal([...exported.keys()].filter(name => name.startsWith('notes/')).length, 5);
  assert.ok([...exported.keys()].some(name => name.startsWith('files/')));
  // A large backup goes to the piece-by-piece restore; this one is already here, unchanged.
  const backupBytes = [...readFileSync(await download.path())];
  const restored = await page.evaluate(async data => (await fetch('/api/restore-backup', {method: 'POST', body: new Blob([new Uint8Array(data)])})).json(), backupBytes);
  assert.equal(restored.imported, 0);
  assert.equal(restored.unchanged, 5);
  // One folder, as Markdown.
  if (!await page.locator('#export').isVisible()) await page.locator('#transferToggle').click();
  await page.locator('#export').click();
  await page.locator('#exportScopeFolder').check();
  // The Evernote file imported earlier became the folder "Notebook" (named by the file).
  assert.ok((await page.locator('#exportFolder option').allTextContents()).includes('Notebook'));
  await page.locator('#exportFolder').selectOption('Trip');
  await page.locator('#exportFormat').selectOption('md');
  const [folderExport] = await Promise.all([page.waitForEvent('download'), page.locator('#confirmExport').click()]);
  assert.match(folderExport.suggestedFilename(), /^Trip-md-\d{4}-\d{2}-\d{2}\.zip$/, 'a folder export is named after the folder');
  const folderFiles = [...(await unzip(new Uint8Array(readFileSync(await folderExport.path())))).keys()];
  assert.equal(folderFiles.filter(name => name.endsWith('.md')).length, 1, folderFiles.join());
  assert.ok(folderFiles.some(name => name.includes('Packing')));

  // Settings: where notes are, "Use it as an app", sync status.
  await page.locator('#settings').click();
  await wait('#storageSettings legend', 'Where your notes are');
  await page.locator('#folderChoose').waitFor({state: 'visible'});
  await wait('#storageUsage', 'free in this browser');
  assert.equal(await page.locator('#storageWhereText').isVisible(), false, 'no browser-storage sentence; the warning says it');
  // Text size: a slider from small to large; the note text follows it.
  await page.locator('#editorSize').fill('20');
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--editor-body-size')), '20px');
  await page.locator('#editorSize').fill('14');
  await wait('#installSettings legend', 'Use it as an app');
  // How much this device holds, and the room the browser gives this site.
  await wait('#storageUsage', 'Notes: 5 · Attachments: 1 · ');
  await wait('#storageUsage', 'free in this browser');
  assert.equal(await page.locator('#installSettings').getByText('Nothing to download').count(), 0);
  // Not installed: how to install it in each browser, shown right away.
  await wait('#installHint', 'You can install Plain Notes as an app');
  await wait('#installWays', 'Install page as app');
  await wait('#installWays', 'Add to Home Screen');
  await wait('#driveSettingsStatus', 'Off');
  // Every menu language is complete: Japanese loads its full text, offline included.
  await page.locator('#language').selectOption('ja');
  await wait('#storageSettings legend', 'ノートの保存場所');
  await wait('#installSettings legend', 'アプリとして使う');
  await page.locator('#language').selectOption('en');
  await wait('#storageSettings legend', 'Where your notes are');

  // Google Drive sync.
  await page.locator('#settingsAccountCloud').click();
  await page.locator('#cloudAccountDialog').waitFor({state: 'visible'});
  await page.locator('#driveConnect').click();
  await wait('#driveStatus', 'On · last synced');
  await wait('#driveUsage', 'In Google Drive: ');
  assert.equal(await page.locator('#driveStatus').evaluate(el => getComputedStyle(el).fontWeight), '400');
  assert.match(await page.locator('#driveStatus').evaluate(el => el.parentElement.className), /\bon\b/);
  const order = await page.locator('#cloudAccountDialog .drive-actions button:visible').allTextContents();
  assert.deepEqual(order, ['Sync now', 'Disconnect', 'Delete Drive copy', 'Close']);
  assert.equal(drive.byName('Plain Notes').length, 1);
  // Drive is readable: notes by title in their folders, attachments by name.
  const tree = drive.tree();
  assert.ok(tree.includes('Plain Notes/Browser note.md'), tree.join(', '));
  assert.ok(tree.includes('Plain Notes/Trip/Packing.md'), tree.join(', '));
  assert.ok(tree.includes('Plain Notes/Attachments/pixel.png'), tree.join(', '));
  // Attachments safely in Drive can leave this device and come back when opened.
  await page.locator('#driveAttachments').waitFor({state: 'visible'});
  await page.locator('#releaseSpace').click();
  await wait('#message', 'Removed 1 downloaded attachments');
  await page.locator('#cloudAccountDialog [data-close]').click();
  await wait('#syncBadgeText', 'Synced');
  // With sync on, the export window says the full backup is already in Drive.
  if (!await page.locator('#export').isVisible()) await page.locator('#transferToggle').click();
  await page.locator('#export').click();
  await wait('#exportDrive', 'Your full backup is already in Google Drive');
  await page.locator('#exportDialog [data-close]').click();
  await page.locator('#settings').click();
  await wait('#storageUsage', 'Attachments: 1 (1 only in Drive)');
  await page.keyboard.press('Escape');
  await page.locator('#list').getByText('Browser note').first().click();
  await page.locator('#list').getByText('Packing').first().click();
  await page.waitForFunction(() => document.querySelector('#body img')?.src.startsWith('blob:'));
  await page.locator('#settings').click();
  await page.waitForFunction(() => /Attachments: 1 ·/.test(document.querySelector('#storageUsage')?.textContent || ''));
  await page.keyboard.press('Escape');
  await wait('#storageLine', 'Saved on this device · Synced to Google Drive');
  // The hour-long Google sign-in runs out: syncs on their own never open Google sign-in (on a
  // phone that window closed the keyboard mid-word); one tap on Sync now renews it.
  await page.evaluate(() => { const g = /** @type {any} */ (globalThis); g.tokenExpired = true; g.tokenRequests = 0; });
  await page.locator('#list').getByText('Browser note').first().click();
  await page.locator('#body').click();
  await page.keyboard.type(' more');
  await saved();
  await wait('#syncBadgeText', 'Check sync');
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => /** @type {any} */ (globalThis).tokenRequests), 0);
  await page.locator('#syncBadge').click();
  await wait('#driveStatus', 'about once an hour');
  await page.locator('#driveSyncNow').click();
  await wait('#driveStatus', 'On · last synced');
  assert.equal(await page.evaluate(() => /** @type {any} */ (globalThis).tokenRequests), 1);
  await page.locator('#cloudAccountDialog [data-close]').click();
  await wait('#syncBadgeText', 'Synced');

  // Two tabs at once: a note written in one shows up in the other, and only one syncs at a time.
  const second = await context.newPage();
  second.on('pageerror', error => errors.push('second tab: ' + error.message));
  await second.goto(app);
  await second.waitForFunction(() => document.querySelector('#list')?.textContent.includes('Browser note'));
  await page.bringToFront();
  await page.locator('#new').click();
  await page.locator('#title').fill('From the first tab');
  await page.locator('#body').pressSequentially('hello');
  await saved();
  await second.waitForFunction(() => document.querySelector('#list')?.textContent.includes('From the first tab'));
  await second.close();

  // Sharing from another app (Android share menu) opens a note to review.
  await page.goto(app + '?share-title=Chat%20answer&share-text=' + encodeURIComponent('An answer worth keeping https://example.test/chat/1'));
  await page.locator('#selectionCaptureDialog').waitFor({state: 'visible'});
  assert.equal(await page.locator('#selectionCaptureForm input[name="source"]').inputValue(), 'https://example.test/chat/1');
  await page.locator('#selectionCaptureDialog .primary').click();
  await wait('#list', 'Chat answer');
  assert.ok(!page.url().includes('share-text'));

  // Deleting the Drive copy asks first and explains what stays.
  await page.locator('#syncBadge').click();
  await page.locator('#driveDeleteSynced').click();
  await page.locator('#driveDeleteDialog').waitFor({state: 'visible'});
  await wait('#driveDeleteDialog', 'notes saved on this device are not deleted');
  await page.locator('#driveDeleteDialog [data-close]').click();
  assert.equal(drive.byName('Plain Notes').length, 1, 'cancel keeps the Drive copy');
  await page.locator('#driveDeleteSynced').click();
  await page.locator('#driveDeleteConfirm').click();
  await wait('#driveStatus', 'Off');
  assert.equal([...drive.files.values()].filter(file => file.data).length, 0, 'Drive copy deleted');
  assert.equal(drive.files.size, 0, 'folders too');
  await wait('#message', 'Deleted the copy in Google Drive');
  await page.locator('#cloudAccountDialog [data-close]').click();
  await wait('#list', 'Browser note');

  // Notes saved as ordinary files in a folder on this computer.
  await page.locator('#settings').click();
  await wait('#browserWarning', 'Notes are saved in this browser');
  await page.locator('#folderChoose').click();
  await wait('#storageWhereText', 'as ordinary files');
  await page.waitForFunction(async () => {
    const root = await navigator.storage.getDirectory();
    const names = [];
    const walk = async (dir, prefix) => { for await (const [name, handle] of dir.entries()) handle.kind === 'directory' ? await walk(handle, prefix + name + '/') : names.push(prefix + name); };
    await walk(root, '');
    return ['Browser note.md', 'Trip/Packing.md', 'Attachments/pixel.png'].every(name => names.includes(name));
  });
  await wait('#storageUsage', 'in the folder');
  assert.equal(await page.locator('#browserWarning').isVisible(), false);
  assert.equal(await page.locator('#folderStop').isVisible(), true);
  assert.equal(await page.locator('#folderChoose').isVisible(), false);
  // The × closes Settings.
  // A click outside a window closes it.
  await page.mouse.click(5, 5);
  assert.equal(await page.locator('#settingsDialog').isVisible(), false, 'clicking outside closes Settings');
  await page.locator('#settings').click();
  await page.locator('#settingsClose').click();
  await page.locator('#settingsDialog').waitFor({state: 'hidden'});
  await page.locator('#list').getByText('Browser note').first().click();
  await page.locator('#list').getByText('Packing').first().click();
  await page.waitForFunction(() => document.querySelector('#body img')?.src.startsWith('blob:'));

  // Right-click on notes: a menu of actions for the selected notes.
  const row = name => page.locator('#list .note').filter({hasText: name}).first();
  await row('Browser note').click({button: 'right'});
  await page.locator('#noteMenu').waitFor({state: 'visible'});
  assert.deepEqual(await page.locator('#noteMenu button').allTextContents(), ['Move to Trash', 'Add to Favorites', 'Move to folder…', 'Add tag…', 'Export…']);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#noteMenu').isVisible(), false);
  // Two selected notes, one tag for both.
  await row('Packing').click();
  await row('Browser note').click({modifiers: ['Control']});
  await row('Packing').click({button: 'right'});
  await page.locator('#noteMenu').getByText('Add tag…').click();
  await page.locator('#askInput').fill('menu-tag');
  await page.locator('#askForm button.primary').click();
  await wait('#message', 'Updated 2 notes.');
  // Move to Trash, then back from Trash with the same menu.
  await row('Packing').click();
  await row('Packing').click({button: 'right'});
  await page.locator('#noteMenu').getByText('Move to Trash').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('#list .note')].some(note => note.textContent.includes('Packing')));
  await page.locator('#navigation button').nth(2).click();
  await row('Packing').click({button: 'right'});
  assert.deepEqual(await page.locator('#noteMenu button').allTextContents(), ['Restore', 'Delete forever']);
  await page.locator('#noteMenu').getByText('Restore').click();
  await page.locator('#navigation button').first().click();
  await wait('#list', 'Packing');
  // Opening a note does not select it; an action ends the selection.
  await row('Packing').click();
  assert.equal(await page.locator('#clearSelection').isVisible(), false);
  await row('Browser note').click({modifiers: ['Control']});
  await wait('#count', '2 selected');
  await row('Packing').click({button: 'right'});
  await page.locator('#noteMenu').getByText('Add to Favorites').click();
  await wait('#message', 'Updated 2 notes.');
  assert.equal(await page.locator('#clearSelection').isVisible(), false);
  // The note's folder is picked from a menu, with "New folder…" at the end.
  await row('Browser note').click();
  assert.ok((await page.locator('#folder option').allTextContents()).includes('Trip'));
  await page.locator('#folder').selectOption({label: 'New folder…'});
  await page.locator('#folderDialog').waitFor({state: 'visible'});
  await page.locator('#folderName').fill('Ideas');
  await page.locator('#folderForm button.primary').click();
  await page.waitForFunction(() => /** @type {HTMLSelectElement} */ (document.querySelector('#folder')).value === 'Ideas');
  await wait('#list .note.is-active', 'Ideas');
  await saved();
  await wait('#folders', 'Ideas');
  // Folders: rename (⋯ next to the folder), then delete it, keeping its note.
  const facet = name => page.locator('#folders .facet-row').filter({hasText: name}).first();
  await facet('Ideas').hover();
  await facet('Ideas').locator('.facet-more').click();
  await page.locator('#noteMenu').getByText('Rename folder…').click();
  await page.locator('#renameInput').fill('Ideas 2');
  await page.locator('#renameForm button.primary').click();
  await page.waitForFunction(() => document.querySelector('#folders')?.textContent.includes('Ideas 2'));
  assert.equal(await page.locator('#folder').inputValue(), 'Ideas 2');
  await facet('Ideas 2').hover();
  await facet('Ideas 2').locator('.facet-more').click();
  await page.locator('#noteMenu').getByText('Delete folder, keep notes').click();
  await page.waitForFunction(() => !document.querySelector('#folders')?.textContent.includes('Ideas'));
  await wait('#message', 'Deleted the folder “Ideas 2”. 1 notes are now without a folder.');
  assert.equal(await page.locator('#folder').inputValue(), '');
  // Delete a folder with its notes: they go to Trash.
  await facet('Trip').locator('.facet-more').click({force: true});
  await page.locator('#noteMenu').getByText('Delete folder and its notes').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('#list .note')].some(note => note.textContent.includes('Packing')));
  await page.locator('#navigation button').nth(2).click();
  await row('Packing').click({button: 'right'});
  await page.locator('#noteMenu').getByText('Restore').click();
  await page.locator('#navigation button').first().click();
  await wait('#list', 'Packing');
  await wait('#folders', 'Trip');
  // With sync off, the sync badge offers to turn it on and opens the sync window.
  await wait('#syncBadge', 'Sync with Google Drive');
  await page.locator('#syncBadge').click();
  await page.locator('#cloudAccountDialog').waitFor({state: 'visible'});
  await page.locator('#cloudAccountDialog [data-close]').click();

  // Offline: the app still opens with its notes.
  await context.setOffline(true);
  await page.reload();
  await wait('#list', 'Browser note');
  await context.setOffline(false);

  // A new version on the website: the open app offers a reload.
  const worker = join(site, 'app', 'sw.js');
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/plain-notes-[0-9a-f]+/, 'plain-notes-next-version'));
  const fetched = [];
  const watch = request => { if (/\/plain-notes\/app\/.+\.(mjs|css|json|png)/.test(request.url())) fetched.push(request.url()); };
  context.on('request', watch);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
  await page.locator('#updateNotice').waitFor({state: 'visible'});
  await wait('#updateNotice', 'A new version of Plain Notes is ready.');
  context.off('request', watch);
  assert.deepEqual(fetched, [], 'an update downloads only files that changed (none here)');
  await page.locator('#updateReload').click();
  await wait('#list', 'Browser note');
  assert.equal(await page.locator('#updateNotice').isVisible(), false);
  assert.equal(await page.evaluate(() => caches.keys()).then(keys => keys.join()), 'plain-notes-next-version');

  // Phone-sized screen: one pane at a time, pane toggles hidden.
  await page.setViewportSize({width: 390, height: 844});
  await page.reload();
  await wait('#listHeading', 'All notes');
  assert.equal(await page.locator('#toggleSidebar').isVisible(), false);
  assert.equal(await page.locator('#mobileMenu').isVisible(), true);
  // Back (Android) stays inside Plain Notes: note → list, menu → list, a window closes, and at
  // the list it asks for a second press before leaving.
  const pane = () => page.locator('.shell').getAttribute('data-mobile-pane');
  await page.locator('#list button', {hasText: 'Browser note'}).first().click();
  await page.waitForFunction(() => document.querySelector('.shell')?.getAttribute('data-mobile-pane') === 'editor');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('.shell')?.getAttribute('data-mobile-pane') === 'list');
  await page.locator('#mobileMenu').click();
  assert.equal(await pane(), 'menu');
  await page.locator('#settings').click();
  await page.locator('#settingsDialog').waitFor({state: 'visible'});
  await page.goBack();
  await page.locator('#settingsDialog').waitFor({state: 'hidden'});
  assert.equal(await pane(), 'menu', 'Back closed only the window');
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('.shell')?.getAttribute('data-mobile-pane') === 'list');
  await page.goBack();
  await wait('#message', 'Press Back again to leave Plain Notes.');
  assert.match(page.url(), /\/app\//, 'still in Plain Notes');

  // On a phone: browser storage, with a plain warning about when it can be erased.
  const phoneContext = await browser.newContext({viewport: {width: 390, height: 844}, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'});
  const phone = await phoneContext.newPage();
  await phone.goto(app);
  // Skip beside Continue: the name is optional.
  await phone.locator('#welcomeSkip').waitFor({state: 'visible'});
  await phone.waitForFunction(() => document.getElementById('welcomeContinue')?.textContent);
  assert.deepEqual(await phone.locator('#welcomeDialog .dialog-actions button').allTextContents(), ['Skip', 'Continue']);
  await phone.locator('#welcomeName').fill('ignored');
  await phone.locator('#welcomeSkip').click();
  await phone.locator('#welcomeBrowserWarning').waitFor({state: 'visible'});
  assert.match(await phone.locator('#welcomeBrowserWarning').textContent() || '', /clear this browser's history and site data/);
  assert.equal(await phone.locator('#welcomeFolder').isVisible(), false);
  await phoneContext.close();

  // A first visit follows the device's language; the first screen can change it.
  const korean = await browser.newContext({locale: 'ko-KR'});
  const ko = await korean.newPage();
  await ko.goto(app);
  await ko.locator('#welcomeDialog').waitFor({state: 'visible'});
  await ko.waitForFunction(() => document.querySelector('#welcomeHeading')?.textContent === '안녕하세요! 이름이 무엇인가요?');
  assert.equal(await ko.locator('#welcomeLanguage').inputValue(), 'system');
  assert.equal(await ko.locator('#welcomeLanguageHint').textContent(), '메뉴는 기기 언어로 표시됩니다. 다른 언어로 쓰려면 여기서 고르세요.');
  assert.equal(await ko.locator('html').getAttribute('lang'), 'ko');
  await ko.locator('#welcomeLanguage').selectOption('en');
  await ko.waitForFunction(() => document.querySelector('#welcomeHeading')?.textContent === 'Hi, notetaker! What’s your name?');
  await korean.close();

  // Someone upgrading from an earlier version: their notes are found and their files indexed.
  const upgraded = await browser.newContext();
  const old = await upgraded.newPage();
  await old.goto(origin + '/plain-notes/');
  await old.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const opening = indexedDB.open('plain-notes', 1);
      opening.onupgradeneeded = () => { opening.result.createObjectStore('files'); opening.result.createObjectStore('meta'); };
      opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error);
    });
    const text = '<!-- plain-notes {"title":"From last week","tags":[],"folder":"","favorite":false,"created":"2026-12-01T00:00:00.000Z","updated":"2026-12-01T00:00:00.000Z","source":"","deleted":false,"deletedAt":null,"attachments":[]} -->\nStill here';
    const tx = db.transaction(['files', 'meta'], 'readwrite');
    tx.objectStore('files').put({bytes: new TextEncoder().encode(text), hash: 'x'}, 'notes/2f7c1a9e-1b2c-4d5e-8f90-1234567890ab.md');
    tx.objectStore('files').put({bytes: new Uint8Array(2048), hash: 'a'.repeat(64)}, 'files/' + 'a'.repeat(64));
    tx.objectStore('meta').put({name: 'Sam'}, 'preferences');
    await new Promise(resolve => { tx.oncomplete = resolve; });
    db.close();
  });
  await old.goto(app);
  await old.waitForFunction(() => document.querySelector('#list')?.textContent.includes('From last week'));
  if (await old.locator('#welcomeDialog').isVisible()) {
    await old.locator('#welcomeContinue').click();
    await old.locator('#skipWelcome').click();
  }
  await old.locator('#settings').click();
  await old.waitForFunction(() => /Notes: 1 · Attachments: 1 · 2(\.\d)? kB used/.test(document.querySelector('#storageUsage')?.textContent || ''));
  await upgraded.close();

  assert.deepEqual(errors, []);
  await context.unrouteAll({behavior: 'ignoreErrors'});
  console.log('Web app smoke test passed: first run, editor, search, folders, panes, Trash, import, export, settings, Drive sync and deletion, sharing, offline, update notice, phone layout.');
} catch (error) {
  if (process.env.PLAIN_TEST_SHOTS) for (const [i, p] of browser.contexts().flatMap(c => c.pages()).entries()) await p.screenshot({path: process.env.PLAIN_TEST_SHOTS + '/failure-' + i + '.png'}).catch(() => {});
  throw error;
} finally {
  await browser.close();
  server.close();
  await drive.close();
  rmSync(root, {recursive: true, force: true});
}
