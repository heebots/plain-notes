// The Plain Notes "server" for the Android app. Notes live on the phone in IndexedDB,
// in the same file format as the desktop vault, and the web interface talks to this
// module through the same /api routes it uses on the computer. Google Drive sync keeps
// the phone and the user's other devices equal; the computer does not need to be on.

import { uuid, hashPattern, problem, safeName, normalize, encode, decode, folderName, sha256Hex } from './note-format.mjs';
import { richPlainText, richPrefix } from './rich-format.mjs';
import { driveClient } from './drive-client.mjs';
import { syncOnce } from './sync-core.mjs';
import { readBatch, importIntoVault, exportFromVault } from './web-exchange.mjs';

const TRASH_LIFETIME = 30 * 24 * 60 * 60 * 1000;
const SYNC_INTERVAL = 60_000;
const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();
const now = () => new Date().toISOString();

function request(operation) {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}
async function openDatabase() {
  const opening = indexedDB.open('plain-notes', 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('files');
    opening.result.createObjectStore('meta');
  };
  return request(opening);
}

/** Vault files keyed by path (notes/<id>.md, files/<sha256>, folders/<sha256>.json). */
export async function deviceStorage(database) {
  const db = database || await openDatabase();
  const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
  return {
    async all() {
      const paths = await request(store('files').getAllKeys());
      const values = await request(store('files').getAll());
      return paths.map((path, index) => [String(path), values[index]]);
    },
    async get(path) { return (await request(store('files').get(path))) || null; },
    async put(path, bytes) { await request(store('files', 'readwrite').put({bytes, hash: path.startsWith('files/') ? path.slice(6) : sha256Hex(bytes)}, path)); },
    async delete(path) { await request(store('files', 'readwrite').delete(path)); },
    async meta(key, value) {
      if (value === undefined) return (await request(store('meta').get(key))) ?? null;
      if (value === null) await request(store('meta', 'readwrite').delete(key));
      else await request(store('meta', 'readwrite').put(value, key));
      return value;
    },
    async clear() {
      await request(store('files', 'readwrite').clear());
      await request(store('meta', 'readwrite').clear());
    },
  };
}

const summarize = ({id, title, body, folder, tags, favorite, updated, deleted, fileConflict, revision}) => ({
  id, title, folder, tags, favorite, updated, deleted, fileConflict, revision,
  summary: body.split(/\r?\n/, 20).map(line => line.startsWith(richPrefix) ? richPlainText(line.slice(richPrefix.length)) : line)
    .join('\n').replace(/!?\[([^\]\n]+)\]\([^\n)]*\)/g, '$1').slice(0, 180),
});
function imageType(bytes) {
  const head = Array.from(bytes.subarray(0, 12));
  if (head.slice(0, 8).join() === '137,80,78,71,13,10,26,10') return 'image/png';
  if (head.slice(0, 3).join() === '255,216,255') return 'image/jpeg';
  const ascii = String.fromCharCode(...head);
  if (ascii.startsWith('GIF8')) return 'image/gif';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'image/webp';
  return '';
}

/** The vault on this device, mirroring the desktop Vault's rules. */
export async function deviceVault(storage) {
  /** @type {Map<string, any>} */
  const notes = new Map();
  /** @type {Set<string>} */
  const folders = new Set();
  const idFor = path => {
    const name = path.slice(6, -3);
    return uuid.test(name) ? name : 'copy-' + sha256Hex(name).slice(0, 32);
  };
  function load(path, bytes) {
    if (path.startsWith('notes/') && path.endsWith('.md')) {
      const id = idFor(path);
      try {
        /** @type {any} */
        let note = decode(textDecoder.decode(bytes), id, path.slice(6, -3));
        if (!uuid.test(path.slice(6, -3))) note = {...note, deleted: false, fileConflict: path.slice(6)};
        notes.set(id, note);
      } catch { notes.delete(id); }
    } else if (path.startsWith('folders/')) {
      try {
        const name = folderName(JSON.parse(textDecoder.decode(bytes)).name);
        if (sha256Hex(name) === path.slice(8, -5)) folders.add(name);
      } catch { /* Ignore a damaged folder record. */ }
    }
  }
  function unload(path) {
    if (path.startsWith('notes/')) notes.delete(idFor(path));
    if (path.startsWith('folders/')) {
      for (const name of folders) if ('folders/' + sha256Hex(name) + '.json' === path) folders.delete(name);
    }
  }
  for (const [path, record] of await storage.all()) load(path, record.bytes);

  const pathOf = note => 'notes/' + (note.fileConflict || note.id + '.md');
  async function commit(note) {
    const raw = encode(note);
    const bytes = textEncoder.encode(raw);
    await storage.put('notes/' + note.id + '.md', bytes);
    const saved = {...note, revision: sha256Hex(raw)};
    notes.set(note.id, saved);
    return saved;
  }
  function get(id) {
    const note = notes.get(id);
    if (!note) throw problem(404, 'Note not found');
    return note;
  }
  async function writeUpdate(previous, patch) {
    const deleted = patch.deleted ?? previous.deleted;
    const updated = now();
    return commit(normalize({...previous, ...patch, parentRevision: previous.revision, deleted,
      deletedAt: deleted ? previous.deletedAt || updated : null, created: previous.created, updated}, previous.id));
  }
  async function collect(hashes) {
    const pending = new Set(hashes.filter(hash => hashPattern.test(hash)));
    for (const note of notes.values()) {
      for (const file of note.attachments) pending.delete(file.hash);
      for (const hash of pending) if (note.body.includes(hash)) pending.delete(hash);
    }
    for (const hash of pending) await storage.delete('files/' + hash);
  }
  async function removeForever(note) {
    await storage.delete(pathOf(note));
    notes.delete(note.id);
    await collect(note.attachments.map(file => file.hash));
  }
  function list(query = '', deleted = false) {
    const needle = query.trim().toLowerCase();
    return [...notes.values()].filter(note => note.deleted === deleted && (!needle ||
      [note.title, note.body, note.folder, ...note.tags].some(value => value.toLowerCase().includes(needle))))
      .sort((a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id));
  }
  const trashSnapshot = items => ({count: items.length, revision: sha256Hex(JSON.stringify(items.map(({id, revision}) => [id, revision])))});

  return {
    notes, list, get, trashSnapshot, load, unload,
    folders: () => [...folders].sort((a, b) => a.localeCompare(b)),
    async create(input = {}) {
      return commit(normalize({...input, parentRevision: undefined, deleted: false}, crypto.randomUUID()));
    },
    async update(id, patch, revision) {
      const previous = get(id);
      if (previous.fileConflict) throw problem(409, 'Copy this file to a new note before editing');
      if (typeof revision !== 'string' || previous.revision !== revision) throw problem(409, 'The file changed on disk');
      return writeUpdate(previous, patch);
    },
    async deleteForever(id, revision) {
      const note = get(id);
      if ((!note.deleted && !note.fileConflict) || note.revision !== revision) throw problem(409, 'Only an unchanged note in Trash can be permanently deleted');
      await removeForever(note);
    },
    async emptyTrash(revision) {
      const items = list('', true);
      if (trashSnapshot(items).revision !== revision) throw problem(409, 'Trash changed. Review the current count and try again.');
      for (const note of items) await removeForever(note);
      return {deleted: items.map(note => note.id), remaining: 0};
    },
    async purgeExpiredTrash() {
      for (const note of list('', true)) if (Date.parse(note.deletedAt) <= Date.now() - TRASH_LIFETIME) await removeForever(note);
    },
    async createFolder(value) {
      const name = folderName(value);
      await storage.put('folders/' + sha256Hex(name) + '.json', textEncoder.encode(JSON.stringify({name})));
      folders.add(name);
      return name;
    },
    async applyToNotes({ids, action, value}) {
      if (!Array.isArray(ids) || !ids.length) throw problem(400, 'Select between 1 and 10,000 valid notes');
      if (!['favorites', 'trash', 'folder', 'tag'].includes(action)) throw problem(400, 'Unknown note action');
      let changed = 0, skipped = 0;
      for (const id of new Set(ids)) {
        const note = notes.get(id);
        if (!note || note.deleted || note.fileConflict) { skipped++; continue; }
        const patch = action === 'trash' ? {deleted: true} : action === 'favorites' ? (note.favorite ? null : {favorite: true})
          : action === 'folder' ? (note.folder === folderName(value) ? null : {folder: folderName(value)})
          : (note.tags.includes(value) ? null : {tags: [...note.tags, String(value).trim().slice(0, 80)]});
        if (!patch) continue;
        await writeUpdate(note, patch);
        changed++;
      }
      return {changed, skipped};
    },
    async addFile(name, bytes) {
      const hash = sha256Hex(bytes);
      if (!(await storage.get('files/' + hash))) await storage.put('files/' + hash, bytes);
      return {name: safeName(name), hash};
    },
    async readFile(hash) {
      const record = hashPattern.test(hash) ? await storage.get('files/' + hash) : null;
      if (!record) throw problem(404, 'Attachment unavailable');
      return record.bytes;
    },
  };
}

/**
 * Token access for Google Drive through the Android app (Google Identity Services).
 * The app answers through window.__plainNotesAuthResult.
 */
function androidTokens(bridge) {
  let next = 1;
  const waiting = new Map();
  /** @type {any} */ (window).__plainNotesAuthResult = (id, token, error) => {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    if (token) entry.resolve(token);
    else entry.reject(Object.assign(new Error(error || 'Google sign-in was cancelled.'), {status: 401}));
  };
  return {
    request(interactive) {
      return new Promise((resolve, reject) => {
        const id = next++;
        waiting.set(id, {resolve, reject});
        bridge.authorize(id, interactive);
      });
    },
    signOut() { bridge.signOut?.(); },
  };
}

/**
 * Start the on-device backend and route the web app's /api requests to it.
 * @param {{storage?: any, tokens?: {request(interactive: boolean): Promise<string>, signOut(): void} | null, driveBase?: string, device?: string}} [options]
 */
export async function startDeviceBackend({storage, tokens, driveBase, device = 'android'} = {}) {
  storage = storage || await deviceStorage();
  const vault = await deviceVault(storage);
  const bridge = /** @type {any} */ (window).PlainNotesAndroid;
  tokens = tokens || (bridge?.authorize ? androidTokens(bridge) : null);
  let accessToken = '';
  let running = null;
  let again = false;
  let settle = 0;
  let status = {lastSync: '', lastError: '', summary: null};
  let progress = null;
  let preferenceWrites = Promise.resolve({});
  const connected = async () => Boolean(await storage.meta('driveConnected'));

  const syncStore = {
    async list() {
      const result = new Map();
      for (const [path, record] of await storage.all()) result.set(path, record.hash);
      return result;
    },
    async read(path) { return (await storage.get(path))?.bytes || null; },
    async write(path, bytes) { await storage.put(path, bytes); vault.load(path, bytes); },
    async remove(path) { await storage.delete(path); vault.unload(path); },
    loadState: () => storage.meta('syncState'),
    saveState: state => storage.meta('syncState', state),
  };
  const drive = () => driveClient({
    ...(driveBase ? {base: driveBase} : {}),
    token: async force => {
      if (!accessToken || force) accessToken = await tokens.request(false);
      return accessToken;
    },
  });
  async function sync() {
    if (!tokens || !(await connected())) return status;
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        status = {lastSync: now(), lastError: '', summary: await syncOnce(syncStore, drive(), {device, progress: (done, total) => { progress = {done, total}; }})};
        /** @type {any} */ (window).dispatchEvent(new CustomEvent('plain-notes-synced', {detail: status.summary}));
      } catch (error) {
        status = {...status, lastError: error.message};
      } finally {
        running = null;
        if (again) { again = false; void sync(); }
      }
      return status;
    })();
    return running;
  }
  const touch = () => { clearTimeout(settle); settle = window.setTimeout(() => void sync(), 4000); };
  setInterval(() => { if (document.visibilityState === 'visible') void sync(); }, SYNC_INTERVAL);
  // Notes kept in Trash past the retention period are removed while the app stays open too,
  // not only at start-up; the removal then reaches the other devices through Drive.
  setInterval(() => void vault.purgeExpiredTrash().then(touch).catch(() => null), 60 * 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync(); });
  await vault.purgeExpiredTrash();

  const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers: {
    'Content-Type': 'application/json', 'X-Plain-Vault': 'device', 'X-Plain-Vault-Id': 'device'}});
  /** @param {string} path @param {RequestInit} init */
  async function route(path, init) {
    const url = new URL(path, location.origin);
    const method = (init.method || 'GET').toUpperCase();
    const p = url.pathname;
    const body = async () => init.body ? JSON.parse(typeof init.body === 'string' ? init.body : await new Response(init.body).text()) : {};
    const headers = new Headers(init.headers);
    if (p === '/api/heartbeat') return json({ok: true});
    if (p === '/api/preferences' && method === 'POST') {
      const changes = await body();
      // Settings arrive in quick bursts; apply them one after another so none is lost.
      preferenceWrites = preferenceWrites.then(async () => {
        const prefs = {...(await storage.meta('preferences') || {}), ...changes};
        await storage.meta('preferences', prefs);
        return prefs;
      });
      return json(await preferenceWrites);
    }
    if (p === '/api/settings' && method === 'GET') return json({path: '', fixed: true, provider: ''});
    if (p === '/api/notes' && method === 'GET') {
      const items = vault.list(url.searchParams.get('q') || '', url.searchParams.get('trash') === '1').map(summarize);
      return json({notes: items, trashCount: vault.list('', true).length, conflicts: [], folders: vault.folders()});
    }
    if (p === '/api/notes' && method === 'POST') { const note = await vault.create(await body()); touch(); return json(note, 201); }
    if (p === '/api/notes/batch' && method === 'POST') { const result = await vault.applyToNotes(await body()); touch(); return json(result); }
    if (p === '/api/trash' && method === 'GET') return json(vault.trashSnapshot(vault.list('', true)));
    if (p === '/api/trash' && method === 'DELETE') { const result = await vault.emptyTrash((await body()).revision); touch(); return json(result); }
    if (p === '/api/folders' && method === 'POST') { const name = await vault.createFolder((await body()).name); touch(); return json({name}, 201); }
    if (/^\/api\/notes\/[a-f0-9-]{36}\/history/.test(p)) return method === 'GET' ? json({revisions: []}) : json({error: 'History is available on the computer.'}, 404);
    const id = p.match(/^\/api\/notes\/([a-f0-9-]{36}|copy-[a-f0-9]{32})$/)?.[1];
    if (id && method === 'GET') return json(vault.get(id));
    if (id && method === 'PATCH') { const {revision, patch} = await body(); const note = await vault.update(id, patch, revision); touch(); return json(note); }
    if (id && method === 'DELETE') { await vault.deleteForever(id, (await body()).revision); touch(); return json({deleted: true}); }
    if (p === '/api/files' && method === 'POST') {
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      if (bytes.length > 40 * 1024 * 1024) throw problem(413, 'Attachment is too large');
      const file = await vault.addFile(decodeURIComponent(headers.get('X-Filename') || 'attachment'), bytes);
      touch();
      return json(file, 201);
    }
    const hash = p.match(/^\/api\/files\/([a-f0-9]{64})$/)?.[1];
    if (hash && method === 'GET') {
      const bytes = await vault.readFile(hash);
      return new Response(bytes, {headers: {'Content-Type': imageType(bytes) || 'application/octet-stream'}});
    }
    if (p === '/api/sync' && method === 'GET') {
      return json({configured: Boolean(tokens), connected: await connected(), syncing: Boolean(running), ...status, progress: running ? progress : null});
    }
    if (p === '/api/sync/connect' && method === 'POST') {
      if (!tokens) throw problem(409, 'Google sign-in is not available in this build.');
      accessToken = await tokens.request(true);
      await storage.meta('driveConnected', true);
      void sync();
      return json({url: ''});
    }
    if (p === '/api/sync/run' && method === 'POST') {
      // "Sync now" is a click, so a sign-in prompt the browser would block otherwise can open here.
      if (tokens && !accessToken && await connected()) accessToken = await tokens.request(true).catch(() => '');
      return json(await sync());
    }
    if (p === '/api/sync/disconnect' && method === 'POST') {
      const {deleteCloud} = await body();
      let removed = 0;
      if (deleteCloud === true && await connected()) removed = await drive().removeVault();
      await storage.meta('driveConnected', null);
      await storage.meta('syncState', null);
      tokens?.signOut();
      accessToken = '';
      status = {lastSync: '', lastError: '', summary: null};
      return json({removed, configured: Boolean(tokens), connected: false, syncing: false, ...status});
    }
    if (p === '/api/import-batch' && method === 'POST') {
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      const result = await importIntoVault(vault, readBatch(bytes), url.searchParams.get('notebooks') === '1');
      touch();
      return json(result, 201);
    }
    if (p === '/api/export' && method === 'POST') {
      const {ids, format} = await body();
      if (ids !== undefined && (!Array.isArray(ids) || ids.length > 10000 || ids.some(id => typeof id !== 'string'))) throw problem(400, 'Select between 1 and 10,000 valid notes');
      const {blob, name} = await exportFromVault(vault, ids, format ?? 'zip');
      return new Response(blob, {headers: {'Content-Type': blob.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(name)}});
    }
    throw problem(404, 'Not available on this device');
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(target, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    try {
      return await route(url.pathname + url.search, init);
    } catch (error) {
      return json({error: error.status ? error.message : 'Storage on this device failed: ' + error.message}, error.status || 500);
    }
  };
  void sync();
  return {vault, storage, sync, preferences: await storage.meta('preferences') || {}};
}
