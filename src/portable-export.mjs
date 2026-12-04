import { exportVaultEntries, exportableNotes } from './exchange.mjs';
import { problem } from './vault.mjs';
import { zipChunks } from './zip.mjs';
import { types, zipType, namePart, renderNote } from '../app/export-render.mjs';

/**
 * Describe an export as a sequence of chunks so large backups can be streamed.
 * @returns {{chunks: Iterable<Buffer>, type: string, name: string}}
 */
export function streamNotes(vault, ids, format = 'zip') {
  const name = ids ? 'Plain-Notes-Selected' : 'Plain-Notes';
  if (format === 'zip') return {chunks: zipChunks(exportVaultEntries(vault, ids)), type: zipType, name: name + '.zip'};
  if (!types.has(format)) throw problem(400, 'Unsupported export format');
  const notes = exportableNotes(vault, ids);
  if (!notes.length) throw problem(400, 'There are no notes to export in this format');
  if (notes.length === 1 && !notes[0].attachments.length) {
    return {chunks: [Buffer.from(renderNote(notes[0], format, new Map()))], type: types.get(format), name: name + '.' + format};
  }
  /** @type {[string, () => Buffer][]} */
  const entries = [];
  const paths = new Map();
  for (const note of notes) {
    for (const file of note.attachments) {
      if (paths.has(file.hash)) continue;
      const basename = file.hash + '-' + namePart(file.name);
      entries.push(['files/' + basename, () => vault.readFile(file.hash)]);
      paths.set(file.hash, '../files/' + encodeURIComponent(basename));
    }
    const path = 'notes/' + namePart(note.title || 'Untitled note') + '-' + note.id + '.' + format;
    entries.push([path, () => Buffer.from(renderNote(note, format, paths))]);
  }
  return {chunks: zipChunks(entries), type: zipType, name: name + '-' + format + '.zip'};
}
/** The whole export in memory, for small selections and tests. */
export function downloadNotes(vault, ids, format = 'zip') {
  const {chunks, type, name} = streamNotes(vault, ids, format);
  return {bytes: Buffer.concat([...chunks]), type, name};
}
