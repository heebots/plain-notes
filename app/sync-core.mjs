// Two-way file sync between a device's vault and the user's Google Drive.
//
// Each device keeps a full copy. A per-device "base" records, for every path, the
// local hash and the Drive MD5 seen at the last successful sync, so the engine can
// tell who changed what:
//   only this device changed  -> upload        only Drive changed  -> download
//   both changed              -> keep this device's version and save Drive's as a
//                                read-only conflict copy, never lose either
//   deleted on one side, unchanged on the other -> delete on the other side
//   deleted on one side, changed on the other   -> keep the changed version
// Attachments are content-addressed (files/<sha256>) and therefore never conflict.
//
// In Drive, files are laid out for people to read (see drive-client.mjs): notes are named
// after their title inside a folder named after their Plain Notes folder, attachments keep
// their names. After the contents are in sync, a last pass renames and moves files in
// Drive to match, and moves files from the old layout into the readable one.

import { decode, sha256Hex } from './note-format.mjs';

// Names come from Drive, so they are checked strictly: no separators, no Windows-reserved
// characters, no leading dot, bounded length. Anything else is ignored, never written.
const noteName = /^notes\/(?!\.)[^/\\:*?"<>|\x00-\x1f]{1,200}\.md$/;
export const syncable = path => (noteName.test(path) && !path.includes('..')) || /^folders\/[a-f0-9]{64}\.json$/.test(path) || /^files\/[a-f0-9]{64}$/.test(path);
const sizeLimit = path => path.startsWith('files/') ? 40 * 1024 * 1024 : 6_500_000;
const order = path => path.startsWith('files/') ? 0 : path.startsWith('folders/') ? 1 : 2;

/**
 * @typedef {{
 *   list(): Promise<Map<string, string>>,           // path -> sha256 of the current local bytes
 *   read(path: string): Promise<Uint8Array | null>,
 *   write(path: string, bytes: Uint8Array): Promise<void>,
 *   remove(path: string): Promise<void>,            // also forgets local history of a removed note
 *   loadState(): Promise<any>, saveState(state: any): Promise<void>,
 * }} SyncStore
 */

/** Name of the conflict copy kept for the version that lost. */
export function conflictPath(path, label = 'conflict', when = new Date()) {
  const stamp = when.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return path.replace(/\.md$/, '') + ' (' + label + ' ' + stamp + ').md';
}

/**
 * Run one sync pass.
 * @param {SyncStore} store
 * @param {ReturnType<typeof import('./drive-client.mjs').driveClient>} drive
 * @param {{device?: string, log?: (message: string) => void, progress?: (done: number, total: number) => void, parallel?: number}} [options]
 */
export async function syncOnce(store, drive, {device = 'device', log = () => {}, progress = () => {}, parallel = 4} = {}) {
  const state = (await store.loadState()) || {};
  const layout = await drive.open();
  // A new Plain Notes folder (the old one was deleted in Drive): start again from the local copy.
  if (state.root && state.root !== layout.root) state.base = {};
  state.root = layout.root;
  delete state.folders;
  /** @type {Record<string, {local: string, md5: string, id: string}>} */
  const base = state.base || {};
  const local = await store.list();
  const remote = await drive.files(layout, syncable);
  const summary = {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0, arranged: 0};
  let {places} = await plan(store, local, layout, drive);
  const paths = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])].filter(syncable)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  // Deletions run last and notes before attachments, so a note never points at a missing file.
  const deletions = [];

  async function upload(path, id) {
    const bytes = await store.read(path);
    if (!bytes) return;
    let result = id ? await drive.upload({bytes, id}) : null;
    // A new file, or the remote copy vanished between listing and upload: create it at its place.
    if (!result) {
      const place = places.get(path) || (await plan(store, new Map([[path, sha256Hex(bytes)]]), layout, drive)).places.get(path);
      if (!place) return;
      result = await drive.upload({bytes, root: layout.root, path, ...place});
      if (result) remote.set(path, {id: result.id, md5: result.md5, size: bytes.length, ...place, legacy: false});
    } else {
      const known = remote.get(path);
      if (known) Object.assign(known, {md5: result.md5, size: bytes.length});
    }
    if (!result) return;
    base[path] = {local: sha256Hex(bytes), md5: result.md5, id: result.id};
    summary.uploaded++;
  }
  async function download(path, file) {
    if (file.size > sizeLimit(path)) throw new Error('File in Drive is larger than Plain Notes accepts: ' + path);
    const bytes = await drive.download(file.id);
    if (bytes && bytes.length > sizeLimit(path)) throw new Error('File in Drive is larger than Plain Notes accepts: ' + path);
    if (!bytes) return null;
    if (path.startsWith('files/') && sha256Hex(bytes) !== path.slice(6)) throw new Error('Attachment checksum mismatch in Drive: ' + path);
    return bytes;
  }

  // A first sync of a large vault takes a while: work on a few files at once, report
  // progress, and save what is done now and then so an interruption does not start over.
  let done = 0;
  let saved = Date.now();
  let saving = Promise.resolve();
  const checkpoint = () => {
    if (Date.now() - saved < 15_000) return saving;
    saved = Date.now();
    saving = saving.then(() => store.saveState({...state, base: {...base}, device}));
    return saving;
  };
  const total = paths.length;
  progress(0, total);
  async function inParallel(items, work) {
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const item = items[next++];
        await work(item);
        done++;
        progress(done, total);
        await checkpoint();
      }
    };
    await Promise.all(Array.from({length: Math.max(1, Math.min(parallel, items.length))}, worker));
  }

  async function syncPath(path) {
    const here = local.get(path);
    const there = remote.get(path);
    const known = base[path];
    try {
      if (here && there) {
        if (path.startsWith('files/')) { base[path] = {local: here, md5: there.md5, id: there.id}; return; }
        const changedHere = !known || here !== known.local;
        const changedThere = !known || there.md5 !== known.md5;
        if (!changedHere && !changedThere) return;
        if (changedHere && !changedThere) { await upload(path, there.id); return; }
        const bytes = await download(path, there);
        if (!bytes) return;
        const theirs = sha256Hex(bytes);
        if (theirs === here) { base[path] = {local: here, md5: there.md5, id: there.id}; return; }
        if (!changedHere) {
          await store.write(path, bytes);
          base[path] = {local: theirs, md5: there.md5, id: there.id};
          summary.downloaded++;
          return;
        }
        // Both sides changed: keep ours, save theirs beside it, and let both devices see both.
        const copy = conflictPath(path, 'conflict from Drive');
        await store.write(copy, bytes);
        await upload(copy);
        await upload(path, there.id);
        summary.conflicts++;
        log('Conflict on ' + path + ': kept this device\'s version and saved the other as a copy.');
      } else if (here && !there) {
        if (known && here === known.local) deletions.push(['local', path]);
        else await upload(path);
      } else if (!here && there) {
        if (known && there.md5 === known.md5) deletions.push(['remote', path, there.id]);
        else {
          const bytes = await download(path, there);
          if (!bytes) return;
          await store.write(path, bytes);
          base[path] = {local: sha256Hex(bytes), md5: there.md5, id: there.id};
          summary.downloaded++;
        }
      } else {
        delete base[path];
      }
    } catch (error) {
      if (error.retry) throw error;
      log('Could not sync ' + path + ': ' + error.message);
    }
  }
  // Attachments, then folders, then notes, so a note never arrives before its files.
  for (const group of [0, 1, 2]) await inParallel(paths.filter(path => order(path) === group), syncPath);
  deletions.sort((a, b) => order(b[1]) - order(a[1]));
  await saving;
  for (const [side, path, id] of deletions) {
    try {
      if (side === 'local') { await store.remove(path); summary.deletedHere++; }
      else { await drive.remove(id); summary.deletedThere++; }
      delete base[path];
      remote.delete(path);
    } catch (error) {
      if (error.retry) throw error;
      log('Could not delete ' + path + ': ' + error.message);
    }
  }

  // Names and places in Drive follow the notes: title, folder, Trash, attachment names.
  const now = await store.list();
  const arrangement = await plan(store, now, layout, drive);
  places = arrangement.places;
  const moves = [...now.keys()].filter(path => {
    const there = remote.get(path), want = places.get(path);
    return there && want && base[path] && (there.legacy || there.name !== want.name || there.parent !== want.parent);
  });
  let arranged = 0;
  progress(0, moves.length);
  await pool(moves, parallel, async path => {
    const there = /** @type {any} */ (remote.get(path)), want = /** @type {any} */ (places.get(path));
    try {
      if (await drive.place(there.id, {...want, from: there.parent, root: layout.root, path})) {
        Object.assign(there, want, {legacy: false});
        summary.arranged++;
      }
    } catch (error) {
      if (error.retry) throw error;
      log('Could not rename ' + path + ' in Drive: ' + error.message);
    }
    progress(++arranged, moves.length);
  });
  // Folders nothing lives in any more go to Drive's trash, where they stay recoverable.
  for (const [name, id] of layout.folders) {
    if (arrangement.wanted.has(id)) continue;
    await drive.retire(id).catch(error => { if (error.retry) throw error; });
    layout.folders.delete(name);
  }
  if (![...remote.values()].some(file => file.legacy)) {
    for (const id of Object.values(layout.legacy)) await drive.retire(id).catch(error => { if (error.retry) throw error; });
  }
  // What the Plain Notes folder in Drive holds, for the sync window.
  const driveUsage = {files: remote.size, bytes: [...remote.values()].reduce((sum, file) => sum + (file.size || 0), 0)};
  await store.saveState({...state, base, device, driveUsage, lastSync: new Date().toISOString()});
  return summary;
}

async function pool(items, size, work) {
  let next = 0;
  const worker = async () => { while (next < items.length) await work(items[next++]); };
  await Promise.all(Array.from({length: Math.max(1, Math.min(size, items.length))}, worker));
}

// What a note says about where it belongs, cached by content hash so later syncs only
// read notes that changed.
const described = new Map();
async function describe(store, path, hash) {
  const cached = described.get(hash);
  if (cached) return cached;
  const bytes = await store.read(path);
  let info = null;
  try {
    const text = new TextDecoder().decode(bytes || new Uint8Array());
    if (path.startsWith('folders/')) info = {folder: String(JSON.parse(text).name || '').slice(0, 240)};
    else {
      const note = decode(text, '', '');
      info = {title: note.title, folder: note.folder, deleted: note.deleted, attachments: note.attachments};
    }
  } catch { info = null; }
  if (described.size > 50_000) described.clear();
  described.set(hash, info);
  return info;
}

/** A file name that works in Drive, on Windows, macOS and phones. */
export function readableName(text, fallback = 'Untitled') {
  const clean = String(text || '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '');
  return clean || fallback;
}

/**
 * Where each vault path belongs in Drive: {name, parent}. Names are unique within a folder.
 * @param {SyncStore} store @param {Map<string, string>} local
 * @param {import('./drive-client.mjs').Layout} layout
 * @param {ReturnType<typeof import('./drive-client.mjs').driveClient>} drive
 */
async function plan(store, local, layout, drive) {
  /** @type {Map<string, {name: string, parent: string}>} */
  const places = new Map();
  /** @type {Set<string>} Drive folders in use */
  const wanted = new Set();
  const info = new Map();
  for (const [path, hash] of local) {
    if (syncable(path) && !path.startsWith('files/')) info.set(path, await describe(store, path, hash));
  }
  const attachmentNames = new Map();
  for (const path of [...info.keys()].sort()) {
    for (const file of info.get(path)?.attachments || []) if (!attachmentNames.has(file.hash)) attachmentNames.set(file.hash, file.name);
  }
  for (const path of local.keys()) {
    if (!syncable(path)) continue;
    const base = path.slice(path.indexOf('/') + 1);
    if (path.startsWith('files/')) {
      places.set(path, {name: readableName(attachmentNames.get(base), base.slice(0, 12)), parent: layout.places.attachments});
    } else if (path.startsWith('folders/')) {
      // An empty Plain Notes folder still shows as a folder in Drive.
      const folder = info.get(path)?.folder;
      if (folder) wanted.add(await drive.folder(layout, folder));
      places.set(path, {name: base, parent: layout.places.data});
    } else {
      const note = info.get(path);
      const copy = base.match(/ \((conflict[^)]*)\)\.md$/)?.[1];
      const name = readableName(note?.title) + (copy ? ' (' + readableName(copy, 'conflict') + ')' : '') + '.md';
      const parent = note?.deleted ? layout.places.trash : note?.folder ? await drive.folder(layout, note.folder) : layout.root;
      places.set(path, {name, parent});
    }
  }
  // Two notes with the same title in one folder: "Title.md", "Title (2).md", …
  const taken = new Map();
  for (const path of [...places.keys()].sort()) {
    const place = /** @type {{name: string, parent: string}} */ (places.get(path));
    const names = taken.get(place.parent) || new Set();
    taken.set(place.parent, names);
    const dot = place.name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [place.name.slice(0, dot), place.name.slice(dot)] : [place.name, ''];
    let name = place.name;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = stem + ' (' + n + ')' + ext;
    names.add(name.toLowerCase());
    place.name = name;
    wanted.add(place.parent);
  }
  return {places, wanted};
}
