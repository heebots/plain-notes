// Notes saved as ordinary files in a folder on the user's computer.
//
// The folder holds the same readable layout as Google Drive:
//   <Title>.md, <Folder>/<Title>.md   notes (Markdown; the first line keeps the note's details)
//   Trash/<Title>.md                  notes in Plain Notes' Trash
//   Attachments/<name>                attachments under their own names
// The browser keeps a working copy of the notes' text for speed and search; attachments live
// only in the folder (their records in the browser become placeholders that read from it).
// Every change in Plain Notes is written to the folder; changes made to the files outside
// Plain Notes are not read back, except when the folder is used to bring notes back after the
// browser's data was cleared.

import { decode, sha256Hex, uuid, header } from './note-format.mjs';
import { readableName } from './sync-core.mjs';

/** Attachment hash -> the name the first note using it gives it. */
export function attachmentNames(vault) {
  const names = new Map();
  for (const note of vault.notes.values()) for (const file of note.attachments || []) if (!names.has(file.hash)) names.set(file.hash, file.name);
  return names;
}

const SYSTEM = new Set(['attachments', 'trash']);
/** Files written to the folder at the same time. */
const WRITERS = 6;
const textDecoder = new TextDecoder();

/** A folder name for a Plain Notes folder that never clashes with Attachments or Trash. */
const folderDirectory = name => {
  const clean = readableName(name, 'Folder');
  return SYSTEM.has(clean.toLowerCase()) ? clean + ' (folder)' : clean;
};

async function digest(bytes) {
  if (globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Hex(bytes);
}

/**
 * @param {any} raw the storage's own methods (get, info, index, putStub, put, syncEntries,
 *   writeSyncEntries), not the wrapped ones, so writing to the folder does not loop
 * @param {{notes: Map<string, any>, load: (path: string, bytes: Uint8Array) => void}} vault
 */
export function folderMirror(raw, vault) {
  /** @type {ReturnType<typeof import('./folder-store.mjs').folderStore> | null} */
  let folder = null;
  let ready = false;
  /** vault path -> {rel, hash} @type {Map<string, {rel: string, hash: string}>} */
  const index = new Map();
  let loaded = false;
  const pending = new Set();
  let timer = 0;
  let work = Promise.resolve();
  const changes = [];
  /** Attachments no note names yet (sync brings files before notes): written once one does. */
  const unnamed = new Set();

  /** Folder paths Plain Notes' own files use, to tell them from the person's files quickly. */
  const used = new Set();
  /** The same paths in lower case, with how many entries use each: names are unique ignoring case. */
  const lower = new Map();
  const count = (rel, by) => { const key = rel.toLowerCase(), n = (lower.get(key) || 0) + by; if (n > 0) lower.set(key, n); else lower.delete(key); };
  async function loadIndex() {
    if (loaded) return;
    for (const [key, value] of await raw.syncEntries('f:')) { index.set(key.slice(2), value); used.add(value.rel); count(value.rel, 1); }
    loaded = true;
  }
  const remember = (path, value) => {
    const old = index.get(path);
    if (old) { used.delete(old.rel); count(old.rel, -1); }
    if (value) { index.set(path, value); used.add(value.rel); count(value.rel, 1); } else index.delete(path);
    changes.push(['f:' + path, value]);
  };
  async function saveIndex() {
    if (!changes.length) return;
    const batch = changes.splice(0);
    await raw.writeSyncEntries(batch.filter(([, value]) => value), batch.filter(([, value]) => !value).map(([key]) => key));
  }
  /** Attachment names from the notes: one table, rebuilt when an attachment is not in it yet. */
  let names = new Map();
  function attachmentName(hash) {
    if (!names.has(hash)) names = attachmentNames(vault);
    return names.get(hash) || '';
  }
  /** Where a vault path belongs in the folder, unique among the files already there. */
  function place(path, bytes) {
    let rel;
    if (path.startsWith('files/')) {
      rel = 'Attachments/' + readableName(attachmentName(path.slice(6)), path.slice(6, 18));
    } else {
      let note = null;
      try { note = decode(textDecoder.decode(bytes), '', ''); } catch { /* Damaged note: keep a plain name. */ }
      const copy = path.match(/ \((conflict[^)]*)\)\.md$/)?.[1];
      const name = readableName(note?.title) + (copy ? ' (' + readableName(copy, 'conflict') + ')' : '') + '.md';
      rel = (note?.deleted ? 'Trash/' : note?.folder ? folderDirectory(note.folder) + '/' : '') + name;
    }
    const current = index.get(path);
    // Taken by another entry (this path's own name does not count).
    const taken = {has: name => (lower.get(name) || 0) - (current && current.rel.toLowerCase() === name ? 1 : 0) > 0};
    if (current && current.rel.replace(/ \(\d+\)(\.[^./]*)?$/, '$1').toLowerCase() === rel.toLowerCase() && !taken.has(current.rel.toLowerCase())) return current.rel;
    const dot = rel.lastIndexOf('.');
    const slash = rel.lastIndexOf('/');
    const [stem, ext] = dot > slash + 1 ? [rel.slice(0, dot), rel.slice(dot)] : [rel, ''];
    let unique = rel;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = stem + ' (' + n + ')' + ext;
    return unique;
  }

  /** Choosing a file name and claiming it happen one at a time, so two notes with the same
   * title never take the same name; the writing itself runs several at once. */
  let naming = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  const oneAtATime = fn => { const result = naming.then(fn); naming = result.then(() => {}, () => {}); return result; };
  /** A folder left empty by a note that moved or was deleted goes too (unless a Plain Notes folder
   * keeps it, or the person put other files there). */
  async function tidy(rel) {
    const dir = rel.endsWith('/') ? rel.slice(0, -1) : rel.slice(0, rel.lastIndexOf('/'));
    if (!dir || SYSTEM.has(dir.toLowerCase()) || used.has(dir + '/')) return;
    if ([...used].some(other => other.startsWith(dir + '/'))) return;
    await /** @type {any} */ (folder).removeDirectory(dir);
  }
  async function mirror(path) {
    if (!(path.startsWith('notes/') || path.startsWith('files/') || path.startsWith('folders/'))) return;
    const info = await raw.info(path);
    const entry = index.get(path);
    if (!info) {
      // Removed in Plain Notes (or by sync): remove the file too, and a folder left empty.
      if (entry) {
        remember(path, null);
        if (!entry.rel.endsWith('/')) await /** @type {any} */ (folder).remove(entry.rel);
        await tidy(entry.rel);
      }
      return;
    }
    if (entry && entry.hash === info.hash) return;
    const record = await raw.get(path);
    if (path.startsWith('folders/')) {
      try {
        const name = JSON.parse(textDecoder.decode(record?.bytes || new Uint8Array())).name;
        const rel = folderDirectory(name) + '/';
        await /** @type {any} */ (folder).makeDirectory(rel);
        remember(path, {rel, hash: info.hash});
      } catch { /* Damaged folder record. */ }
      return;
    }
    const bytes = record?.bytes;
    // An attachment that is only in Google Drive has no bytes here yet: it arrives later.
    if (!bytes) return;
    // No note names this attachment yet: wait, so it is not saved under its hash.
    if (path.startsWith('files/') && !attachmentName(path.slice(6))) { unnamed.add(path); return; }
    const rel = await oneAtATime(async () => {
      let rel = place(path, bytes);
      // Never overwrite a file that is already in the folder but not Plain Notes' own.
      if (!entry || entry.rel !== rel) {
        const dot = rel.lastIndexOf('.'), slash = rel.lastIndexOf('/');
        const [stem, ext] = dot > slash + 1 ? [rel.slice(0, dot), rel.slice(dot)] : [rel, ''];
        for (let n = 2; await /** @type {any} */ (folder).exists(rel) && !used.has(rel); n++) rel = stem + ' (' + n + ')' + ext;
      }
      remember(path, {rel, hash: info.hash});
      return rel;
    });
    try {
      await /** @type {any} */ (folder).write(rel, bytes);
    } catch (error) {
      remember(path, entry || null);
      throw error;
    }
    if (entry && entry.rel !== rel) { await /** @type {any} */ (folder).remove(entry.rel); await tidy(entry.rel); }
    // Attachments are kept only in the folder from now on.
    if (path.startsWith('files/')) await raw.putStub(path, bytes.length, {folder: true});
    // A note now names attachments that were waiting: write them too.
    else if (path.startsWith('notes/') && unnamed.size) {
      for (const hash of [...unnamed].map(other => other.slice(6))) {
        if (attachmentName(hash)) { unnamed.delete('files/' + hash); pending.add('files/' + hash); }
      }
      if (pending.size) schedule();
    }
  }

  /** Where long folder work reports how far it has come: (done, total). */
  let report = (done, total) => {};
  async function runPending() {
    if (!ready || !folder) return;
    await loadIndex();
    // Notes and folders before attachments, so attachments find their names; several files are
    // written at once (one at a time made writing a large collection take many minutes).
    const paths = [...pending].sort((a, b) => Number(a.startsWith('files/')) - Number(b.startsWith('files/')));
    pending.clear();
    let done = 0, next = 0;
    await Promise.all(Array.from({length: Math.min(WRITERS, paths.length)}, async () => {
      while (next < paths.length) {
        const path = paths[next++];
        try { await mirror(path); } catch (error) { console.warn('Plain Notes could not save to the folder:', path, error); pending.add(path); }
        if (paths.length > 20) report(++done, paths.length);
      }
    }));
    await saveIndex();
  }
  const schedule = () => {
    clearTimeout(timer);
    timer = /** @type {any} */ (setTimeout(() => { work = work.then(runPending); }, 300));
  };

  return {
    /** Whether files are being written right now (permission granted). */
    get ready() { return ready; },
    get name() { return folder?.name || ''; },
    get chosen() { return Boolean(folder); },
    /** @param {ReturnType<typeof import('./folder-store.mjs').folderStore> | null} store */
    async use(store) {
      folder = store;
      ready = Boolean(store) && (await store?.permission(false)) === 'granted';
      return ready;
    },
    async allow() {
      if (!folder) return false;
      ready = (await folder.permission(true)) === 'granted';
      if (ready) await this.reconcile();
      return ready;
    },
    /** A path changed in the browser's storage. */
    queue(path) {
      if (!folder) return;
      pending.add(path);
      schedule();
    },
    /** Wait for everything queued to be written. */
    async settle() { clearTimeout(timer); work = work.then(runPending); await work; },
    /** Bring the folder in line with everything stored: after choosing it or allowing access again. */
    /** Have long work (writing everything, moving, stopping) report its progress. */
    onProgress(callback) { report = callback || ((done, total) => {}); },
    async reconcile() {
      if (!ready) return;
      await loadIndex();
      const stored = await raw.index();
      for (const path of stored.keys()) pending.add(path);
      for (const path of index.keys()) if (!stored.has(path)) pending.add(path);
      await this.settle();
    },
    /** Read an attachment kept only in the folder. */
    async read(path) {
      if (!ready || !folder) return null;
      await loadIndex();
      const entry = index.get(path);
      return entry && !entry.rel.endsWith('/') ? folder.read(entry.rel) : null;
    },
    /** Plain Notes files in the folder that are not in this browser: after the browser's data was cleared. */
    async restorable() {
      if (!ready || !folder) return 0;
      let count = 0;
      for await (const [rel, handle] of folder.walk()) {
        if (!rel.endsWith('.md') || rel.startsWith('Attachments/')) continue;
        const id = await noteId(handle);
        if (id && !vault.notes.has(id)) count++;
      }
      return count;
    },
    /** Bring notes and their attachments back from the folder. */
    /**
     * Take back the files Plain Notes already wrote in a folder chosen again (after Stop using
     * the folder, or on another browser): a note file with the same note id, and an attachment
     * with the same contents, become Plain Notes' own again and are updated in place, instead of
     * being treated as the person's files and written a second time as "Title (2).md".
     * @returns {Promise<number>} files taken back
     */
    async adopt() {
      if (!ready || !folder) return 0;
      await loadIndex();
      let adopted = 0;
      const attachmentNames = new Set([...vault.notes.values()].flatMap(note => (note.attachments || []).map(file => readableName(file.name, ''))));
      for await (const [rel, handle] of folder.walk()) {
        if (used.has(rel)) continue;
        if (rel.startsWith('Attachments/')) {
          // Only files named like an attachment are read and compared.
          const name = rel.slice('Attachments/'.length).replace(/ \(\d+\)(?=\.[^.]*$|$)/, '');
          if (!attachmentNames.has(name)) continue;
          const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
          const hash = await digest(bytes);
          const path = 'files/' + hash;
          const info = await raw.info(path);
          if (!info || index.has(path)) continue;
          remember(path, {rel, hash: info.hash});
          // The folder has it: the browser's copy is no longer needed.
          if (!info.stub) await raw.putStub(path, bytes.length, {folder: true});
          adopted++;
          continue;
        }
        if (!rel.endsWith('.md')) continue;
        const id = await noteId(handle);
        const path = 'notes/' + id + '.md';
        if (!id || !vault.notes.has(id) || index.has(path)) continue;
        // Unchanged files stay as they are; a different one is rewritten in its place.
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        remember(path, {rel, hash: sha256Hex(bytes)});
        adopted++;
      }
      await saveIndex();
      return adopted;
    },
    async restore() {
      if (!ready || !folder) return 0;
      await loadIndex();
      let restored = 0;
      const attachments = [];
      for await (const [rel, handle] of folder.walk()) {
        if (rel.startsWith('Attachments/')) { attachments.push([rel, handle]); continue; }
        if (!rel.endsWith('.md')) continue;
        const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
        const id = noteIdFrom(bytes);
        if (!id || vault.notes.has(id)) continue;
        const path = 'notes/' + id + '.md';
        await raw.put(path, bytes);
        vault.load(path, bytes);
        remember(path, {rel, hash: sha256Hex(bytes)});
        restored++;
      }
      // Attachments the restored notes use come back as placeholders that read from the folder.
      const wanted = new Set([...vault.notes.values()].flatMap(note => (note.attachments || []).map(file => file.hash)));
      for (const [rel, handle] of attachments) {
        const file = await handle.getFile();
        const hash = await digest(new Uint8Array(await file.arrayBuffer()));
        const path = 'files/' + hash;
        if (!wanted.has(hash) || await raw.info(path)) continue;
        await raw.putStub(path, file.size, {folder: true});
        remember(path, {rel, hash});
      }
      await saveIndex();
      return restored;
    },
    /** Folders in the chosen folder, to recreate empty Plain Notes folders after a restore. */
    async folderNames() {
      if (!ready || !folder) return [];
      return (await folder.topFolders()).filter(name => !SYSTEM.has(name.toLowerCase()));
    },
    /** Stop saving to the folder: attachments kept only there come back into the browser first. */
    async release() {
      await loadIndex();
      const files = [...index].filter(([path]) => path.startsWith('files/'));
      let done = 0;
      for (const [path, entry] of files) {
        report(++done, files.length);
        const info = await raw.info(path);
        if (!info?.folder) continue;
        const bytes = folder && ready ? await folder.read(entry.rel) : null;
        if (!bytes) throw Object.assign(new Error('An attachment kept in the folder could not be read: ' + entry.rel), {status: 409});
        await raw.put(path, bytes);
      }
      for (const path of [...index.keys()]) remember(path, null);
      await saveIndex();
      folder = null;
      ready = false;
    },
  };
}

function noteIdFrom(bytes) {
  const text = textDecoder.decode(bytes.subarray(0, 4000));
  if (!text.startsWith(header)) return null;
  const id = text.match(/"id":"([0-9a-f-]{36})"/)?.[1];
  return id && uuid.test(id) ? id : null;
}
async function noteId(handle) {
  const file = await handle.getFile();
  return noteIdFrom(new Uint8Array(await file.slice(0, 4000).arrayBuffer()));
}
