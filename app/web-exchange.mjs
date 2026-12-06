// Import and export for the on-device backend. Parsing lives in app/exchange-shared.mjs
// (Markdown, HTML, ENEX), app/import-apps.mjs (Keep, Simplenote, Day One, TextBundle) and
// app/import-docx.mjs (Word); rendering for export in app/export-render.mjs.
import { decode, encode, folderName, problem, sha256Hex } from './note-format.mjs';
import { basename, dirname, join, extension, titleOf, text, entities, htmlToMarkdown, enex, markdown, localLinks } from './exchange-shared.mjs';
import { isKeepNote, keepNote, isSimplenote, simplenoteNotes, isDayOne, dayOneNotes, bundleText, bundleNote } from './import-apps.mjs';
import { docxNote } from './import-docx.mjs';
import { types, zipType, namePart, renderNote } from './export-render.mjs';
import { unzip, openZip, zipBuilder, archivePath, MAX_ARCHIVE, MAX_IMPORT } from './web-zip.mjs';
import { md5Hex } from './md5.mjs';

const folderMarker = /^folders\/([a-f0-9]{64})\.json$/;
const textEncoder = new TextEncoder();

/** The upload format the interface sends: 4-byte manifest length, JSON manifest, file bytes. */
export function readBatch(bytes) {
  if (bytes.length < 4) throw problem(400, 'Missing import manifest');
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
  if (length > 4_000_000 || length + 4 > bytes.length) throw problem(400, 'Invalid import manifest');
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))); }
  catch { throw problem(400, 'Invalid import manifest'); }
  if (!Array.isArray(manifest) || manifest.length > 10000) throw problem(400, 'Invalid import manifest');
  const entries = new Map();
  let index = 4 + length;
  for (const item of manifest) {
    if (!item || typeof item.path !== 'string' || !Number.isSafeInteger(item.size) || item.size < 0 || index + item.size > bytes.length) throw problem(400, 'Invalid import entry');
    let name = archivePath(item.path);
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

function folderRecord(bytes, key) {
  try {
    if (bytes.length > 4096) throw new Error();
    const name = folderName(JSON.parse(new TextDecoder().decode(bytes)).name);
    if (sha256Hex(name) !== key) throw new Error();
    return name;
  } catch { throw problem(400, 'Invalid Plain Notes folder record'); }
}

const ARCHIVES = ['.zip', '.textpack', '.bearbk', '.bear2bk'];
const NOTE_FILES = ['.md', '.markdown', '.txt', '.html', '.htm'];
const NOTE_LIMIT = 6_500_000;

/** Unpack the upload (and archives inside it, two levels deep) into one map of paths to bytes. */
async function gather(uploads) {
  const entries = new Map();
  let total = 0;
  const append = async (files, prefix = '', depth = 0) => {
    for (const [name, bytes] of files) {
      total += bytes.length;
      if (total > MAX_IMPORT + MAX_ARCHIVE || entries.size >= 10000) throw problem(413, 'Import exceeds archive limits');
      if (ARCHIVES.includes(extension(name))) {
        if (depth >= 2) throw problem(400, 'Archive nesting is unsupported');
        const inner = await unzip(bytes);
        // A .textpack may hold the bundle's files at its top: put them back in a bundle folder.
        const loose = extension(name) === '.textpack' && [...inner.keys()].some(key => /^text\.(md|markdown|txt)$/i.test(key));
        await append(inner, prefix + (loose ? titleOf(name) + '.textbundle/' : depth ? titleOf(name) + '/' : ''), depth + 1);
        continue;
      }
      let key = prefix + name;
      for (let copy = 2; entries.has(key); copy++) key = prefix + name.slice(0, name.length - extension(name).length) + ' (' + copy + ')' + extension(name);
      entries.set(key, bytes);
    }
  };
  await append(uploads);
  return entries;
}

/**
 * A note from a Plain Notes backup, or null when this vault already has it unchanged, so
 * restoring the same backup again changes nothing.
 */
function backupNote(vault, raw, name) {
  const note = markdown(raw, titleOf(name), decode);
  const existing = vault.notes.get(titleOf(name));
  return existing && !existing.deleted && existing.title === note.title && existing.body === note.body ? null : note;
}

/** What makes two notes the same for an import: folder, title and text. */
const sameNote = note => [(note.folder || '').trim(), (note.title || '').trim(), String(note.body || '').trim()].join('\u0000');

const backupPath = /^(notes\/[^/]+\.md|files\/[a-f0-9]{64}|folders\/[a-f0-9]{64}\.json)$/;

/**
 * Restore a Plain Notes backup of any size from a File, one file at a time, so it never has
 * to fit in memory (the ordinary import holds the whole upload).
 * @param {any} vault @param {Blob} file
 * @param {(done: number, total: number) => void} [progress] notes saved so far, of how many
 * @returns {Promise<{imported: number, folders?: number, unchanged?: number, missing?: number}>}
 */
export async function restoreBackup(vault, file, progress = (done, total) => {}) {
  const entries = await openZip(file);
  if (!entries.some(entry => entry.name.startsWith('notes/')) || !entries.every(entry => backupPath.test(entry.name))) {
    throw problem(413, 'This ZIP is too large to import at once. Only Plain Notes backups can be restored at this size; unzip other exports and import them in smaller parts.');
  }
  const stored = new Map(entries.filter(entry => entry.name.startsWith('files/')).map(entry => [entry.name.slice(6), entry]));
  const notes = [], folders = new Set();
  let unchanged = 0, missing = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('folders/')) { folders.add(folderRecord(await entry.read(), entry.name.slice(8, -5))); continue; }
    if (!entry.name.startsWith('notes/')) continue;
    if (entry.size > NOTE_LIMIT) throw problem(413, 'Imported note exceeds size limit');
    const raw = text(await entry.read());
    if (!raw.startsWith('<!-- plain-notes ')) throw problem(400, 'This is not a Plain Notes backup');
    const note = backupNote(vault, raw, entry.name);
    if (note) notes.push({note, keepId: titleOf(entry.name)}); else unchanged++;
  }
  // The same notes as ones already here (restored before under other ids) are skipped too;
  // identical notes within the backup itself all come in.
  const known = new Set([...vault.notes.values()].filter(note => !note.deleted).map(sameNote));
  for (let at = notes.length - 1; at >= 0; at--) {
    const key = sameNote(notes[at].note);
    if (known.has(key)) { notes.splice(at, 1); unchanged++; }
  }
  // Attachments: each one read, checked and stored on its own.
  const names = new Map(notes.flatMap(({note}) => note.attachments.map(file => [file.hash, file.name])));
  for (const [hash, name] of names) {
    if (await vault.hasFile(hash)) continue;
    const bytes = stored.has(hash) ? await stored.get(hash).read() : null;
    if (bytes && sha256Hex(bytes) === hash) await vault.addFile(name, bytes);
    else missing++;
  }
  for (const folder of folders) await vault.createFolder(folder);
  let count = 0;
  try {
    for (const {note, keepId} of notes) { await vault.create(note, {keepId}); count++; progress(count, notes.length); }
  } catch (error) {
    if (!count) throw error;
    throw problem(500, count + ' notes saved before import stopped. Review storage before retrying.');
  }
  return {imported: count, ...(folders.size ? {folders: folders.size} : {}), ...(unchanged ? {unchanged} : {}), ...(missing ? {missing} : {})};
}

/**
 * Import files into the on-device vault.
 * @param {any} vault deviceVault
 * @param {Map<string, Uint8Array>} uploads
 * @returns {Promise<{imported: number, folders?: number, unchanged?: number, missing?: number}>}
 */
export async function importIntoVault(vault, uploads, enexNotebooks = false, progress = (done, total) => {}) {
  const entries = await gather(uploads);
  /** @type {{note: any, path?: string, keepId?: string}[]} */ const found = [];
  const folders = new Set();
  const assets = new Map();
  const claimed = new Set(); // Files another note links to: attachments, not notes of their own.
  let unchanged = 0, missing = 0;
  const add = (name, bytes, path) => {
    const hash = sha256Hex(bytes);
    assets.set(hash, {name, bytes});
    if (path) claimed.add(path);
    return {name, hash};
  };
  const read = path => text(/** @type {Uint8Array} */ (entries.get(path)));

  // Apps that keep their notes in JSON. Google Keep writes one .json per note with an .html copy
  // beside it; Simplenote one notes.json with .txt copies; Day One one file per journal.
  const keep = new Map(), simplenoteRoots = [];
  for (const [name, bytes] of entries) {
    if (extension(name) !== '.json' || bytes.length > MAX_ARCHIVE || name.includes('.textbundle/')) continue;
    let json;
    try { json = JSON.parse(text(bytes)); } catch { continue; }
    if (bytes.length <= NOTE_LIMIT && isKeepNote(json)) keep.set(name, json);
    else if (isSimplenote(json)) {
      found.push(...simplenoteNotes(json).map(note => ({note})));
      const root = basename(dirname(name)) === 'source' ? dirname(dirname(name)) : dirname(name);
      simplenoteRoots.push(root === '.' ? '' : root + '/');
    } else if (isDayOne(json)) found.push(...dayOneNotes(json, name, entries, add).map(note => ({note})));
  }
  for (const [name, json] of keep) {
    const note = keepNote(json, name, entries, add);
    if (note) found.push({note});
  }
  const keepCopies = new Set([...keep.keys()].map(name => name.slice(0, -'.json'.length)));
  const simplenoteCopy = name => simplenoteRoots.some(root => name.startsWith(root) && /^(trash\/)?[^/]+$/.test(name.slice(root.length)));
  // TextBundles: one folder per note. Their parent folder becomes the note folder only when
  // the bundles sit in more than one folder (a Bear backup puts them all in one).
  const bundleParents = new Set([...entries.keys()].map(bundleText).filter(Boolean).map(match => match?.[1] || ''));

  for (const [name, bytes] of entries) {
    const marker = name.match(folderMarker);
    if (marker) { folders.add(folderRecord(bytes, marker[1])); continue; }
    if (name.startsWith('__MACOSX/') || basename(name).startsWith('._')) continue;
    const ext = extension(name);
    if (ext === '.enex') {
      if (bytes.length > 120 * 1024 * 1024) throw problem(413, 'ENEX exceeds 120 MiB. Export smaller batches from Evernote.');
      for (const note of enex(text(bytes), add, md5Hex)) found.push({note: enexNotebooks ? {...note, folder: titleOf(name)} : note});
      continue;
    }
    if (ext === '.docx') {
      if (bytes.length > MAX_ARCHIVE) throw problem(413, 'Word file exceeds the import limit');
      const note = docxNote(await unzip(bytes), titleOf(name), add);
      if (dirname(name) !== '.') note.folder = dirname(name);
      found.push({note});
      continue;
    }
    const bundle = bundleText(name);
    if (bundle) {
      if (bytes.length > NOTE_LIMIT) throw problem(413, 'Imported note exceeds size limit');
      let info;
      try { info = JSON.parse(read(dirname(name) + '/info.json')); } catch { info = undefined; }
      const parsed = markdown(text(bytes), bundle[2], decode);
      if (bundleParents.size > 1 && bundle[1]) parsed.folder = bundle[1];
      localLinks(parsed, name, entries, add);
      const note = bundleNote(parsed, info);
      if (note) found.push({note});
      continue;
    }
    if (!NOTE_FILES.includes(ext) || name.includes('.textbundle/')) continue;
    if (ext === '.txt' && simplenoteCopy(name)) continue;
    if ((ext === '.html' || ext === '.htm') && keepCopies.has(name.slice(0, -ext.length))) continue;
    if (bytes.length > NOTE_LIMIT) throw problem(413, 'Imported note exceeds size limit');
    const raw = text(bytes);
    if (raw.startsWith('<!-- plain-notes ')) {
      const note = backupNote(vault, raw, name);
      if (!note) { unchanged++; continue; }
      for (const file of note.attachments) {
        const blob = entries.get('files/' + file.hash) || entries.get(join(dirname(name), '../files', file.hash));
        if (blob && sha256Hex(blob) === file.hash) add(file.name, blob);
        // Already in this vault (on the device, or in Drive only) is fine. Otherwise the note
        // comes back without that file rather than stopping the whole restore.
        else if (!(await vault.hasFile(file.hash))) missing++;
      }
      found.push({note, keepId: titleOf(name)});
      continue;
    }
    const note = ext === '.md' || ext === '.markdown' ? markdown(raw, titleOf(name), decode)
      : ext === '.txt' ? {title: titleOf(name), body: raw}
      : {title: entities(raw.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || raw.match(/<h1[^>]*>([^<]*)<\/h1>/i)?.[1] || titleOf(name)), body: htmlToMarkdown(raw)};
    if (dirname(name) !== '.') note.folder = dirname(name);
    localLinks(note, name, entries, add);
    found.push({note, path: name});
  }

  // Importing the same file again adds nothing: a note with the same folder, title and text as
  // one that is already here is skipped (counted as already here).
  const known = new Set([...vault.notes.values()].filter(note => !note.deleted).map(sameNote));
  const items = [];
  for (const item of found.filter(item => !item.path || !claimed.has(item.path))) {
    const key = sameNote(item.note);
    // Only notes already in Plain Notes count: two identical notes within one export both come in.
    if (known.has(key)) { unchanged++; continue; }
    items.push(item);
  }
  const notes = items.map(item => item.note);
  if (!notes.length && !folders.size && !unchanged) throw problem(400, 'No supported notes found');
  if (notes.some(note => note.body.length > 2_000_000)) throw problem(413, 'Imported note exceeds text limit');
  if (notes.length > 10000) throw problem(413, 'Too many notes');
  for (const asset of assets.values()) await vault.addFile(asset.name, asset.bytes);
  for (const folder of folders) await vault.createFolder(folder);
  let count = 0;
  try {
    for (const item of items) { await vault.create(item.note, {keepId: item.keepId}); count++; progress(count, items.length); }
  } catch (error) {
    if (!count) throw error;
    throw problem(500, count + ' notes saved before import stopped. Review storage before retrying.');
  }
  return {imported: count, ...(folders.size ? {folders: folders.size} : {}), ...(unchanged ? {unchanged} : {}), ...(missing ? {missing} : {})};
}

/** Today's date for file names, as YYYY-MM-DD on this device. */
const today = () => {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
};

/**
 * Export notes from the on-device vault.
 * @param {any} vault @param {string[] | undefined} ids all notes when undefined
 * @param {string} [format] zip (Plain Notes backup), md, txt or html
 * @param {string} [scope] 'folder' when the notes are one folder, for the file name
 * @returns {Promise<{blob: Blob, name: string, missing: number}>} missing: attachments that
 * could not be read (for example, kept only in Google Drive while offline)
 */
export async function exportFromVault(vault, ids, format = 'zip', scope = '') {
  const notes = ids ? ids.map(id => vault.notes.get(id)).filter(Boolean) : vault.list();
  // The file is named after what it holds: all notes, one note, one folder, or a selection.
  const sameFolder = notes.length && notes.every(note => note.folder && note.folder === notes[0].folder) ? notes[0].folder : '';
  const label = !ids ? 'Plain-Notes' : scope === 'folder' && sameFolder ? namePart(sameFolder.replaceAll('/', ' - '))
    : notes.length === 1 ? namePart(notes[0].title || 'Untitled note') : sameFolder ? namePart(sameFolder.replaceAll('/', ' - ')) : 'Plain-Notes-Selected';
  let missing = 0;
  const readAttachment = async hash => {
    // An attachment only in Drive is downloaded for the export but not kept on the device.
    try { return await vault.readFile(hash, {keep: false}); } catch { missing++; return null; }
  };
  if (format === 'zip') {
    const archive = zipBuilder();
    const seen = new Set();
    for (const note of notes) {
      archive.add('notes/' + note.id + '.md', textEncoder.encode(encode(note)));
      for (const file of note.attachments) {
        if (seen.has(file.hash)) continue;
        seen.add(file.hash);
        const bytes = await readAttachment(file.hash);
        if (bytes) archive.add('files/' + file.hash, bytes);
      }
    }
    // Folders, so a restore brings back empty ones too.
    const folders = new Set(ids ? notes.map(note => note.folder).filter(Boolean) : vault.folders());
    for (const folder of folders) archive.add('folders/' + sha256Hex(folder) + '.json', textEncoder.encode(JSON.stringify({name: folder})));
    return {blob: archive.finish(), name: label + '-' + today() + '.zip', missing};
  }
  if (!types.has(format)) throw problem(400, 'Unsupported export format');
  if (!notes.length) throw problem(400, 'There are no notes to export in this format');
  if (notes.length === 1 && !notes[0].attachments.length) {
    return {blob: new Blob([renderNote(notes[0], format, new Map())], {type: types.get(format)}), name: label + '.' + format, missing};
  }
  // Readable files: each note under its folder, named by its title; attachments in attachments/.
  const archive = zipBuilder();
  const taken = new Set();
  const unique = path => {
    const dot = path.lastIndexOf('.') > path.lastIndexOf('/') ? path.lastIndexOf('.') : path.length;
    let candidate = path;
    for (let copy = 2; taken.has(candidate.toLowerCase()); copy++) candidate = path.slice(0, dot) + ' (' + copy + ')' + path.slice(dot);
    taken.add(candidate.toLowerCase());
    return candidate;
  };
  const files = new Map();
  // Oldest first, so the same notes get the same file names in every export.
  const ordered = [...notes].sort((a, b) => String(a.created).localeCompare(String(b.created)) || String(a.id).localeCompare(String(b.id)));
  for (const note of ordered) {
    const folder = (note.folder || '').split('/').map(part => namePart(part.trim())).filter(part => part && part !== 'file').join('/');
    const up = '../'.repeat(folder ? folder.split('/').length : 0);
    const paths = new Map();
    for (const file of note.attachments) {
      if (!files.has(file.hash)) {
        const bytes = await readAttachment(file.hash);
        if (!bytes) continue; // The note keeps its reference to the missing file.
        const path = unique('attachments/' + namePart(file.name));
        archive.add(path, bytes);
        files.set(file.hash, path);
      }
      paths.set(file.hash, up + files.get(file.hash).split('/').map(encodeURIComponent).join('/'));
    }
    archive.add(unique((folder ? folder + '/' : '') + namePart(note.title || 'Untitled note') + '.' + format), textEncoder.encode(renderNote(note, format, paths)));
  }
  return {blob: new Blob([archive.finish()], {type: zipType}), name: label + '-' + format + '-' + today() + '.zip', missing};
}
