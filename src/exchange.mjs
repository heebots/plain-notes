import { createHash } from 'node:crypto';
import { decode, digest, encode, folderMarker, folderRecord, problem } from './vault.mjs';
import { unzip, zipChunks, MAX_ARCHIVE, MAX_IMPORT } from './zip.mjs';
import { basename, dirname, join, extension, titleOf, text, entities, htmlToMarkdown, enex, markdown, localLinks } from '../app/exchange-shared.mjs';

export { entities, htmlToMarkdown, enmlToMarkdown } from '../app/exchange-shared.mjs';
/** @typedef {import('../app/exchange-shared.mjs').ImportNote} ImportNote */
// Evernote uses MD5 as the reference key inside ENML, not for storage integrity.
const importMd5 = bytes => createHash('md5').update(bytes).digest('hex');

export function importFiles(vault, uploads, enexNotebooks = false) {
  const entries = new Map();
  const notes = [];
  const folders = new Set();
  const assets = new Map();
  const add = (name, bytes) => {
    const hash = digest(bytes);
    assets.set(hash, {name, bytes});
    return {name, hash};
  };
  let total = 0;
  const append = (files, prefix = '', depth = 0) => {
    for (const [name, bytes] of files) {
      total += bytes.length;
      if (total > MAX_IMPORT + MAX_ARCHIVE || entries.size >= 10000) throw problem(413, 'Import exceeds archive limits');
      if (extension(name) === '.zip') {
        if (depth >= 2) throw problem(400, 'Archive nesting is unsupported');
        append(unzip(bytes), prefix + (depth ? titleOf(name) + '/' : ''), depth + 1);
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
  append(uploads);
  for (const [name, bytes] of entries) {
    const marker = name.match(folderMarker);
    if (marker) {
      folders.add(folderRecord(bytes, marker[1]));
      continue;
    }
    const ext = extension(name);
    if (ext === '.enex') {
      // Bound ENEX input before parsing large resource fields.
      if (bytes.length > 120 * 1024 * 1024) throw problem(413, 'ENEX exceeds 120 MiB. Export smaller batches from Evernote.');
      const imported = enex(text(bytes), add, importMd5);
      if (enexNotebooks) for (const note of imported) Object.assign(note, {folder:titleOf(name)});
      notes.push(...imported);
      continue;
    }
    if (!['.md', '.markdown', '.txt', '.html', '.htm'].includes(ext)) continue;
    if (name.startsWith('__MACOSX/') || basename(name).startsWith('._')) continue;
    if (bytes.length > 6_500_000) throw problem(413, 'Imported note exceeds size limit');
    const raw = text(bytes);
    /** @type {ImportNote} */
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
        if (blob && digest(blob) === file.hash) add(file.name, blob);
        else {
          try { vault.readFile(file.hash); } catch { throw problem(400, 'Plain Notes attachment is missing or corrupt: ' + file.name); }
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
  for (const asset of assets.values()) vault.addFile(asset.name, asset.bytes);
  for (const folder of folders) vault.createFolder(folder);
  let count = 0;
  try {
    for (const note of notes) {
      vault.create(note, true);
      count++;
    }
  } catch (error) {
    if (!count) throw error;
    throw problem(500, count + ' notes saved before import stopped. Review storage before retrying.');
  }
  return {imported: count, ...(folders.size ? {folders: folders.size} : {})};
}
export function exportableNotes(vault, selectedIds) {
  const notes = selectedIds ? vault.getSelected(selectedIds) : vault.list();
  if (!selectedIds && vault.issues.length) throw problem(409, 'Resolve unreadable note files before exporting');
  return notes;
}
/** Backup entries in Plain Notes' own layout, loaded lazily one file at a time. */
export function exportVaultEntries(vault, selectedIds) {
  const notes = exportableNotes(vault, selectedIds);
  /** @type {[string, () => Buffer][]} */
  const entries = [];
  const seen = new Set();
  for (const note of notes) {
    entries.push(['notes/' + note.id + '.md', () => Buffer.from(encode(note))]);
    for (const file of note.attachments) {
      if (seen.has(file.hash)) continue;
      seen.add(file.hash);
      entries.push(['files/' + file.hash, () => vault.readFile(file.hash)]);
    }
  }
  return entries;
}
export function exportVault(vault, selectedIds) {
  return Buffer.concat([...zipChunks(exportVaultEntries(vault, selectedIds))]);
}
