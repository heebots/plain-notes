// Import and export for the on-device backend (parsing in app/exchange-shared.mjs,
// rendering in app/export-render.mjs).
import { decode, encode, folderName, problem, sha256Hex } from './note-format.mjs';
import { basename, dirname, join, extension, titleOf, text, entities, htmlToMarkdown, enex, markdown, localLinks, isKeepNote, keepNote, docxNote, isSimplenote, simplenoteNotes, isDayOne, dayOneNotes, bundleText, bundleNote } from './exchange-shared.mjs';
import { types, zipType, namePart, renderNote } from './export-render.mjs';
import { unzip, zipBuilder, archivePath, MAX_ARCHIVE, MAX_IMPORT } from './web-zip.mjs';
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

/**
 * Import files into the on-device vault.
 * @param {any} vault deviceVault
 * @param {Map<string, Uint8Array>} uploads
 */
export async function importIntoVault(vault, uploads, enexNotebooks = false) {
  const entries = new Map();
  const notes = [];
  const folders = new Set();
  const assets = new Map();
  const add = (name, bytes) => {
    const hash = sha256Hex(bytes);
    assets.set(hash, {name, bytes});
    return {name, hash};
  };
  let total = 0;
  const append = async (files, prefix = '', depth = 0) => {
    for (const [name, bytes] of files) {
      total += bytes.length;
      if (total > MAX_IMPORT + MAX_ARCHIVE || entries.size >= 10000) throw problem(413, 'Import exceeds archive limits');
      if (['.zip', '.textpack', '.bearbk', '.bear2bk'].includes(extension(name))) {
        if (depth >= 2) throw problem(400, 'Archive nesting is unsupported');
        const inner = await unzip(bytes);
        // A .textpack may hold the bundle's files at its top: put them back in a bundle folder.
        const loose = extension(name) === '.textpack' && [...inner.keys()].some(key => /^text\.(md|markdown|txt)$/i.test(key));
        await append(inner, prefix + (loose ? titleOf(name) + '.textbundle/' : depth ? titleOf(name) + '/' : ''), depth + 1);
      } else {
        let key = prefix + name;
        if (entries.has(key)) {
          let copy = 2;
          while (entries.has(key)) key = prefix + name.slice(0, name.length - extension(name).length) + ' (' + copy++ + ')' + extension(name);
        }
        entries.set(key, bytes);
      }
    }
  };
  await append(uploads);
  // Google Keep (Takeout): each note's .json says more than the .html beside it, so read the
  // JSON and skip that .html.
  // Simplenote and Day One keep everything in one JSON file; Simplenote's .txt copies are skipped.
  const keep = new Map(), journals = new Map(), simplenoteRoots = [];
  for (const [name, bytes] of entries) {
    if (extension(name) !== '.json' || bytes.length > MAX_ARCHIVE) continue;
    let json;
    try { json = JSON.parse(text(bytes)); } catch { continue; }
    if (bytes.length <= 6_500_000 && isKeepNote(json)) keep.set(name, json);
    else if (isSimplenote(json)) {
      notes.push(...simplenoteNotes(json));
      const root = basename(dirname(name)) === 'source' ? dirname(dirname(name)) : dirname(name);
      simplenoteRoots.push(root === '.' ? '' : root + '/');
    } else if (isDayOne(json)) journals.set(name, json);
  }
  for (const [name, json] of journals) notes.push(...dayOneNotes(json, name, entries, add));
  // TextBundles: one folder per note. Their parent folder becomes the note folder only when
  // the bundles sit in more than one folder (a Bear backup puts them all in one).
  const bundleParents = new Set([...entries.keys()].map(bundleText).filter(Boolean).map(match => match?.[1] || ''));
  const keepStems = new Set([...keep.keys()].map(name => name.slice(0, -'.json'.length)));
  for (const [name, bytes] of entries) {
    const marker = name.match(folderMarker);
    if (marker) { folders.add(folderRecord(bytes, marker[1])); continue; }
    const ext = extension(name);
    if (ext === '.enex') {
      if (bytes.length > 120 * 1024 * 1024) throw problem(413, 'ENEX exceeds 120 MiB. Export smaller batches from Evernote.');
      const imported = enex(text(bytes), add, md5Hex);
      if (enexNotebooks) for (const note of imported) Object.assign(note, {folder: titleOf(name)});
      notes.push(...imported);
      continue;
    }
    const bundle = bundleText(name);
    if (bundle) {
      if (bytes.length > 6_500_000) throw problem(413, 'Imported note exceeds size limit');
      const dir = dirname(name);
      let info;
      try { info = entries.has(dir + '/info.json') ? JSON.parse(text(/** @type {Uint8Array} */ (entries.get(dir + '/info.json')))) : undefined; } catch { info = undefined; }
      const parsed = markdown(text(bytes), bundle[2], decode);
      if (bundleParents.size > 1 && bundle[1]) parsed.folder = bundle[1];
      localLinks(parsed, name, entries, add);
      const note = bundleNote(parsed, info);
      if (note) notes.push(note);
      continue;
    }
    if (name.includes('.textbundle/')) continue;
    // Simplenote's .txt copies sit beside source/ and in trash/: the JSON already has them.
    if (ext === '.txt' && simplenoteRoots.some(root => name.startsWith(root) && /^(trash\/)?[^/]+$/.test(name.slice(root.length)))) continue;
    if (ext === '.json') {
      const json = keep.get(name);
      const note = json && keepNote(json, name, entries, add);
      if (note) notes.push(note);
      continue;
    }
    if (ext === '.docx') {
      if (bytes.length > MAX_ARCHIVE) throw problem(413, 'Word file exceeds the import limit');
      const note = docxNote(await unzip(bytes), titleOf(name), add);
      if (dirname(name) !== '.') note.folder = dirname(name);
      notes.push(note);
      continue;
    }
    if ((ext === '.html' || ext === '.htm') && keepStems.has(name.slice(0, -ext.length))) continue;
    if (!['.md', '.markdown', '.txt', '.html', '.htm'].includes(ext)) continue;
    if (name.startsWith('__MACOSX/') || basename(name).startsWith('._')) continue;
    if (bytes.length > 6_500_000) throw problem(413, 'Imported note exceeds size limit');
    const raw = text(bytes);
    let note;
    if (ext === '.md' || ext === '.markdown') note = markdown(raw, titleOf(name), decode);
    else if (ext === '.txt') note = {title: titleOf(name), body: raw};
    else note = {
      title: entities(raw.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || raw.match(/<h1[^>]*>([^<]*)<\/h1>/i)?.[1] || titleOf(name)),
      body: htmlToMarkdown(raw),
    };
    if (raw.startsWith('<!-- plain-notes ')) {
      for (const file of note.attachments) {
        const blob = entries.get('files/' + file.hash) || entries.get(join(dirname(name), '../files', file.hash));
        if (blob && sha256Hex(blob) === file.hash) add(file.name, blob);
        else {
          // Already in this vault (on the device, or in Drive only): nothing to download.
          if (!(await vault.hasFile(file.hash))) throw problem(400, 'Plain Notes attachment is missing or corrupt: ' + file.name);
        }
      }
    } else {
      if (dirname(name) !== '.') note.folder = dirname(name);
      localLinks(note, name, entries, add);
    }
    notes.push(note);
  }
  if (!notes.length && !folders.size) throw problem(400, 'No supported notes found');
  if (notes.some(note => note.body.length > 2_000_000)) throw problem(413, 'Imported note exceeds text limit');
  if (notes.length > 10000) throw problem(413, 'Too many notes');
  for (const asset of assets.values()) await vault.addFile(asset.name, asset.bytes);
  for (const folder of folders) await vault.createFolder(folder);
  let count = 0;
  try {
    for (const note of notes) { await vault.create(note); count++; }
  } catch (error) {
    if (!count) throw error;
    throw problem(500, count + ' notes saved before import stopped. Review storage before retrying.');
  }
  return {imported: count, ...(folders.size ? {folders: folders.size} : {})};
}

/**
 * Export notes from the on-device vault.
 * @returns {Promise<{blob: Blob, name: string}>}
 */
export async function exportFromVault(vault, ids, format = 'zip') {
  const name = ids ? 'Plain-Notes-Selected' : 'Plain-Notes';
  const notes = ids ? ids.map(id => vault.notes.get(id)).filter(Boolean) : vault.list();
  if (format === 'zip') {
    const archive = zipBuilder();
    const seen = new Set();
    for (const note of notes) {
      archive.add('notes/' + note.id + '.md', textEncoder.encode(encode(note)));
      for (const file of note.attachments) {
        if (seen.has(file.hash)) continue;
        seen.add(file.hash);
        // An attachment only in Drive is downloaded for the export but not kept on the device.
        let bytes;
        try { bytes = await vault.readFile(file.hash, {keep: false}); } catch { continue; } // Missing attachments stay referenced.
        archive.add('files/' + file.hash, bytes);
      }
    }
    // Folders, so a restore brings back empty ones too.
    const folders = new Set(ids ? notes.map(note => note.folder).filter(Boolean) : vault.folders());
    for (const folder of folders) archive.add('folders/' + sha256Hex(folder) + '.json', textEncoder.encode(JSON.stringify({name: folder})));
    return {blob: archive.finish(), name: name + '.zip'};
  }
  if (!types.has(format)) throw problem(400, 'Unsupported export format');
  if (!notes.length) throw problem(400, 'There are no notes to export in this format');
  if (notes.length === 1 && !notes[0].attachments.length) {
    return {blob: new Blob([renderNote(notes[0], format, new Map())], {type: types.get(format)}), name: name + '.' + format};
  }
  // Readable files: each note under its folder, named by its title; attachments in attachments/.
  const archive = zipBuilder();
  const taken = new Set();
  const unique = path => {
    const dot = path.lastIndexOf('.') > path.lastIndexOf('/') ? path.lastIndexOf('.') : path.length;
    let candidate = path, copy = 2;
    while (taken.has(candidate.toLowerCase())) candidate = path.slice(0, dot) + ' (' + copy++ + ')' + path.slice(dot);
    taken.add(candidate.toLowerCase());
    return candidate;
  };
  const files = new Map();
  // Oldest first, so the same notes get the same file names in every export.
  const ordered = [...notes].sort((a, b) => String(a.created).localeCompare(String(b.created)) || String(a.id).localeCompare(String(b.id)));
  for (const note of ordered) {
    const folder = (note.folder || '').split('/').map(part => namePart(part.trim())).filter(part => part && part !== 'file').join('/');
    const depth = folder ? folder.split('/').length : 0;
    const paths = new Map();
    for (const file of note.attachments) {
      if (!files.has(file.hash)) {
        let bytes;
        try { bytes = await vault.readFile(file.hash, {keep: false}); } catch { continue; } // Missing attachments stay referenced.
        const path = unique('attachments/' + namePart(file.name));
        archive.add(path, bytes);
        files.set(file.hash, path);
      }
      paths.set(file.hash, '../'.repeat(depth) + files.get(file.hash).split('/').map(encodeURIComponent).join('/'));
    }
    const path = unique((folder ? folder + '/' : '') + namePart(note.title || 'Untitled note') + '.' + format);
    archive.add(path, textEncoder.encode(renderNote(note, format, paths)));
  }
  return {blob: new Blob([archive.finish()], {type: zipType}), name: name + '-' + format + '.zip'};
}
