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

import { sha256Hex } from './note-format.mjs';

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
  /** @type {Record<string, {local: string, md5: string, id: string}>} */
  const base = state.base || {};
  if (!state.folders) Object.assign(state, await drive.open());
  const local = await store.list();
  let remote;
  try {
    remote = await drive.files(state.folders);
  } catch (error) {
    // The vault folder may have been deleted in Drive: start again from the local copy.
    if (error.status !== 404) throw error;
    Object.assign(state, await drive.open(), {base: {}});
    remote = await drive.files(state.folders);
  }
  const summary = {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0};
  const paths = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])].filter(syncable)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  // Deletions run last and notes before attachments, so a note never points at a missing file.
  const deletions = [];
  const folderOf = path => state.folders[path.slice(0, path.indexOf('/'))];
  const nameOf = path => path.slice(path.indexOf('/') + 1);

  async function upload(path, id) {
    const bytes = await store.read(path);
    if (!bytes) return;
    let result = await drive.upload({parent: folderOf(path), name: nameOf(path), bytes, id});
    // The remote copy vanished between listing and upload: create it again.
    if (!result && id) result = await drive.upload({parent: folderOf(path), name: nameOf(path), bytes});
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
    } catch (error) {
      if (error.retry) throw error;
      log('Could not delete ' + path + ': ' + error.message);
    }
  }
  await store.saveState({...state, base, device, lastSync: new Date().toISOString()});
  return summary;
}
