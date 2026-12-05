import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault, digest, problem, safeName, hashPattern, selectionIds } from './vault.mjs';
import { VERSION } from './version.mjs';
import { richPlainText, richPrefix } from '../app/rich-format.mjs';
import { settings } from './settings.mjs';
import { capture } from './ai.mjs';
import { importFiles } from './exchange.mjs';
import { streamNotes } from './portable-export.mjs';
import { MAX_IMPORT, archivePath } from './zip.mjs';
import { exportableNotes } from './exchange.mjs';
import { remoteAccess, isForwarded } from './remote.mjs';
import { syncService } from './sync.mjs';

const clientDir = fileURLToPath(new URL('../app/', import.meta.url));
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/boot.js', ['boot.js', 'text/javascript; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/markdown.mjs', ['markdown.mjs', 'text/javascript; charset=utf-8']],
  ['/rich-format.mjs', ['rich-format.mjs', 'text/javascript; charset=utf-8']],
  ['/table-format.mjs', ['table-format.mjs', 'text/javascript; charset=utf-8']],
  ['/strings.mjs', ['strings.mjs', 'text/javascript; charset=utf-8']],
  ['/translations.mjs', ['translations.mjs', 'text/javascript; charset=utf-8']],
  ['/pair', ['pair.html', 'text/html; charset=utf-8']],
  ['/pair.mjs', ['pair.mjs', 'text/javascript; charset=utf-8']],
  ['/icons/icon-192.png', ['icons/icon-192.png', 'image/png']],
  ['/icons/icon-512.png', ['icons/icon-512.png', 'image/png']],
]);
const json = (res, value, status = 200) => {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
};
async function buffer(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw problem(413, 'File or text exceeds size limit');
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({destroyOnReturn: false})) {
    length += chunk.length;
    if (length > limit) throw problem(413, 'File or text exceeds size limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}
async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw problem(415, 'Expected JSON');
  const bytes = await buffer(req, 14 * 1024 * 1024);
  let value;
  try { value = JSON.parse(bytes.toString('utf8')); } catch { throw problem(400, 'Invalid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw problem(400, 'Expected JSON object');
  if (typeof value.body === 'string' && value.body.length > 2_000_000) throw problem(413, 'Note exceeds text limit');
  return value;
}
const activeSummary = ({id, title, body, folder, tags, favorite, updated, deleted, fileConflict, revision}) => ({
  id, title, folder, tags, favorite, updated, deleted, fileConflict, revision,
  summary: body.split(/\r?\n/, 20).map(line => line.startsWith(richPrefix) ? richPlainText(line.slice(richPrefix.length)) : line)
    .join('\n').replace(/!?\[([^\]\n]+)\]\([^\n)]*\)/g, '$1').slice(0, 180),
});
function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}
function readBatch(bytes) {
  if (bytes.length < 4) throw problem(400, 'Missing import manifest');
  const length = bytes.readUInt32LE(0);
  if (length > 4_000_000 || length + 4 > bytes.length) throw problem(400, 'Invalid import manifest');
  let manifest;
  try { manifest = JSON.parse(bytes.toString('utf8', 4, 4 + length)); }
  catch { throw problem(400, 'Invalid import manifest'); }
  if (!Array.isArray(manifest) || manifest.length > 10000) throw problem(400, 'Invalid import manifest');
  const entries = new Map();
  let index = 4 + length;
  for (const item of manifest) {
    if (!item || typeof item.path !== 'string' || !Number.isSafeInteger(item.size) || item.size < 0 || index + item.size > bytes.length) throw problem(400, 'Invalid import entry');
    let name = archivePath(item.path);
    if (!name) throw problem(400, 'Invalid import filename');
    if (entries.has(name)) {
      const dot = name.lastIndexOf('.');
      const head = dot > name.lastIndexOf('/') ? name.slice(0, dot) : name;
      const tail = name.slice(head.length);
      let copy = 2;
      while (entries.has(head + ' (' + copy + ')' + tail)) copy++;
      name = head + ' (' + copy + ')' + tail;
    }
    entries.set(name, bytes.subarray(index, index + item.size));
    index += item.size;
  }
  if (index !== bytes.length) throw problem(400, 'Unexpected import data');
  return entries;
}
// Stream an export chunk by chunk. Errors before the first byte become a normal
// JSON error; later errors abort the connection so no truncated file looks complete.
async function sendDownload(res, {chunks, type, name}) {
  const iterator = chunks[Symbol.iterator]();
  let step = iterator.next();
  res.writeHead(200, {'Content-Type': type, 'Content-Disposition': 'attachment; filename="' + name + '"'});
  try {
    for (; !step.done; step = iterator.next()) {
      if (res.destroyed) return;
      if (!res.write(step.value)) await new Promise(resolve => { res.once('drain', resolve); res.once('close', resolve); });
    }
    res.end();
  } catch (error) {
    if (!error.status) console.error('Export failed:', error);
    res.destroy(error);
  }
}
const exportFormats = ['zip', 'md', 'txt', 'html'];
const escapeAttribute = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
const filename = req => {
  try { return safeName(decodeURIComponent(String(req.headers['x-filename'] || 'attachment'))); }
  catch { throw problem(400, 'Invalid filename'); }
};
/**
 * @param {ReturnType<typeof settings>} config
 * @param {number} port
 * @param {{idleShutdown?: number, remotePort?: number, sync?: Parameters<typeof syncService>[2]}} [options] idleShutdown: stop
 * after this many ms without a request from an open window. remotePort: loopback port a reverse proxy forwards
 * other devices to. sync: Google Drive sync options (tests use a stand-in Drive).
 */
export function startServer(config = settings(), port = 0, {idleShutdown = 0, remotePort = port ? port + 2 : 0, sync: syncOptions} = {}) {
  const access = remoteAccess(config.data);
  let lastActivity = Date.now();
  // Open app windows (by window id) and when each last checked in. When the last one closes,
  // an app started for a window stops a few seconds later, unless a window reloads or reopens.
  const windows = new Map();
  let closing;
  const WINDOW_ALIVE = 150_000;
  const scheduleClose = () => {
    clearTimeout(closing);
    if (!idleShutdown || access.enabled) return;
    const now = Date.now();
    for (const [id, seen] of windows) if (now - seen > WINDOW_ALIVE) windows.delete(id);
    if (!windows.size) {
      // Let a running Drive sync finish first (a first sync of a large vault takes a while).
      const started = Date.now();
      const stop = () => { closing = sync.status().syncing && Date.now() - started < 15 * 60_000 ? setTimeout(stop, 5000) : (server.close(), undefined); };
      closing = setTimeout(stop, 5000);
    }
  };
  let vault = new Vault(config.current());
  const cleanTrash = () => {
    try { vault.purgeExpiredTrash(); }
    catch (error) { console.error('Trash scan failed:', error); }
  };
  let vaultEpoch = randomBytes(12).toString('hex');
  const token = randomBytes(32).toString('hex');
  /** One-time download links let the browser save large exports straight to disk. */
  const tickets = new Map();
  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {boolean} remote request arrived on the reverse-proxy port
   */
  const handle = async (req, res, remote) => {
    res.setHeader('X-Plain-Notes-Version', VERSION);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src blob: 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const address = server.address();
    if (!address || typeof address === 'string') { res.writeHead(503, {Connection: 'close'}).end(); return; }
    const host = '127.0.0.1:' + address.port;
    const origin = 'http://' + host;
    try {
      const pageNavigation = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' &&
        (['/', '/pair'].includes(req.url) || (!remote && req.url?.startsWith('/oauth/callback?')));
      /** @type {{id: string} | null} */
      let device = null;
      let pageOrigin = origin;
      if (!remote) {
        // A reverse proxy must forward to the remote access port, never to the local one.
        if (isForwarded(req)) throw problem(403, 'Point your reverse proxy at the remote access port');
        if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin) || (req.headers['sec-fetch-site'] === 'cross-site' && !pageNavigation)) throw problem(403, 'Foreign origin');
      } else {
        if (!access.enabled) throw problem(403, 'Access from other devices is turned off');
        pageOrigin = access.origin;
        res.setHeader('Strict-Transport-Security', 'max-age=31536000');
        if ((req.headers.origin && req.headers.origin !== pageOrigin) || (req.headers['sec-fetch-site'] === 'cross-site' && !pageNavigation)) throw problem(403, 'Foreign origin');
        device = access.authenticate(req);
      }
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw problem(400, 'Invalid route');
      const url = new URL(req.url, pageOrigin);
      const {pathname} = url;
      const method = req.method;
      if (pathname === '/favicon.ico' && method === 'GET') { res.writeHead(204).end(); return; }
      // Google sends the browser back here after sign-in; the one-time state check guards it.
      if (!remote && pathname === '/oauth/callback' && method === 'GET') {
        const korean = /^ko\b/i.test(String(req.headers['accept-language'] || ''));
        let message = korean ? 'Google Drive에 연결되었습니다. 첫 동기화가 자동으로 시작됩니다. 이 창을 닫고 Plain Notes로 돌아가세요.'
          : 'Google Drive is connected and the first sync has started on its own. You can close this window and return to Plain Notes.';
        let ok = true;
        try { await sync.complete(url); } catch (error) { ok = false; message = error.message; }
        res.writeHead(ok ? 200 : 400, {'Content-Type': 'text/html; charset=utf-8'});
        res.end('<!doctype html><meta charset="utf-8"><title>Plain Notes</title><body style="font:16px system-ui;margin:3rem;max-width:36rem">' +
          '<h1>Plain Notes</h1><p>' + escapeAttribute(message) + '</p></body>');
        return;
      }
      if (remote && pathname === '/api/pair' && method === 'POST') {
        const {code, name} = await body(req);
        const paired = access.pair(code, name);
        res.setHeader('Set-Cookie', access.cookieHeader(paired.cookie));
        return json(res, {device: paired.device}, 201);
      }
      if (staticFiles.has(pathname) && method === 'GET') {
        let [name, mime] = staticFiles.get(pathname);
        // Unpaired devices get the pairing page instead of the app and its session token.
        if (remote && !device && name === 'index.html') name = 'pair.html';
        const file = join(clientDir, name);
        const session = remote ? device && access.sessionToken(device) : token;
        const content = name === 'index.html' ? readFileSync(file, 'utf8').replace('__SESSION_TOKEN__', session)
          .replace('__APP_MODE__', remote ? 'remote' : 'local')
          .replace('__PREFERENCES__', () => escapeAttribute(JSON.stringify(config.preferences?.() ?? {}))) : readFileSync(file);
        res.writeHead(200, {'Content-Type': mime});
        res.end(content);
        return;
      }
      if (remote && !device) throw problem(401, 'Pair this device again');
      // A closing window reports itself with sendBeacon, which cannot set headers, so the
      // session token comes in the (text/plain) body instead.
      if (!remote && pathname === '/api/closing' && method === 'POST') {
        let report;
        try { report = JSON.parse((await buffer(req, 1024)).toString('utf8')); } catch { throw problem(400, 'Invalid report'); }
        const sent = Buffer.from(String(report?.token || '')), expected = Buffer.from(token);
        if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) throw problem(403, 'Invalid local session');
        windows.delete(String(report.window || ''));
        scheduleClose();
        res.writeHead(204).end();
        return;
      }
      const ticket = method === 'GET' && pathname.match(/^\/api\/download\/([a-f0-9]{64})$/)?.[1];
      if (ticket) {
        const request = tickets.get(ticket);
        tickets.delete(ticket);
        if (!request || request.expires < Date.now()) throw problem(410, 'This download link expired. Export again.');
        if (request.vault !== vault) throw problem(412, 'The vault changed in another window');
        return await sendDownload(res, streamNotes(request.vault, request.ids, request.format));
      }
      if (req.headers['x-plain-notes'] !== (remote ? access.sessionToken(device) : token)) throw problem(403, 'Invalid local session');
      lastActivity = Date.now();
      clearTimeout(closing);
      // Edits trigger a Drive sync shortly after they settle.
      const housekeeping = pathname.startsWith('/api/sync') || pathname === '/api/heartbeat' || pathname === '/api/preferences';
      if (method !== 'GET' && !housekeeping) res.once('finish', () => { if (res.statusCode < 400) sync.touch(); });
      // Server administration stays on the computer that runs Plain Notes.
      if (remote && (pathname === '/api/quit' || pathname.startsWith('/api/remote') || pathname.startsWith('/api/sync') || (pathname === '/api/settings' && method !== 'GET'))) {
        throw problem(403, 'Only available on the computer running Plain Notes');
      }
      if (pathname === '/api/sync' && method === 'GET') return json(res, sync.status());
      if (pathname === '/api/sync/connect' && method === 'POST') return json(res, {url: sync.begin(origin + '/oauth/callback')});
      if (pathname === '/api/sync/run' && method === 'POST') return json(res, await sync.run());
      if (pathname === '/api/sync/disconnect' && method === 'POST') {
        const {deleteCloud} = await body(req);
        return json(res, {...await sync.disconnect({deleteCloud: deleteCloud === true}), ...sync.status()});
      }
      if (pathname === '/api/remote' && method === 'GET') return json(res, remoteSummary());
      if (pathname === '/api/remote' && method === 'POST') {
        access.configure(await body(req));
        await syncRemoteListener();
        return json(res, remoteSummary());
      }
      if (pathname === '/api/remote/pairing' && method === 'POST') return json(res, access.createPairingCode(), 201);
      const revoke = pathname.match(/^\/api\/remote\/devices\/([0-9a-f-]{36})$/)?.[1];
      if (revoke && method === 'DELETE') return json(res, {...access.revoke(revoke), port: remoteServer.listening ? /** @type {import('node:net').AddressInfo} */ (remoteServer.address()).port : null});
      const epoch = req.headers['x-plain-vault'];
      res.setHeader('X-Plain-Vault', vaultEpoch);
      res.setHeader('X-Plain-Vault-Id', digest(process.platform === 'win32' ? vault.root.toLowerCase() : vault.root));
      if (epoch && epoch !== vaultEpoch) throw problem(412, 'The vault changed in another window. Reopen Plain Notes after copying any pending edits.');
      if (pathname === '/api/quit' && method === 'POST') {
        res.setHeader('Connection', 'close');
        res.once('finish', () => server.close());
        return json(res, {stopped: true});
      }
      if (pathname === '/api/notes' && method === 'GET') {
        const q = url.searchParams.get('q') || '';
        const notes = vault.list(q, url.searchParams.get('trash') === '1').map(activeSummary);
        const trashCount = [...vault.notes.values()].filter(note => note.deleted).length;
        return json(res, {notes, trashCount, conflicts: vault.issues, folders: vault.listFolders()});
      }
      if (pathname === '/api/trash' && method === 'GET') return json(res, vault.trashSnapshot(vault.list('', true)));
      if (pathname === '/api/trash' && method === 'DELETE') {
        const target = vault;
        const {revision} = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, target.emptyTrash(revision));
      }
      if (pathname === '/api/folders' && method === 'POST') {
        const target = vault;
        const input = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, {name: target.createFolder(input.name)}, 201);
      }
      if (pathname === '/api/notes' && method === 'POST') {
        const target = vault;
        const input = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, target.create(input), 201);
      }
      if (pathname === '/api/notes/batch' && method === 'POST') {
        const target = vault;
        const input = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, target.applyToNotes(input));
      }
      const history = pathname.match(/^\/api\/notes\/([a-f0-9-]{36})\/history(?:\/([a-f0-9]{64}))?$/);
      if (history) {
        const [, id, revision] = history;
        if (method === 'GET' && !revision) return json(res, {revisions:vault.revisions(id)});
        if (revision) {
          vault.get(id);
          const prior = vault.getRevision(id, revision);
          if (method === 'GET') return json(res, {title:prior.title, body:prior.body, updated:prior.updated});
          if (method === 'POST') {
            for (const file of prior.attachments) vault.readFile(file.hash);
            return json(res, vault.create(prior), 201);
          }
        }
      }
      const noteId = pathname.match(/^\/api\/notes\/([a-f0-9-]{36}|copy-[a-f0-9]{32})$/)?.[1];
      if (noteId && method === 'GET') return json(res, vault.get(noteId));
      if (noteId && method === 'DELETE') {
        const target = vault;
        const {revision} = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        target.deleteForever(noteId, revision);
        return json(res, {deleted: true});
      }
      if (noteId && method === 'PATCH') {
        const target = vault;
        const input = await body(req);
        const {revision, patch} = input;
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw problem(400, 'Expected patch');
        if (typeof patch.body === 'string' && patch.body.length > 2_000_000) throw problem(413, 'Note exceeds text limit');
        return json(res, target.update(noteId, patch, revision));
      }
      if (pathname === '/api/files' && method === 'POST') {
        const target = vault;
        const bytes = await buffer(req, 40 * 1024 * 1024);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, target.addFile(filename(req), bytes), 201);
      }
      if (pathname.startsWith('/api/files/') && method === 'GET') {
        const hash = pathname.slice(11);
        if (!hashPattern.test(hash)) throw problem(404, 'Unknown attachment');
        const bytes = vault.readFile(hash);
        const type = imageType(bytes);
        res.writeHead(200, {'Content-Type': type || 'application/octet-stream', 'Content-Disposition': type ? 'inline' : 'attachment', 'Content-Length': bytes.length});
        res.end(bytes);
        return;
      }
      if (pathname === '/api/import-batch' && method === 'POST') {
        const target = vault;
        const bytes = await buffer(req, MAX_IMPORT);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, importFiles(target, readBatch(bytes), url.searchParams.get('notebooks') === '1'), 201);
      }
      if (pathname === '/api/export' && (method === 'GET' || method === 'POST')) {
        const target = vault;
        const input = method === 'POST' ? await body(req) : {};
        const ids = input.ids === undefined ? undefined : selectionIds(input.ids, true);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return await sendDownload(res, streamNotes(target, ids, input.format));
      }
      if (pathname === '/api/export-ticket' && method === 'POST') {
        const target = vault;
        const input = await body(req);
        const ids = input.ids === undefined ? undefined : selectionIds(input.ids, true);
        const format = input.format ?? 'zip';
        if (!exportFormats.includes(format)) throw problem(400, 'Unsupported export format');
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        if (!exportableNotes(target, ids).length && format !== 'zip') throw problem(400, 'There are no notes to export in this format');
        const now = Date.now();
        for (const [key, value] of tickets) if (value.expires < now) tickets.delete(key);
        const id = randomBytes(32).toString('hex');
        tickets.set(id, {ids, format, vault: target, expires: now + 60_000});
        return json(res, {url: '/api/download/' + id}, 201);
      }
      if (pathname === '/api/capture' && method === 'POST') {
        const target = vault;
        const input = await body(req);
        if (target !== vault) throw problem(412, 'The vault changed in another window');
        return json(res, capture(target, input), 201);
      }
      if (pathname === '/api/preferences' && method === 'POST') return json(res, config.setPreferences(await body(req)));
      if (pathname === '/api/heartbeat' && method === 'POST') {
        const {window: id} = await body(req).catch(() => ({}));
        if (typeof id === 'string' && /^[a-z0-9-]{8,64}$/.test(id) && !remote) windows.set(id, Date.now());
        return json(res, {ok: true});
      }
      // Paired devices never learn where the vault lives on the computer.
      const vaultSettings = () => remote ? {path: '', fixed: true, provider: ''} : {path: vault.root, fixed: config.fixed, provider: config.provider()};
      if (pathname === '/api/settings' && method === 'GET') return json(res, vaultSettings());
      if (pathname === '/api/settings' && method === 'POST') {
        const {path, provider, mode} = await body(req);
        if (epoch && epoch !== vaultEpoch) throw problem(412, 'The vault changed in another window');
        /** @type {Vault | undefined} */
        let next;
        try {
          const local = mode === 'local';
          config.set(local ? join(config.data, 'vault') : path, target => { next = new Vault(target); },
            {provider: local ? '' : provider, mode: local ? undefined : mode});
        }
        catch (error) { next?.db.close(); throw error; }
        if (!next) throw new Error('Unable to prepare the selected vault');
        // An in-flight write retains the vault it started with.
        vault.db.close();
        vault = next;
        cleanTrash();
        vaultEpoch = randomBytes(12).toString('hex');
        res.setHeader('X-Plain-Vault', vaultEpoch);
        res.setHeader('X-Plain-Vault-Id', digest(process.platform === 'win32' ? vault.root.toLowerCase() : vault.root));
        return json(res, vaultSettings());
      }
      throw problem(404, 'Route not found');
    } catch (error) {
      if (!error.status) console.error(error);
      if (!res.headersSent && !res.destroyed) json(res, {error: error.status ? error.message : 'Local storage operation failed'}, error.status || 500);
      else res.destroy();
    }
  };
  const sync = syncService(config, () => vault, syncOptions);
  const server = createServer((req, res) => void handle(req, res, false));
  const remoteServer = createServer((req, res) => void handle(req, res, true));
  for (const listener of [server, remoteServer]) {
    // Large imports over a slow link need time; headersTimeout still stops idle connections.
    listener.requestTimeout = 10 * 60_000;
    listener.headersTimeout = 20_000;
  }
  let remoteError = '';
  const remoteSummary = () => ({...access.summary(), port: remoteServer.listening ? /** @type {import('node:net').AddressInfo} */ (remoteServer.address()).port : null, error: remoteError});
  // Open or close the loopback port the reverse proxy forwards to.
  async function syncRemoteListener() {
    remoteError = '';
    if (access.enabled && !remoteServer.listening) {
      await new Promise(resolve => {
        const failed = error => { remoteError = error.code === 'EADDRINUSE' ? 'Port ' + remotePort + ' is in use by another program.' : error.message; resolve(undefined); };
        remoteServer.once('error', failed);
        remoteServer.listen(remotePort, '127.0.0.1', () => { remoteServer.removeListener('error', failed); resolve(undefined); });
      });
    } else if (!access.enabled && remoteServer.listening) {
      await new Promise(resolve => remoteServer.close(() => resolve(undefined)));
      remoteServer.closeAllConnections();
    }
  }
  return new Promise((fulfill, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      cleanTrash();
      const trashTimer = setInterval(cleanTrash, 60_000).unref();
      let lastTick = Date.now();
      const idleTimer = idleShutdown ? setInterval(() => {
        const now = Date.now();
        // A long gap between ticks means the computer slept; give the window time to check in.
        if (now - lastTick > 3 * 30_000 || access.enabled) lastActivity = now;
        lastTick = now;
        if (now - lastActivity > idleShutdown) server.close();
      }, 30_000) : undefined;
      idleTimer?.unref();
      void syncRemoteListener();
      void sync.run();
      server.once('close', () => {
        sync.stop();
        if (remoteServer.listening) remoteServer.close();
        clearInterval(trashTimer);
        clearInterval(idleTimer);
        clearTimeout(closing);
        vault.db.close();
      });
      const address = server.address();
      if (!address || typeof address === 'string') { server.close(); reject(new Error('Missing loopback address')); return; }
      fulfill({server, token, origin: 'http://127.0.0.1:' + address.port, remote: {access, server: remoteServer, ready: syncRemoteListener}, sync});
    });
  });
}

