// Two-way file sync between a device's vault and the user's Google Drive.
//
// Each device keeps its notes, and a per-device "base" records, for every path, the local
// hash and the Drive MD5 seen at the last successful sync, so the engine can tell who
// changed what:
//   only this device changed  -> upload        only Drive changed  -> download
//   both changed              -> keep this device's version and save Drive's as a
//                                read-only conflict copy, never lose either
//   deleted on one side, unchanged on the other -> delete on the other side (in Drive: to
//                                Drive's trash, restorable there for 30 days)
//   deleted on one side, changed on the other   -> keep the changed version
// Attachments are content-addressed (files/<sha256>) and therefore never conflict. A device
// can keep an attachment as a placeholder: it stays in Drive and is downloaded when opened.
//
// The first sync lists the whole Plain Notes folder in Drive. After that the engine reads
// only Drive's change log since the last sync, compares hashes it already has, and touches
// only files that changed: an unchanged vault costs one small request per sync.
//
// In Drive, files are laid out for people to read (see drive-client.mjs): notes are named
// after their title inside a folder named after their Plain Notes folder, attachments keep
// their names. Files that were uploaded or changed are renamed and moved to match, and
// files from the old layout are moved into the readable one.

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
 *   read(path: string): Promise<Uint8Array | null>, // null for a placeholder
 *   write(path: string, bytes: Uint8Array): Promise<void>,
 *   remove(path: string): Promise<void>,
 *   loadState(): Promise<any>, saveState(state: any): Promise<void>,
 *   placeholder?(path: string, size: number): Promise<void>, // keep an attachment in Drive only
 *   stubs?(): Promise<string[]>,                    // attachments that are placeholders
 *   attachmentName?(hash: string): string,          // the name notes use for an attachment
 * }} SyncStore
 * @typedef {import('./drive-client.mjs').RemoteFile} RemoteFile
 */

/** Name of the conflict copy kept for the version that lost. */
function conflictPath(path, label = 'conflict', when = new Date()) {
  const stamp = when.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return path.replace(/\.md$/, '') + ' (' + label + ' ' + stamp + ').md';
}

/** A file name that works in Drive, on Windows, macOS and phones. */
export function readableName(text, fallback = 'Untitled') {
  const clean = String(text || '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '');
  return clean || fallback;
}

const layoutToState = layout => ({...layout, folders: Object.fromEntries(layout.folders)});
const layoutFromState = saved => ({...saved, folders: new Map(Object.entries(saved.folders || {}))});

/**
 * Run one sync pass.
 * @param {SyncStore} store
 * @param {ReturnType<typeof import('./drive-client.mjs').driveClient>} drive
 * @param {{device?: string, log?: (message: string) => void, progress?: (done: number, total: number, parts?: {notes: {done: number, total: number}, files: {done: number, total: number}, comparing?: boolean}) => void,
 *   parallel?: number, keepAttachments?: boolean, full?: boolean}} [options]
 *   keepAttachments: download every attachment instead of leaving placeholders
 */
export async function syncOnce(store, drive, options = {}) {
  const {device = 'device', log = () => {}, progress = () => {}, parallel = 6, keepAttachments = false, full = false} = options;
  const state = (await store.loadState()) || {};
  /** @type {Record<string, {local: string, md5: string, id: string, folder?: string}>} */
  let base = state.base || {};
  /** @type {import('./drive-client.mjs').Layout} */
  let layout;
  /** @type {Map<string, RemoteFile>} */
  let remote;
  let token = '';
  let changed = false;
  const incremental = !full && state.pageToken && state.remote && state.layout && state.root === state.layout.root;
  if (incremental) {
    layout = layoutFromState(state.layout);
    remote = new Map(Object.entries(state.remote));
    let delta;
    try { delta = await drive.changes(state.pageToken); }
    catch (error) {
      if (!error.restart) throw error;
      return syncOnce(store, drive, {...options, full: true});
    }
    const pathById = new Map([...remote].map(([path, file]) => [file.id, path]));
    const system = new Set([layout.root, ...Object.values(layout.places)]);
    for (const change of delta.changes) {
      // The Plain Notes folder or one of its system folders was removed: list everything again.
      if (system.has(change.fileId) && (change.removed || change.file?.trashed)) return syncOnce(store, drive, {...options, full: true});
      const known = pathById.get(change.fileId);
      const synced = change.removed ? null : drive.synced(change.file, layout.root, syncable);
      if (known && (!synced || synced.path !== known)) { remote.delete(known); pathById.delete(change.fileId); }
      if (synced) {
        const other = remote.get(synced.path);
        // Two uploads of the same path from different devices: keep one, remove the duplicate.
        if (other && other.id !== synced.entry.id) { await drive.trash(synced.entry.id).catch(() => {}); continue; }
        remote.set(synced.path, synced.entry);
        pathById.set(synced.entry.id, synced.path);
      }
      const folder = change.removed ? null : drive.folderOf(change.file, layout.root);
      if (folder && !layout.folders.has(folder)) layout.folders.set(folder, change.fileId);
      for (const [name, id] of layout.folders) if (id === change.fileId && (change.removed || change.file?.trashed)) layout.folders.delete(name);
    }
    token = delta.token;
    changed = delta.changes.length > 0;
  } else {
    // Read the change log position first, so nothing that happens while listing is missed.
    token = await drive.startPageToken();
    // A device that synced before and finds no Plain Notes folder: it was deleted (Delete synced
    // notes on another device, or in Drive). Do not make a new one from this device's notes;
    // sync stops here until the person connects again.
    const opened = await drive.open({create: !state.root});
    if (!opened) throw Object.assign(new Error('The Plain Notes folder in Google Drive was deleted, so sync is off on this device. Connect again to put this device\'s notes back in Drive.'), {vaultGone: true});
    layout = opened;
    // Another Plain Notes folder than last time: start again from the local copy.
    if (state.root && state.root !== layout.root) base = {};
    remote = await drive.files(layout, syncable);
    changed = true;
  }
  delete state.folders;
  const local = await store.list();
  const summary = {uploaded: 0, downloaded: 0, deletedHere: 0, deletedThere: 0, conflicts: 0, arranged: 0};
  /** Paths whose contents or place may have changed in this pass. */
  const touched = new Set();
  /** Names given to files in this pass, by path. @type {Map<string, {name: string, parent: string}>} */
  const claimed = new Map();

  // Only paths where something differs from the last sync need any work.
  const needsWork = path => {
    const here = local.get(path), there = remote.get(path), known = base[path];
    if (here && there) {
      if (!known) return true;
      if (path.startsWith('files/')) return false;
      return here !== known.local || there.md5 !== known.md5;
    }
    return Boolean(here || there || known);
  };
  // Placeholders for attachments that are in neither this device nor Drive (they were only in a
  // Drive copy that was deleted, before this device ever opened them) cannot be uploaded: they
  // are counted apart instead of passing as sent. A placeholder Drive had before is left to the
  // usual rules, so a deletion in Drive still reaches this device.
  const unavailable = new Set(store.stubs ? (await store.stubs()).filter(path => !remote.has(path) && !base[path]) : []);
  if (unavailable.size) summary.unavailable = unavailable.size;
  const paths = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])].filter(syncable)
    .filter(path => !unavailable.has(path))
    .filter(path => !incremental || needsWork(path) || remote.get(path)?.legacy)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  // Deletions run last and notes before attachments, so a note never points at a missing file.
  const deletions = [];

  async function upload(path, id) {
    const bytes = await store.read(path);
    // Nothing to send: an attachment kept in the notes folder while the browser has no
    // permission to read it. Counted, so the person is told; it goes with a later sync.
    if (!bytes) { if (path.startsWith('files/')) summary.notUploaded = (summary.notUploaded || 0) + 1; return; }
    let result = id ? await drive.upload({bytes, id}) : null;
    // A new file, or the remote copy vanished between listing and upload: create it at its place.
    if (!result) {
      const place = await placeOf(path, bytes);
      result = await drive.upload({bytes, root: layout.root, path, ...place});
      if (result) remote.set(path, {id: result.id, md5: result.md5, size: bytes.length, ...place, legacy: false});
    } else {
      const known = remote.get(path);
      if (known) Object.assign(known, {md5: result.md5, size: bytes.length});
    }
    if (!result) return;
    base[path] = {...base[path], local: sha256Hex(bytes), md5: result.md5, id: result.id};
    touched.add(path);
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
  async function fetchInto(path, file) {
    // Attachments from other devices stay in Drive until opened, unless this device keeps them all.
    if (path.startsWith('files/') && store.placeholder && !keepAttachments) {
      await store.placeholder(path, file.size);
      base[path] = {local: path.slice(6), md5: file.md5, id: file.id};
      return true;
    }
    const bytes = await download(path, file);
    if (!bytes) return false;
    await store.write(path, bytes);
    base[path] = {...base[path], local: sha256Hex(bytes), md5: file.md5, id: file.id};
    touched.add(path);
    summary.downloaded++;
    return true;
  }

  // A large first sync takes a while: work on a few files at once, report progress, and
  // save what is done now and then so an interruption does not start over.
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
  // Notes and attachments counted apart too, so the numbers match those in Settings.
  const kindOf = path => path.startsWith('files/') ? 'files' : path.startsWith('folders/') ? '' : 'notes';
  const parts = {notes: {done: 0, total: 0}, files: {done: 0, total: 0}};
  for (const path of paths) if (kindOf(path)) parts[kindOf(path)].total++;
  // A full pass over a device that already has notes (connecting again, or the change log
  // expired) mostly compares: say so, rather than suggest everything is being transferred.
  const comparing = !incremental && local.size > 0 && remote.size > 0;
  const report = () => progress(done, total, {notes: {...parts.notes}, files: {...parts.files}, ...(comparing ? {comparing} : {})});
  if (total) report();
  async function inParallel(items, work) {
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const item = items[next++];
        await work(item);
        done++;
        if (kindOf(item) && parts[kindOf(item)].done < parts[kindOf(item)].total) parts[kindOf(item)].done++;
        report();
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
      if (there?.legacy) touched.add(path);
      if (here && there) {
        if (path.startsWith('files/')) { base[path] = {...known, local: here, md5: there.md5, id: there.id}; touched.add(path); return; }
        const changedHere = !known || here !== known.local;
        const changedThere = !known || there.md5 !== known.md5;
        if (!changedHere && !changedThere) { if (!known?.folder && path.startsWith('folders/')) touched.add(path); return; }
        if (changedHere && !changedThere) { await upload(path, there.id); return; }
        const bytes = await download(path, there);
        if (!bytes) return;
        const theirs = sha256Hex(bytes);
        if (theirs === here) { base[path] = {...known, local: here, md5: there.md5, id: there.id}; touched.add(path); return; }
        if (!changedHere) {
          await store.write(path, bytes);
          base[path] = {...known, local: theirs, md5: there.md5, id: there.id};
          touched.add(path);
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
        else await fetchInto(path, there);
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
  // Safety: Drive missing many files that are still here (its copy being deleted, or a folder
  // emptied by mistake) must never empty this device. Upload them again instead of deleting.
  const goneThere = deletions.filter(([side]) => side === 'local');
  const notesHere = [...local.keys()].filter(path => path.startsWith('notes/')).length;
  const notesGone = goneThere.filter(([, path]) => path.startsWith('notes/')).length;
  if (goneThere.length > 20 && (notesGone > notesHere * 0.25 || goneThere.length > local.size * 0.25)) {
    deletions.splice(0, deletions.length, ...deletions.filter(([side]) => side !== 'local'));
    for (const [, path] of goneThere) delete base[path];
    await inParallel(goneThere.map(([, path]) => path), async path => {
      try { await upload(path); } catch (error) { if (error.retry) throw error; log('Could not upload ' + path + ': ' + error.message); }
    });
    summary.restoredThere = goneThere.length;
    log('Google Drive no longer had ' + goneThere.length + ' files that are still on this device. They were not deleted here; they were put back in Drive.');
  }
  await saving;
  for (const [side, path, id] of deletions) {
    try {
      if (side === 'local') { await store.remove(path); summary.deletedHere++; }
      // Deletions go to Drive's trash, where they can be restored for 30 days.
      else { await drive.trash(id); summary.deletedThere++; }
      delete base[path];
      remote.delete(path);
      changed = true;
    } catch (error) {
      if (error.retry) throw error;
      log('Could not delete ' + path + ': ' + error.message);
    }
  }

  // This device keeps every attachment: download placeholders a batch at a time.
  if (keepAttachments && store.stubs) {
    const all = (await store.stubs()).filter(path => remote.get(path));
    const waiting = all.slice(0, 200);
    // More than one batch: the caller syncs again right away instead of at the next interval.
    if (all.length > waiting.length) summary.attachmentsWaiting = all.length - waiting.length;
    await pool(waiting, parallel, async path => {
      try {
        const bytes = await download(path, /** @type {RemoteFile} */ (remote.get(path)));
        if (bytes) { await store.write(path, bytes); summary.downloaded++; }
      } catch (error) {
        if (error.retry) throw error;
        log('Could not download ' + path + ': ' + error.message);
      }
    });
  }

  // Names and places in Drive follow the notes that changed: title, folder, Trash, attachment
  // names. A full sync checks every file; notes first, so attachments can take their names.
  const present = await store.list();
  if (!incremental) for (const path of present.keys()) if (remote.has(path) && syncable(path)) touched.add(path);
  const moves = [];
  for (const path of [...touched].sort((a, b) => order(b) - order(a))) {
    const there = remote.get(path);
    if (!there || !base[path] || !present.has(path)) continue;
    const want = await placeOf(path);
    if (!want) continue;
    if (path.startsWith('folders/')) base[path].folder = want.folder;
    if (there.legacy || there.name !== want.name || there.parent !== want.parent) moves.push([path, want]);
  }
  let arranged = 0;
  if (moves.length) progress(0, moves.length);
  await pool(moves, parallel, async ([path, want]) => {
    const there = /** @type {RemoteFile} */ (remote.get(path));
    try {
      if (await drive.place(there.id, {name: want.name, parent: want.parent, from: there.parent, root: layout.root, path})) {
        Object.assign(there, {name: want.name, parent: want.parent, legacy: false});
        summary.arranged++;
      }
    } catch (error) {
      if (error.retry) throw error;
      log('Could not rename ' + path + ' in Drive: ' + error.message);
    }
    progress(++arranged, moves.length);
  });

  // Folders nothing lives in any more go to Drive's trash, where they stay recoverable.
  if (touched.size || summary.deletedThere || summary.deletedHere || !incremental) {
    const used = new Set([...remote.values()].map(file => file.parent));
    const markers = new Set(Object.values(base).map(entry => entry.folder).filter(Boolean));
    for (const [name, id] of layout.folders) {
      if (used.has(id) || markers.has(name)) continue;
      await drive.retire(id).catch(error => { if (error.retry) throw error; });
      layout.folders.delete(name);
    }
    if (!incremental && ![...remote.values()].some(file => file.legacy)) {
      for (const id of Object.values(layout.legacy)) await drive.retire(id).catch(error => { if (error.retry) throw error; });
      layout.legacy = {};
    }
  }

  // Nothing changed on either side: keep the saved state as it is.
  const work = changed || touched.size || paths.length;
  if (!work && incremental) return summary;
  const driveUsage = {files: remote.size, bytes: [...remote.values()].reduce((sum, file) => sum + (file.size || 0), 0)};
  await store.saveState({...state, base, device, driveUsage, root: layout.root, layout: layoutToState(layout),
    remote: Object.fromEntries(remote), pageToken: token, lastSync: new Date().toISOString()});
  return summary;

  /**
   * Where a path belongs in Drive: {name, parent}, unique among the files already there.
   * @param {string} path @param {Uint8Array} [bytes]
   */
  async function placeOf(path, bytes) {
    const tail = path.slice(path.indexOf('/') + 1);
    /** @type {{name: string, parent: string, folder?: string}} */
    let place;
    if (path.startsWith('files/')) {
      const name = store.attachmentName?.(tail) || nameFromTouchedNotes(tail) || remote.get(path)?.name;
      place = {name: readableName(name, tail.slice(0, 12)), parent: layout.places.attachments};
    } else {
      const info = describe(path, bytes || await store.read(path));
      if (path.startsWith('folders/')) {
        if (info?.folder) await drive.folder(layout, info.folder);
        place = {name: tail, parent: layout.places.data, folder: info?.folder || ''};
      } else {
        const copy = tail.match(/ \((conflict[^)]*)\)\.md$/)?.[1];
        const name = readableName(info?.title) + (copy ? ' (' + readableName(copy, 'conflict') + ')' : '') + '.md';
        const parent = info?.deleted ? layout.places.trash : info?.folder ? await drive.folder(layout, info.folder) : layout.root;
        place = {name, parent};
      }
    }
    // Two files with the same name in one folder: "Title.md", "Title (2).md", … Names chosen
    // in this pass count too, so files placed at the same time never pick the same name.
    const taken = new Set();
    for (const [other, file] of remote) {
      const where = claimed.get(other) || file;
      if (other !== path && where.parent === place.parent) taken.add(where.name.toLowerCase());
    }
    for (const [other, where] of claimed) if (other !== path && !remote.has(other) && where.parent === place.parent) taken.add(where.name.toLowerCase());
    const current = remote.get(path);
    let name = place.name;
    if (current && current.parent === place.parent && current.name.toLowerCase() !== place.name.toLowerCase()
        && current.name.replace(/ \(\d+\)(\.[^.]*)?$/, '$1').toLowerCase() === place.name.toLowerCase() && !taken.has(current.name.toLowerCase())) {
      // Keep an existing "Title (2).md" while the title is unchanged, so names stay stable.
      name = current.name;
    } else {
      const dot = place.name.lastIndexOf('.');
      const [stem, ext] = dot > 0 ? [place.name.slice(0, dot), place.name.slice(dot)] : [place.name, ''];
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = stem + ' (' + n + ')' + ext;
    }
    claimed.set(path, {name, parent: place.parent});
    return {...place, name};
  }
  function nameFromTouchedNotes(hash) {
    for (const path of touched) {
      const info = describedNotes.get(path);
      const file = info?.attachments?.find(item => item.hash === hash);
      if (file) return file.name;
    }
    return '';
  }
}
const describedNotes = new Map();
/** What a note or folder marker says about where it belongs. */
function describe(path, bytes) {
  try {
    const text = new TextDecoder().decode(bytes || new Uint8Array());
    if (path.startsWith('folders/')) return {folder: String(JSON.parse(text).name || '').slice(0, 240)};
    const note = decode(text, '', '');
    const info = {title: note.title, folder: note.folder, deleted: note.deleted, attachments: note.attachments};
    if (describedNotes.size > 2000) describedNotes.clear();
    describedNotes.set(path, info);
    return info;
  } catch { return null; }
}

async function pool(items, size, work) {
  let next = 0;
  const worker = async () => { while (next < items.length) await work(items[next++]); };
  await Promise.all(Array.from({length: Math.max(1, Math.min(size, items.length))}, worker));
}
