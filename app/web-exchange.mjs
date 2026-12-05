// Import and export for the on-device backend (parsing in app/exchange-shared.mjs,
// rendering in app/export-render.mjs).
import { decode, encode, folderName, problem, sha256Hex } from './note-format.mjs';
import { basename, dirname, join, extension, titleOf, text, entities, htmlToMarkdown, enex, markdown, localLinks, isKeepNote, keepNote, docxNote } from './exchange-shared.mjs';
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
      if (extension(name) === '.zip') {
        if (depth >= 2) throw problem(400, 'Archive nesting is unsupported');
        await append(await unzip(bytes), prefix + (depth ? titleOf(name) + '/' : ''), depth + 1);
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
  const keep = new Map();
  for (const [name, bytes] of entries) {
    if (extension(name) !== '.json' || bytes.length > 6_500_000) continue;
    try { const json = JSON.parse(text(bytes)); if (isKeepNote(json)) keep.set(name, json); } catch { /* Not JSON we know. */ }
  }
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
    return {blob: archive.finish(), name: name + '.zip'};
  }
  if (!types.has(format)) throw problem(400, 'Unsupported export format');
  if (!notes.length) throw problem(400, 'There are no notes to export in this format');
  if (notes.length === 1 && !notes[0].attachments.length) {
    return {blob: new Blob([renderNote(notes[0], format, new Map())], {type: types.get(format)}), name: name + '.' + format};
  }
  const archive = zipBuilder();
  const paths = new Map();
  for (const note of notes) {
    for (const file of note.attachments) {
      if (paths.has(file.hash)) continue;
      const basename = file.hash + '-' + namePart(file.name);
      let bytes;
      try { bytes = await vault.readFile(file.hash, {keep: false}); } catch { continue; }
      archive.add('files/' + basename, bytes);
      paths.set(file.hash, '../files/' + encodeURIComponent(basename));
    }
    archive.add('notes/' + namePart(note.title || 'Untitled note') + '-' + note.id + '.' + format, textEncoder.encode(renderNote(note, format, paths)));
  }
  return {blob: new Blob([archive.finish()], {type: zipType}), name: name + '-' + format + '.zip'};
}
