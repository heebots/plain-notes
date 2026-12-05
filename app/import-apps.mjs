// Importers for note apps that export their own data: Google Keep (Takeout JSON), Simplenote,
// Day One and TextBundles (Bear, Ulysses, Craft, iA Writer). Each returns ImportNote objects
// (see exchange-shared.mjs); app/web-exchange.mjs decides which files go to which importer.
import { basename, dirname, join, titleOf, oneLine } from './exchange-shared.mjs';

/** @typedef {import('./exchange-shared.mjs').ImportNote} ImportNote */
/** @typedef {(name: string, bytes: Uint8Array, path?: string) => {name: string, hash: string}} AddFile */

// Google Keep (Google Takeout)
// Takeout puts each note in Keep/<name>.json (with an .html copy beside it) and its
// attachments next to it. The JSON carries what the HTML loses: checklists, labels, pins,
// archive and trash, and both dates.

/** Whether parsed JSON is a Google Keep note. */
export const isKeepNote = value => Boolean(value) && typeof value === 'object' &&
  ('textContent' in value || 'listContent' in value) && ('userEditedTimestampUsec' in value || 'createdTimestampUsec' in value);
const fromMicros = value => {
  const millis = Number(value) / 1000;
  return Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString() : undefined;
};

/**
 * @param {any} json a Keep note @param {string} name its path in the upload
 * @param {Map<string, Uint8Array>} entries every uploaded file, for attachments
 * @param {AddFile} add
 * @returns {ImportNote | null} null for notes that were in Keep's trash
 */
export function keepNote(json, name, entries, add) {
  if (json.isTrashed) return null;
  const parts = [];
  if (Array.isArray(json.listContent)) parts.push(json.listContent.map(item => '- [' + (item?.isChecked ? 'x' : ' ') + '] ' + oneLine(item?.text)).join('\n'));
  else if (json.textContent) parts.push(String(json.textContent));
  const attachments = [];
  for (const item of Array.isArray(json.attachments) ? json.attachments : []) {
    const file = typeof item?.filePath === 'string' ? item.filePath : '';
    if (!file) continue;
    // Takeout sometimes names a picture .jpeg in the JSON and .jpg on disk (or the other way round).
    const names = [file, file.replace(/\.jpeg$/i, '.jpg'), file.replace(/\.jpg$/i, '.jpeg')];
    const path = names.map(other => join(dirname(name), other)).find(other => entries.has(other))
      || [...entries.keys()].find(key => names.some(other => basename(key) === basename(other)));
    const bytes = path && entries.get(path);
    if (!bytes) continue;
    const attachment = add(basename(file), bytes);
    attachments.push(attachment);
    parts.push((/^image\//.test(String(item.mimetype)) ? '!' : '') + '[' + attachment.name + '](attachment:' + attachment.hash + ')');
  }
  const links = (Array.isArray(json.annotations) ? json.annotations : []).filter(item => /^https?:\/\//.test(String(item?.url)));
  if (links.length) parts.push(links.map(item => '- [' + (oneLine(item.title) || item.url) + '](' + item.url + ')').join('\n'));
  const tags = (Array.isArray(json.labels) ? json.labels : []).map(label => oneLine(label?.name)).filter(Boolean);
  if (json.isArchived) tags.push('Archived');
  const body = parts.filter(Boolean).join('\n\n');
  return {
    title: oneLine(json.title) || oneLine(body.split('\n')[0]).replace(/^- \[[ x]\] /, '').slice(0, 80) || titleOf(name),
    body, tags, attachments,
    favorite: json.isPinned === true,
    created: fromMicros(json.createdTimestampUsec),
    updated: fromMicros(json.userEditedTimestampUsec),
    source: links[0]?.url,
  };
}

// Simplenote, Day One, TextBundle

const list = value => Array.isArray(value) ? value : [];
/** An ISO date from an ISO string, or from seconds or milliseconds since 1970. */
export const isoDate = value => {
  if (typeof value === 'string' && value.trim() && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  if (typeof value === 'number' && value > 0) return new Date(value < 1e11 ? value * 1000 : value).toISOString();
  return undefined;
};
/** The first line becomes the title and leaves the body, as these apps show it. */
function splitTitle(text, fallback) {
  const lines = String(text || '').split(/\r?\n/);
  const at = lines.findIndex(line => line.trim());
  if (at < 0) return {title: fallback, body: ''};
  const title = oneLine(lines[at].replace(/^#{1,6}\s+/, '').replace(/\\([\\`*_[\]#.!-])/g, '$1')).slice(0, 120) || fallback;
  return {title, body: lines.slice(at + 1).join('\n').replace(/^\s*\n/, '')};
}

/** Simplenote's export: source/notes.json, with .txt copies beside it. */
export const isSimplenote = value => Boolean(value) && typeof value === 'object' && Array.isArray(value.activeNotes);
/** @returns {ImportNote[]} notes in Simplenote's trash are left out */
export function simplenoteNotes(json) {
  return json.activeNotes.filter(note => note && typeof note.content === 'string').map(note => ({
    ...splitTitle(note.content, 'Untitled'),
    tags: list(note.tags).map(tag => oneLine(tag)).filter(Boolean),
    favorite: note.pinned === true || list(note.systemTags).includes('pinned'),
    created: isoDate(note.creationDate), updated: isoDate(note.lastModified),
  }));
}

/** A Day One journal: <Journal>.json with photos/, videos/, audios/, pdfs/ beside it. */
export const isDayOne = value => Boolean(value) && typeof value === 'object' && Array.isArray(value.entries) &&
  (Boolean(value.metadata) || value.entries.some(entry => entry && typeof entry === 'object' && ('creationDate' in entry || 'uuid' in entry)));
/**
 * @param {any} json @param {string} name the journal file
 * @param {Map<string, Uint8Array>} entries
 * @param {AddFile} add
 * @returns {ImportNote[]}
 */
export function dayOneNotes(json, name, entries, add) {
  const journal = titleOf(name);
  // Media files are named by their MD5: <md5>.<type>.
  const byStem = new Map();
  for (const key of entries.keys()) byStem.set(basename(key).replace(/\.[^.]+$/, '').toLowerCase(), key);
  return json.entries.filter(entry => entry && typeof entry === 'object').map(entry => {
    const media = [...list(entry.photos), ...list(entry.videos), ...list(entry.audios), ...list(entry.pdfAttachments)];
    const photos = new Set(list(entry.photos));
    const used = new Set();
    const attachments = [];
    const fileFor = item => {
      const key = item && typeof item.md5 === 'string' ? byStem.get(item.md5.toLowerCase()) : undefined;
      if (!key) return null;
      const file = add(oneLine(item.filename) || basename(key), /** @type {Uint8Array} */ (entries.get(key)));
      if (!attachments.some(other => other.hash === file.hash)) attachments.push(file);
      return file;
    };
    const created = isoDate(entry.creationDate);
    let {title, body} = splitTitle(entry.text, created ? created.slice(0, 10) : journal);
    body = body.replace(/(!?)\[([^\]\n]*)\]\(dayone-moment:\/*(?:(?:video|audio|pdfAttachment)\/)?([A-Za-z0-9]+)\)/g, (full, bang, label, id) => {
      const item = media.find(other => other?.identifier === id);
      const file = item && fileFor(item);
      if (!file) return full;
      used.add(item);
      return (photos.has(item) ? '!' : '') + '[' + (label || file.name) + '](attachment:' + file.hash + ')';
    });
    const extra = media.filter(item => !used.has(item)).map(item => ({item, file: fileFor(item)})).filter(found => found.file);
    if (extra.length) body = [body, extra.map(({item, file}) => (photos.has(item) ? '!' : '') + '[' + file.name + '](attachment:' + file.hash + ')').join('\n\n')].filter(Boolean).join('\n\n');
    const place = [entry.location?.placeName, entry.location?.localityName, entry.location?.country].map(oneLine).filter(Boolean);
    if (place.length) body = [body, '*' + [...new Set(place)].join(', ') + '*'].filter(Boolean).join('\n\n');
    return {title, body, folder: journal, attachments, tags: list(entry.tags).map(tag => oneLine(tag)).filter(Boolean),
      favorite: entry.starred === true, created, updated: isoDate(entry.modifiedDate)};
  });
}

/** Where a TextBundle's text sits: <Name>.textbundle/text.md (or .markdown, .txt). */
export const bundleText = name => name.match(/^(?:(.*)\/)?([^/]+)\.textbundle\/text\.(?:md|markdown|txt)$/i);
/**
 * A TextBundle note, with Bear's details from info.json when present.
 * @returns {ImportNote | null} null for notes in Bear's trash and locked notes
 */
export function bundleNote(note, info) {
  const bear = info?.['net.shinyfrog.bear'];
  if (bear && (bear.trashed === true || bear.trashed === 1 || bear.encrypted === true || bear.encrypted === 1)) return null;
  if (!bear) return note;
  const tags = new Set(note.tags || []);
  // Bear's tags are written in the text: #tag or #nested/tag.
  let fenced = false;
  for (const line of note.body.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    for (const match of line.replace(/`[^`]*`/g, '').matchAll(/(?:^|\s)#([^\s#`][^\s#`]*?)(?=[\s.,;:!?)]|$)/g)) tags.add(match[1]);
  }
  if (bear.archived === true || bear.archived === 1) tags.add('Archived');
  return {...note, tags: [...tags], favorite: bear.pinned === true || bear.pinned === 1,
    created: isoDate(bear.creationDate) || note.created, updated: isoDate(bear.modificationDate) || note.updated};
}
