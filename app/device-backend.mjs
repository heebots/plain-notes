// The Plain Notes backend, running inside the page. Notes live in this browser's storage
// on this device (IndexedDB) as Markdown files in Plain Notes' vault format, and the
// interface talks to this module through /api routes intercepted from fetch. Optional
// Google Drive sync keeps the user's devices equal; there is no Plain Notes server.

import { uuid, hashPattern, problem, safeName, normalize, encode, decode, folderName, sha256Hex } from './note-format.mjs';
import { richPlainText, richPrefix } from './rich-format.mjs';
import { driveClient } from './drive-client.mjs';
import { syncOnce } from './sync-core.mjs';
import { folderStore } from './folder-store.mjs';
import { folderMirror, attachmentNames } from './folder-mirror.mjs';

const TRASH_LIFETIME = 30 * 24 * 60 * 60 * 1000;
// Checking Drive for changes from other devices, while the window is visible: every minute
// for a while after activity (edits come in bursts, and timely checks avoid conflict copies),
// every five minutes when idle. Edits sync a few seconds after they are made, and opening the
// app, returning to its window or coming back online check at once.
const SYNC_BUSY = 60_000;
const SYNC_IDLE = 5 * 60_000;
const ACTIVE_FOR = 10 * 60_000;
const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();
const now = () => new Date().toISOString();

function request(operation) {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}
/**
 * Safari (iPhone, iPad) can leave the first IndexedDB request after a launch or reload waiting
 * forever. Asking for the list of databases until it answers wakes it up (a known WebKit
 * issue); then the database opens, and a second attempt is made if the first never answers.
 */
async function idbReady() {
  const list = /** @type {any} */ (indexedDB).databases;
  if (typeof list !== 'function') return;
  let timer;
  await Promise.race([
    new Promise(resolve => { const ping = () => void list.call(indexedDB).then(resolve, resolve); ping(); timer = setInterval(ping, 100); }),
    new Promise(resolve => setTimeout(resolve, 3000)),
  ]).finally(() => clearInterval(timer));
}
async function openDatabase() {
  await idbReady();
  for (let attempt = 0; ; attempt++) {
    const opened = openOnce();
    if (attempt) return opened;
    const answer = await Promise.race([opened.then(db => ({db})), new Promise(resolve => setTimeout(() => resolve(null), 8000))]);
    if (answer) return answer.db;
    // No answer in 8 seconds: ask again (the first request may still finish; it is then unused).
    await idbReady();
  }
}
function openOnce() {
  // Version 2 adds a small index (path -> hash and size) so the app can list its files,
  // count space and sync without reading every attachment.
  const opening = indexedDB.open('plain-notes', 3);
  opening.onupgradeneeded = event => {
    const db = opening.result;
    if (event.oldVersion < 1) {
      db.createObjectStore('files');
      db.createObjectStore('meta');
    }
    // Version 3 keeps sync bookkeeping per file, so a sync writes only what changed.
    if (event.oldVersion < 3) db.createObjectStore('sync');
    if (event.oldVersion < 2) {
      const index = db.createObjectStore('index');
      if (event.oldVersion >= 1) {
        // Fill the index one file at a time, never holding all attachments in memory.
        const cursor = /** @type {IDBTransaction} */ (opening.transaction).objectStore('files').openCursor();
        cursor.onsuccess = () => {
          const at = cursor.result;
          if (!at) return;
          const record = at.value || {};
          index.put({hash: record.hash, size: record.bytes?.length || 0}, at.key);
          at.continue();
        };
      }
    }
  };
  return request(opening);
}

/**
 * Vault files keyed by path (notes/<id>.md, files/<sha256>, folders/<sha256>.json).
 * An attachment kept only in Google Drive is a placeholder: its index entry is marked
 * `stub` and its record has no bytes until it is opened.
 */
async function deviceStorage(database) {
  const db = database || await openDatabase();
  const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
  const both = () => {
    const tx = db.transaction(['files', 'index'], 'readwrite');
    return {files: tx.objectStore('files'), index: tx.objectStore('index'), done: new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(undefined); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    })};
  };
  const hashOf = (path, bytes) => path.startsWith('files/') ? path.slice(6) : sha256Hex(bytes);
  /** Keys and values read in one transaction, so a write from another tab cannot fall between them. */
  const pairs = async (name, range) => {
    const source = store(name);
    const [keys, values] = await Promise.all([request(source.getAllKeys(range)), request(source.getAll(range))]);
    return keys.map((key, at) => [String(key), values[at]]);
  };
  return {
    /** Records whose path starts with prefix, with their bytes. */
    async entries(prefix) {
      return pairs('files', IDBKeyRange.bound(prefix, prefix + '\uffff'));
    },
    /** Every path with its hash and size, without reading any file. @returns {Promise<Map<string, {hash: string, size: number, stub?: boolean}>>} */
    async index() {
      return new Map(await pairs('index'));
    },
    async info(path) { return (await request(store('index').get(path))) || null; },
    async get(path) { return (await request(store('files').get(path))) || null; },
    async put(path, bytes) {
      const hash = hashOf(path, bytes);
      const {files, index, done} = both();
      files.put({bytes, hash}, path);
      index.put({hash, size: bytes.length}, path);
      await done;
    },
    /** Remember an attachment without its bytes: in Google Drive, or kept in the notes folder. */
    async putStub(path, size, {folder = false} = {}) {
      const hash = path.slice(6);
      const mark = folder ? {stub: true, folder: true} : {stub: true};
      const {files, index, done} = both();
      files.put({bytes: null, hash, ...mark}, path);
      index.put({hash, size: Number(size) || 0, ...mark}, path);
      await done;
    },
    async delete(path) {
      const {files, index, done} = both();
      files.delete(path);
      index.delete(path);
      await done;
    },
    async meta(key, value) {
      if (value === undefined) return (await request(store('meta').get(key))) ?? null;
      if (value === null) await request(store('meta', 'readwrite').delete(key));
      else await request(store('meta', 'readwrite').put(value, key));
      return value;
    },
    /** Sync bookkeeping, one small record per file (b:<path> last synced, r:<path> in Drive). */
    async syncEntries(prefix = '') {
      return new Map(await pairs('sync', prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : undefined));
    },
    async syncEntry(key) { return (await request(store('sync').get(key))) ?? null; },
    async writeSyncEntries(puts, deletes) {
      if (!puts.length && !deletes.length) return;
      const tx = db.transaction('sync', 'readwrite');
      const sync = tx.objectStore('sync');
      for (const [key, value] of puts) sync.put(value, key);
      for (const key of deletes) sync.delete(key);
      await new Promise((resolve, reject) => { tx.oncomplete = () => resolve(undefined); tx.onerror = () => reject(tx.error); });
    },
    async clearSync() { await request(store('sync', 'readwrite').clear()); },
    async clear() {
      for (const name of ['files', 'index', 'meta', 'sync']) await request(store(name, 'readwrite').clear());
    },
  };
}

// Import and export load on first use: most visits never import or export.
const exchange = () => import('./web-exchange.mjs');

/** The list's preview text, kept per note and made again only when the note changes. */
const previews = new Map();
function preview(id, revision, body) {
  const known = previews.get(id);
  if (known?.revision === revision && known.body === body) return known.text;
  const text = body.split(/\r?\n/, 20).map(line => line.startsWith(richPrefix) ? richPlainText(line.slice(richPrefix.length)) : line)
    .join('\n').replace(/!?\[([^\]\n]+)\]\([^\n)]*\)/g, '$1').slice(0, 180);
  previews.set(id, {revision, body, text});
  return text;
}
const summarize = ({id, title, body, folder, tags, favorite, updated, deleted, fileConflict, revision, attachments}) => ({
  id, title, folder, tags, favorite, updated, deleted, fileConflict, revision, summary: preview(id, revision, body),
  // Short attachment keys, so the list can count attachments without counting one twice.
  files: (attachments || []).map(file => String(file.hash || '').slice(0, 16)),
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
/**
 * @param {any} storage
 * @param {{fetchMissing?: (hash: string) => Promise<Uint8Array | null>}} [options] how to get an
 *   attachment that is only in Google Drive
 */
export async function deviceVault(storage, {fetchMissing} = {}) {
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
  // Only notes and folder markers are read at start; attachments stay on disk until opened.
  for (const prefix of ['notes/', 'folders/']) for (const [path, record] of await storage.entries(prefix)) load(path, record.bytes);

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
    /** @param {any} input @param {{keepId?: string}} [options] keepId: a restored note keeps its id when it is free */
    async create(input = {}, {keepId} = {}) {
      const id = keepId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(keepId) && !notes.has(keepId) ? keepId : crypto.randomUUID();
      return commit(normalize({...input, parentRevision: undefined, deleted: false}, id));
    },
    async update(id, patch, revision) {
      const previous = get(id);
      if (previous.fileConflict) throw problem(409, 'Copy this file to a new note before editing');
      if (typeof revision !== 'string' || previous.revision !== revision) throw problem(409, 'The file changed on disk');
      const saved = await writeUpdate(previous, patch);
      // Attachments this note no longer uses are removed, unless another note still uses them.
      const used = note => new Set([...note.attachments.map(file => file.hash), ...[...note.body.matchAll(/[a-f0-9]{64}/g)].map(match => match[0])]);
      const now = used(saved);
      const dropped = [...used(previous)].filter(hash => !now.has(hash));
      if (dropped.length) await collect(dropped);
      return saved;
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
    async purgeExpiredTrash(at = Date.now()) {
      for (const note of list('', true)) if (Date.parse(note.deletedAt) <= at - TRASH_LIFETIME) await removeForever(note);
    },
    async createFolder(value) {
      const name = folderName(value);
      await storage.put('folders/' + sha256Hex(name) + '.json', textEncoder.encode(JSON.stringify({name})));
      folders.add(name);
      return name;
    },
    /** Rename a folder: its notes (in Trash too) move to the new name, which may be an existing folder. */
    async renameFolder(from, to) {
      const old = folderName(from), name = folderName(to);
      let changed = 0;
      if (old !== name) {
        for (const note of [...notes.values()]) {
          if (note.folder !== old || note.fileConflict) continue;
          await writeUpdate(note, {folder: name});
          changed++;
        }
        if (folders.has(old)) { await storage.delete('folders/' + sha256Hex(old) + '.json'); folders.delete(old); }
      }
      await this.createFolder(name);
      return {name, changed};
    },
    /**
     * Delete a folder. Its notes either stay, without a folder ('keep'), or go to Trash with it
     * ('trash': restoring a note brings the folder back).
     */
    async deleteFolder(value, notesTo = 'keep') {
      const name = folderName(value);
      if (!['keep', 'trash'].includes(notesTo)) throw problem(400, 'Choose what happens to the notes');
      let changed = 0;
      for (const note of [...notes.values()]) {
        if (note.folder !== name || note.fileConflict) continue;
        if (notesTo === 'trash') { if (note.deleted) continue; await writeUpdate(note, {deleted: true}); }
        else await writeUpdate(note, {folder: ''});
        changed++;
      }
      if (folders.has(name)) { await storage.delete('folders/' + sha256Hex(name) + '.json'); folders.delete(name); }
      return {changed};
    },
    /** Rename a tag on every note, or remove it from every note (to: ''). */
    async renameTag(from, to = '') {
      const old = String(from ?? '').trim(), name = String(to ?? '').trim().slice(0, 80);
      if (!old) throw problem(400, 'Enter a tag');
      let changed = 0;
      for (const note of [...notes.values()]) {
        if (!note.tags.includes(old) || note.fileConflict) continue;
        const tags = [...new Set(note.tags.map(tag => tag === old ? name : tag).filter(Boolean))];
        await writeUpdate(note, {tags});
        changed++;
      }
      return {name, changed};
    },
    async applyToNotes({ids, action, value}) {
      if (!Array.isArray(ids) || !ids.length) throw problem(400, 'Select between 1 and 10,000 valid notes');
      if (!['favorites', 'unfavorite', 'trash', 'restore', 'deleteForever', 'folder', 'tag'].includes(action)) throw problem(400, 'Unknown note action');
      const tag = String(value ?? '').trim().slice(0, 80);
      if (action === 'tag' && !tag) throw problem(400, 'Enter a tag');
      // Restore and delete forever are for notes in Trash; everything else for notes outside it.
      const inTrash = action === 'restore' || action === 'deleteForever';
      let changed = 0, skipped = 0;
      for (const id of new Set(ids)) {
        const note = notes.get(id);
        if (!note || note.fileConflict || (inTrash ? !note.deleted : note.deleted)) { skipped++; continue; }
        if (action === 'deleteForever') { await removeForever(note); changed++; continue; }
        const patch = action === 'trash' ? {deleted: true} : action === 'restore' ? {deleted: false}
          : action === 'favorites' ? (note.favorite ? null : {favorite: true}) : action === 'unfavorite' ? (note.favorite ? {favorite: false} : null)
          : action === 'folder' ? (note.folder === folderName(value) ? null : {folder: folderName(value)})
          : (note.tags.includes(tag) ? null : {tags: [...note.tags, tag]});
        if (!patch) continue;
        await writeUpdate(note, patch);
        changed++;
      }
      return {changed, skipped};
    },
    async addFile(name, bytes) {
      const hash = sha256Hex(bytes);
      const known = await storage.info('files/' + hash);
      if (!known || known.stub) await storage.put('files/' + hash, bytes);
      return {name: safeName(name), hash};
    },
    async hasFile(hash) { return hashPattern.test(hash) && Boolean(await storage.info('files/' + hash)); },
    /** @param {string} hash @param {{keep?: boolean}} [options] keep: store a Drive-only attachment once downloaded */
    async readFile(hash, {keep = true} = {}) {
      const record = hashPattern.test(hash) ? await storage.get('files/' + hash) : null;
      if (!record) throw problem(404, 'Attachment unavailable');
      if (record.bytes) return record.bytes;
      // Only in Google Drive: download it once, check it, and keep it on this device.
      const bytes = await fetchMissing?.(hash).catch(() => null);
      if (!bytes || sha256Hex(bytes) !== hash) throw problem(503, 'This attachment is in Google Drive and could not be downloaded right now.');
      if (keep && (await storage.info('files/' + hash))?.stub) await storage.put('files/' + hash, bytes);
      return bytes;
    },
  };
}

/**
 * Download an attachment that is only in Google Drive, using the Drive id sync recorded.
 * @param {any} storage @param {() => ReturnType<typeof driveClient> | null} client
 */
export function driveAttachmentFetcher(storage, client) {
  return async hash => {
    const drive = client();
    if (!drive || !(await storage.meta('syncState'))) return null;
    const path = 'files/' + hash;
    const id = (await storage.syncEntry('r:' + path))?.id || (await storage.syncEntry('b:' + path))?.id;
    return id ? drive.download(id) : null;
  };
}

/** The vault as the sync engine sees it (app/sync-core.mjs): files by path, plus sync state. */
export function vaultSyncStore(storage, vault) {
  // The per-file bookkeeping is kept in memory between syncs and written as a diff: only
  // entries that changed since the last save. A generation number tells this tab when
  // another tab saved in between, so it reads the entries again.
  /** @type {{generation: number, base: Record<string, any>, remote: Record<string, any>} | null} */
  let cache = null;
  let names = new Map();
  /** @type {Map<string, string>} key -> JSON as last written */
  let written = new Map();
  async function loadState() {
    const meta = await storage.meta('syncState');
    if (!meta) { cache = null; written = new Map(); return null; }
    // Saved by an earlier version, with everything in one record: used once, then split.
    if (meta.base || meta.remote) { cache = null; written = new Map(); return meta; }
    if (!cache || cache.generation !== meta.generation) {
      const base = {}, remote = {};
      written = new Map();
      for (const [key, value] of await storage.syncEntries()) {
        if (!key.startsWith('b:') && !key.startsWith('r:')) continue;
        (key.startsWith('b:') ? base : remote)[key.slice(2)] = value;
        written.set(key, JSON.stringify(value));
      }
      cache = {generation: meta.generation, base, remote};
    }
    return {...meta, base: structuredClone(cache.base), ...(meta.hasRemote ? {remote: structuredClone(cache.remote)} : {})};
  }
  async function saveState(state) {
    const {base = {}, remote, ...rest} = state || {};
    const puts = [], deletes = [], seen = new Set();
    for (const [prefix, entries] of /** @type {const} */ ([['b:', base], ['r:', remote || {}]])) {
      for (const [path, value] of Object.entries(entries)) {
        const key = prefix + path, json = JSON.stringify(value);
        seen.add(key);
        if (written.get(key) !== json) { puts.push([key, value]); written.set(key, json); }
      }
    }
    // Remote entries are only replaced when the state carries them.
    for (const key of written.keys()) if (!seen.has(key) && (key.startsWith('b:') || remote)) { deletes.push(key); }
    for (const key of deletes) written.delete(key);
    await storage.writeSyncEntries(puts, deletes);
    const generation = ((await storage.meta('syncState'))?.generation || 0) + 1;
    const hasRemote = Boolean(remote) || Boolean(cache && Object.keys(cache.remote).length);
    await storage.meta('syncState', {...rest, generation, hasRemote});
    cache = {generation, base: structuredClone(base), remote: remote ? structuredClone(remote) : cache?.remote || {}};
  }
  return {
    async list() {
      const result = new Map();
      for (const [path, entry] of await storage.index()) result.set(path, entry.hash);
      return result;
    },
    async read(path) { return (await storage.get(path))?.bytes || null; },
    async write(path, bytes) { await storage.put(path, bytes); vault.load(path, bytes); },
    async remove(path) { await storage.delete(path); vault.unload(path); },
    /** An attachment that stays in Google Drive until it is opened. */
    async placeholder(path, size) { if (!(await storage.info(path))) await storage.putStub(path, size); },
    /** Attachments that are only placeholders on this device. */
    async stubs() { return [...(await storage.index())].filter(([, entry]) => entry.stub && !entry.folder).map(([path]) => path); },
    /** The name an attachment has in the notes that use it. */
    attachmentName(hash) {
      // One table for a whole sync instead of a pass over every note for each attachment;
      // rebuilt when an attachment is not in it yet.
      if (!names.has(hash)) names = attachmentNames(vault);
      return names.get(hash) || '';
    },
    loadState,
    saveState,
  };
}

/**
 * Wrap a storage so every change is announced (to other tabs) and written to the notes folder
 * when one is chosen, and attachments kept only in the folder are read from there.
 * @param {any} storage changed in place
 * @param {(path: string) => void} [announce]
 */
export function wireStorage(storage, announce = () => {}) {
  // The storage's own methods, for the folder mirror: writing to the folder must not loop.
  const raw = Object.fromEntries(['get', 'info', 'index', 'put', 'putStub', 'syncEntries', 'writeSyncEntries'].map(name => [name, storage[name].bind(storage)]));
  /** @type {ReturnType<typeof folderMirror> | null} */
  let mirror = null;
  for (const name of ['put', 'putStub', 'delete']) {
    const original = storage[name].bind(storage);
    storage[name] = async (path, ...rest) => { const result = await original(path, ...rest); announce(path); mirror?.queue(path); return result; };
  }
  storage.get = async path => {
    const record = await raw.get(path);
    if (record && !record.bytes && record.folder && mirror) {
      const bytes = await mirror.read(path);
      if (bytes) return {...record, bytes};
    }
    return record;
  };
  return {raw, /** @param {any} vault */ attach(vault) { mirror = folderMirror(raw, vault); return mirror; }};
}

/**
 * Start the on-device backend and route the interface's /api requests to it.
 * @param {{storage?: any, tokens?: {request(interactive: boolean): Promise<string>, signOut(): void} | null, driveBase?: string, device?: string}} [options]
 */
export async function startDeviceBackend({storage, tokens, driveBase, device = 'browser'} = {}) {
  storage = storage || await deviceStorage();
  tokens = tokens || null;
  // Plain Notes open in two tabs (or a tab and the installed app) shares one storage: each tells
  // the others what it changed, and only one of them syncs at a time.
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('plain-notes') : null;
  let changedPaths = new Set();
  const announce = path => {
    if (!channel) return;
    if (!changedPaths.size) queueMicrotask(() => { channel.postMessage({type: 'changed', paths: [...changedPaths]}); changedPaths = new Set(); });
    changedPaths.add(path);
  };
  const wiring = wireStorage(storage, announce);
  const vault = await deviceVault(storage, {fetchMissing: driveAttachmentFetcher(storage, () => tokens ? drive() : null)});
  const mirror = wiring.attach(vault);
  const savedFolder = await storage.meta('folderHandle');
  if (savedFolder) void mirror.use(folderStore(savedFolder)).then(ok => ok && mirror.reconcile()).catch(() => null);
  let accessToken = '';
  let running = null;
  let again = false;
  let settle = 0;
  let status = {lastSync: '', lastError: '', summary: null};
  let progress = null;
  let preferenceWrites = Promise.resolve({});
  const connected = async () => Boolean(await storage.meta('driveConnected'));

  const syncStore = vaultSyncStore(storage, vault);

  const drive = () => driveClient({
    ...(driveBase ? {base: driveBase} : {}),
    token: async force => {
      const web = /** @type {any} */ (tokens);
      // A refused or expired token is dropped here.
      if (force || (web.fresh && !web.fresh())) { web.forget?.(); accessToken = ''; }
      if (!accessToken && web.fresh) accessToken = web.fresh();
      // Syncs run on their own (after edits, every minute, on return to the app) and never open
      // Google sign-in: in a browser that is a window over the app, which on a phone closes the
      // keyboard mid-sentence. Without a valid token the sync stops and asks for one tap on
      // "Check sync" (Sync now gets a new token, in the open, from that tap).
      if (!accessToken && web.fresh) throw Object.assign(new Error('Google needs you to confirm sign-in. Choose Sync now.'), {status: 401, signIn: true});
      if (!accessToken) accessToken = await tokens.request(false);
      return accessToken;
    },
  });
  /** When this device last checked Drive, and when someone last edited (here or elsewhere). */
  let lastCheck = 0, lastActivity = Date.now();
  /** One sync pass, run by whichever tab holds the sync lock. */
  async function syncPass() {
    /** @type {any} */ (window).dispatchEvent(new Event('plain-notes-sync-start'));
    try {
      // With a notes folder, every attachment is kept there; otherwise it follows the setting.
      const keepAttachments = (await storage.meta('preferences'))?.keepAttachments === 'on' || mirror.chosen;
      lastCheck = Date.now();
      status = {lastSync: now(), lastError: '', summary: await syncOnce(syncStore, drive(), {device, keepAttachments, progress: (done, total, parts) => { progress = {done, total, ...parts}; }})};
      // Changes from another device count as activity: more may follow soon.
      const summary = status.summary || {};
      if (summary.downloaded || summary.deletedHere || summary.conflicts) lastActivity = Date.now();
      // Attachments still to download (a notes folder keeps every one): the next batch now.
      if (summary.attachmentsWaiting) again = true;
      channel?.postMessage({type: 'synced', status});
      /** @type {any} */ (window).dispatchEvent(new CustomEvent('plain-notes-synced', {detail: status.summary}));
    } catch (error) {
      // Google could not be reached at all (no network, even if the device says it is online,
      // as Safari can in airplane mode): offline, not a sync problem. Cleared by the next sync.
      const offline = Boolean(error.offline) || (error.status === 503 && /Could not reach Google/.test(error.message || ''));
      status = offline ? {...status, lastError: '', offline: true} : {...status, lastError: error.message, offline: false, signIn: Boolean(error.signIn)};
      // The Drive folder is gone: this device stops syncing, as when disconnecting.
      if (error.vaultGone) {
        await storage.meta('driveConnected', null);
        await storage.meta('syncState', null);
        await storage.clearSync();
        status = {lastSync: '', lastError: error.message, summary: null, vaultGone: true};
      }
    }
  }
  /** @param {boolean} [afterEdit] an edit during a running sync needs one more pass; other triggers just join it */
  /** Deleting the Drive copy: {phase: 'download' | 'delete', done, total}, for the progress line. */
  let deleting = null;
  /** An import under way: notes saved so far, of how many, for the message line. */
  let importing = null;
  /** Folder work under way (moving, writing everything, stopping): {phase, done, total}. */
  /** @type {{phase: string, done: number, total: number} | null} */
  let folderWork = null;
  async function sync(afterEdit = false) {
    if (!tokens || !(await connected())) return status;
    // While the Drive copy is being deleted, a sync would upload the notes again; while files
    // move between folders, a sync waits too.
    if (deleting || folderWork?.phase === 'release') return status;
    if (running) { if (afterEdit) again = true; return running; }
    running = (async () => {
      try {
        // One tab syncs at a time; another tab that is already syncing covers this one too.
        if (navigator.locks?.request) await navigator.locks.request('plain-notes-sync', {ifAvailable: true}, async lock => { if (lock) await syncPass(); });
        else await syncPass();
      } finally {
        running = null;
        if (again) { again = false; void sync(true); }
      }
      return status;
    })();
    return running;
  }
  // What another tab changed or synced shows up here too.
  if (channel) channel.onmessage = async ({data}) => {
    if (data?.type === 'synced') {
      status = data.status;
      /** @type {any} */ (window).dispatchEvent(new CustomEvent('plain-notes-synced', {detail: status.summary || {}}));
    } else if (data?.type === 'changed' && Array.isArray(data.paths)) {
      let changed = 0;
      for (const path of data.paths) {
        if (typeof path !== 'string' || !(path.startsWith('notes/') || path.startsWith('folders/'))) continue;
        const record = await storage.get(path);
        if (record?.bytes) vault.load(path, record.bytes); else vault.unload(path);
        changed++;
      }
      if (changed) /** @type {any} */ (window).dispatchEvent(new CustomEvent('plain-notes-synced', {detail: {downloaded: changed}}));
    }
  };
  const touch = () => { lastActivity = Date.now(); clearTimeout(settle); settle = window.setTimeout(() => void sync(true), 4000); };
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const every = Date.now() - lastActivity < ACTIVE_FOR ? SYNC_BUSY : SYNC_IDLE;
    if (Date.now() - lastCheck >= every - 5000) void sync();
  }, 30_000);
  addEventListener('online', () => void sync());
  // Notes kept in Trash past the retention period are removed while the app stays open too,
  // not only at start-up; the removal then reaches the other devices through Drive.
  setInterval(() => void vault.purgeExpiredTrash().then(touch).catch(() => null), 60 * 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { lastActivity = Date.now(); void sync(); } });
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
    if (p === '/api/folders/rename' && method === 'POST') { const {from, to} = await body(); const result = await vault.renameFolder(from, to); touch(); return json(result); }
    if (p === '/api/folders/delete' && method === 'POST') { const {name, notes} = await body(); const result = await vault.deleteFolder(name, notes); touch(); return json(result); }
    if (p === '/api/tags/rename' && method === 'POST') { const {from, to} = await body(); const result = await vault.renameTag(from, to); touch(); return json(result); }
    if (/^\/api\/notes\/[a-f0-9-]{36}\/history/.test(p)) return method === 'GET' ? json({revisions: []}) : json({error: 'History is available on the computer.'}, 404);
    const id = p.match(/^\/api\/notes\/([a-f0-9-]{36}|copy-[a-f0-9]{32})$/)?.[1];
    if (id && method === 'GET') return json(vault.get(id));
    if (id && method === 'PATCH') { const {revision, patch} = await body(); const note = await vault.update(id, patch, revision); touch(); return json({...note, summary: summarize(note).summary}); }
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
    if (p === '/api/usage' && method === 'GET') {
      // How much this device holds: shown in Settings next to where the notes are.
      let bytes = 0, attachments = 0, driveOnly = 0, folderBytes = 0;
      for (const [path, entry] of await storage.index()) {
        if (path.startsWith('files/')) attachments++;
        if (entry.folder) folderBytes += entry.size || 0;
        else if (entry.stub) driveOnly++;
        else bytes += entry.size || 0;
      }
      const all = [...vault.notes.values()].filter(note => !note.fileConflict);
      return json({notes: all.filter(note => !note.deleted).length, trash: all.filter(note => note.deleted).length, attachments, driveOnly, bytes, folderBytes,
        folder: mirror.chosen ? {name: mirror.name, ready: mirror.ready} : null});
    }
    if (p === '/api/sync' && method === 'GET') {
      const driveUsage = (await storage.meta('syncState'))?.driveUsage || null;
      return json({configured: Boolean(tokens), connected: await connected(), syncing: Boolean(running), ...status, driveUsage, progress: running ? progress : null, deleting, importing});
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
      if (tokens && await connected() && (!accessToken || (/** @type {any} */ (tokens).fresh && !(/** @type {any} */ (tokens).fresh())))) accessToken = await tokens.request(true).catch(() => '');
      // Someone is looking at the app (Sync now, or back at its window): check every minute for a while.
      lastActivity = Date.now();
      return json(await sync());
    }
    if (p === '/api/attachments/release' && method === 'POST') {
      // Free up space: attachments safely in Google Drive become placeholders again and are
      // downloaded the next time they are opened.
      if (running) await running;
      const state = await syncStore.loadState();
      if (!(await connected()) || !state?.remote) throw problem(409, 'Connect Google Drive and sync first.');
      let released = 0, bytes = 0;
      for (const [path, entry] of await storage.index()) {
        if (!path.startsWith('files/') || entry.stub || !state.remote[path] || state.base?.[path]?.local !== entry.hash) continue;
        await storage.putStub(path, entry.size);
        released++;
        bytes += entry.size || 0;
      }
      return json({released, bytes});
    }
    if (p === '/api/sync/disconnect' && method === 'POST') {
      const {deleteCloud} = await body();
      let removed = 0, kept = 0, client = null;
      if (deleteCloud === true && await connected()) {
        // The Drive copy is the only copy of attachments this device never opened: bring them
        // here first (a few at a time), and delete nothing if that is not possible.
        if (running) await running;
        const stubs = await syncStore.stubs();
        deleting = {phase: 'download', done: 0, total: stubs.length};
        try {
          let missing = 0, next = 0;
          await Promise.all(Array.from({length: Math.min(6, stubs.length)}, async () => {
            while (next < stubs.length) {
              const path = stubs[next++];
              try { await vault.readFile(path.slice(6)); } catch { missing++; }
              if (deleting) deleting.done++;
            }
          }));
          if (missing) throw problem(503, missing + ' attachments are only in Google Drive and could not be downloaded, so nothing was deleted. Try again when you are online.');
        } catch (error) { deleting = null; throw error; }
        client = drive();
        deleting = {phase: 'delete', done: 0, total: 0};
      }
      // Disconnect before deleting anything in Drive: from here on this device never compares
      // its notes with Drive, so a delete that stops halfway (window closed, connection lost)
      // can never remove notes here.
      await storage.meta('driveConnected', null);
      await storage.meta('syncState', null);
      await storage.clearSync();
      status = {lastSync: '', lastError: '', summary: null};
      if (client) {
        try {
          // Hold the sync lock so no other open tab syncs meanwhile.
          const remove = () => /** @type {any} */ (client).removeVault((done, total) => { deleting = {phase: 'delete', done, total}; });
          ({removed, kept} = await (navigator.locks?.request ? navigator.locks.request('plain-notes-sync', remove) : remove()));
        } finally { deleting = null; }
      }
      tokens?.signOut();
      accessToken = '';
      return json({removed, kept, configured: Boolean(tokens), connected: false, syncing: false, ...status});
    }
    if (p === '/api/import-batch' && method === 'POST') {
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
      const {importIntoVault, readBatch} = await exchange();
      importing = {done: 0, total: 0};
      try {
        const result = await importIntoVault(vault, readBatch(bytes), url.searchParams.get('notebooks') === '1', (done, total) => { importing = {done, total}; });
        touch();
        return json(result, 201);
      } finally { importing = null; }
    }
    if (p === '/api/restore-backup' && method === 'POST') {
      // The File itself, read piece by piece: a backup of any size.
      if (!(init.body instanceof Blob)) throw problem(400, 'Choose a backup file');
      importing = {done: 0, total: 0};
      let result;
      try { result = await (await exchange()).restoreBackup(vault, init.body, (done, total) => { importing = {done, total}; }); }
      finally { importing = null; }
      touch();
      return json(result, 201);
    }
    if (p === '/api/export' && method === 'POST') {
      const {ids, format, scope} = await body();
      if (ids !== undefined && (!Array.isArray(ids) || ids.length > 10000 || ids.some(id => typeof id !== 'string'))) throw problem(400, 'Select between 1 and 10,000 valid notes');
      const {blob, name, missing} = await (await exchange()).exportFromVault(vault, ids, format ?? 'zip', scope === 'folder' ? 'folder' : '');
      return new Response(blob, {headers: {'Content-Type': blob.type || 'application/octet-stream', 'X-Filename': encodeURIComponent(name), 'X-Missing-Files': String(missing)}});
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
  // The notes folder on a computer. The page calls these directly: a folder handle cannot travel
  // through the /api routes.
  /** Long folder work: sync waits for it (and it for a sync already running), with progress. */
  async function folderTask(phase, task) {
    if (folderWork) throw problem(409, 'Plain Notes is still working on the folder. Try again when it is done.');
    folderWork = {phase, done: 0, total: 0};
    mirror.onProgress((done, total) => { if (folderWork) folderWork = {...folderWork, done, total}; });
    try {
      // Stopping turns attachments back into browser files: a sync must not run beside it.
      // Writing notes into a newly chosen folder runs beside sync.
      if (phase === 'release' && running) await running;
      return await task();
    } finally {
      folderWork = null;
      mirror.onProgress(null);
    }
  }
  const folder = {
    supported: typeof (/** @type {any} */ (globalThis).showDirectoryPicker) === 'function' && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent),
    status: () => ({chosen: mirror.chosen, name: mirror.name, ready: mirror.ready, work: folderWork ? {...folderWork} : null, syncing: Boolean(running)}),
    /** Use a folder the person picked. Returns how many notes in it could be brought back. */
    async choose(handle) {
      // Another folder: stop using this one first (moving thousands of files was too slow).
      if (mirror.chosen) throw problem(409, 'Stop using the current folder first.');
      return folderTask('write', async () => {
        await mirror.use(folderStore(handle));
        await storage.meta('folderHandle', handle);
        return {restorable: await mirror.restorable()};
      });
    },
    /** After choosing: optionally bring notes back from the folder, then write everything to it. */
    async start({restore = false} = {}) {
      const result = await folderTask('write', async () => {
        let restored = 0;
        if (restore) {
          restored = await mirror.restore();
          for (const name of await mirror.folderNames()) if (!vault.folders().includes(name)) await vault.createFolder(name).catch(() => null);
          touch();
        }
        // Files Plain Notes wrote here before are its own again, not written twice.
        await mirror.adopt();
        await mirror.reconcile();
        return {restored};
      });
      void sync();
      return result;
    },
    async allow() { const ok = await mirror.allow(); if (ok) void sync(); return ok; },
    async stop() {
      await folderTask('release', async () => { await mirror.settle(); await mirror.release(); await storage.meta('folderHandle', null); });
      void sync();
    },
  };

  return {vault, storage, sync, folder, preferences: await storage.meta('preferences') || {}};
}
