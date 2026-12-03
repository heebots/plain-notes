import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, openSync, closeSync, fsyncSync, lstatSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const digest = value => createHash('sha256').update(value).digest('hex');
export const hashPattern = /^[a-f0-9]{64}$/;
export const problem = (status, message) => Object.assign(new Error(message), {status});
export const vaultPaths = ['notes', 'files', 'history', 'folders'];
export const folderMarker = /^folders\/([a-f0-9]{64})\.json$/;
export function selectionIds(value, allowCopies = false) {
  if (!Array.isArray(value) || !value.length || value.length > 10000 ||
      value.some(id => typeof id !== 'string' || !(uuid.test(id) || (allowCopies && /^copy-[a-f0-9]{32}$/.test(id))))) {
    throw problem(400, 'Select between 1 and 10,000 valid notes');
  }
  return [...new Set(value)];
}
export const safeName = name => basename(String(name).replaceAll('\\', '/')).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 220) || 'attachment';
const header = '<!-- plain-notes ';
const now = () => new Date().toISOString();
const trashLifetime = 30 * 24 * 60 * 60 * 1000;
const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : now();
const link = value => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};
export function normalize(input, id) {
  input = input && typeof input === 'object' ? input : {};
  return {
    id,
    title: cleanText(input.title, 300),
    body: typeof input.body === 'string' ? input.body.slice(0, 2_000_000) : '',
    folder: cleanText(input.folder, 240),
    tags: Array.isArray(input.tags) ? [...new Set(input.tags.slice(0, 100).map(tag => cleanText(tag, 80)).filter(Boolean))] : [],
    favorite: input.favorite === true,
    created: date(input.created),
    updated: date(input.updated),
    source: link(input.source),
    deleted: input.deleted === true,
    // A note in Trash always carries the time it was deleted; date() falls back to now.
    deletedAt: input.deleted === true ? date(input.deletedAt) : null,
    ...(typeof input.parentRevision === 'string' && hashPattern.test(input.parentRevision) ? {parentRevision:input.parentRevision} : {}),
    attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 250).filter(file => file && hashPattern.test(file.hash)).map(file => ({hash: file.hash, name: safeName(file.name)})) : [],
  };
}
export function encode(note) {
  const {body, ...metadata} = note;
  return header + JSON.stringify(metadata).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e') + ' -->\n' + body;
}
export function decode(raw, id, fallback) {
  const content = raw.replace(/^\uFEFF/, '');
  if (content.startsWith(header)) {
    const end = / -->\r?\n/.exec(content);
    if (end && end.index < 300_000) {
      const note = normalize({...JSON.parse(content.slice(header.length, end.index)), body: content.slice(end.index + end[0].length)}, id);
      return {...note, revision: digest(raw)};
    }
    throw new Error('Invalid Plain Notes metadata');
  }
  return {...normalize({title: content.match(/^#\s+(.+)$/m)?.[1] || fallback, body: content, created: '1970-01-01', updated: '1970-01-01'}, id), revision: digest(raw)};
}
export function atomicWrite(path, data) {
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}
function items(path) {
  return readdirSync(path, {withFileTypes: true}).filter(item => item.isFile() && !item.isSymbolicLink());
}
function plainFile(path) {
  const stat = lstatSync(path, {throwIfNoEntry: false});
  return stat?.isFile() && !stat.isSymbolicLink();
}
export function folderName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 240 || /[\x00-\x1f\x7f]/.test(value)) {
    throw problem(400, 'Enter a folder name between 1 and 240 characters');
  }
  return value.trim();
}
export function folderRecord(bytes, key) {
  try {
    if (bytes.length > 4096) throw new Error('Folder marker is too large');
    const name = folderName(JSON.parse(bytes.toString('utf8')).name);
    if (digest(name) !== key) throw new Error('Folder marker does not match its name');
    return name;
  } catch { throw problem(400, 'Invalid Plain Notes folder record'); }
}
// Revision history is a safety net, not a full timeline. Every save writes the new
// revision to history so a sync client that overwrites the canonical file cannot
// lose it, but intermediate autosaves inside one editing window are removed again:
// per window only its first and its latest revision remain, and each note keeps at
// most HISTORY_LIMIT snapshots.
export const HISTORY_INTERVAL = 10 * 60 * 1000;
export const HISTORY_LIMIT = 20;
const historyName = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-f0-9]{64})\.md$/;

export class Vault {
  constructor(root) {
    this.root = root;
    mkdirSync(root, {recursive: true});
    for (const directory of vaultPaths) {
      const path = join(root, directory);
      mkdirSync(path, {recursive: true});
      if (lstatSync(path).isSymbolicLink()) throw new Error('Vault subdirectories cannot be symbolic links');
    }
    // The disposable index never enters a cloud sync folder.
    this.db = new DatabaseSync(':memory:');
    this.db.exec("CREATE VIRTUAL TABLE search USING fts5(key UNINDEXED, title, body, tags, folder, tokenize='unicode61'); CREATE VIRTUAL TABLE substring USING fts5(key UNINDEXED, text, tokenize='trigram')");
    this.statements = {
      word: this.db.prepare('INSERT INTO search(rowid, key, title, body, tags, folder) VALUES (?, ?, ?, ?, ?, ?)'),
      sub: this.db.prepare('INSERT INTO substring(rowid, key, text) VALUES (?, ?, ?)'),
      dropWord: this.db.prepare('DELETE FROM search WHERE rowid = ?'),
      dropSub: this.db.prepare('DELETE FROM substring WHERE rowid = ?'),
    };
    this.notes = new Map();
    this.issues = [];
    /** @type {Map<string, {mtimeMs: number, size: number, note: any}>} file name -> parsed note */
    this.files = new Map();
    /** @type {Map<string, number>} note id -> search row */
    this.rows = new Map();
    this.nextRow = 1;
    /** @type {Map<string, {name: string, time: number, start?: number, first?: boolean}[]> | null} entries written by this process carry their editing window */
    this.history = null;
    this.refresh();
  }
  index(note) {
    this.unindex(note.id);
    if (note.deleted) return;
    const row = this.nextRow++;
    const {word, sub} = this.statements;
    word.run(row, note.id, note.title, note.body, note.tags.join(' '), note.folder);
    sub.run(row, note.id, [note.title, note.body, note.tags.join(' '), note.folder].join('\n'));
    this.rows.set(note.id, row);
  }
  unindex(id) {
    const row = this.rows.get(id);
    if (row === undefined) return;
    this.statements.dropWord.run(row);
    this.statements.dropSub.run(row);
    this.rows.delete(id);
  }
  // Rescan the notes folder. Files whose size and modification time are unchanged
  // reuse their parsed note, so only new or edited files are read and re-indexed.
  refresh() {
    const next = new Map();
    const files = new Map();
    const issues = [];
    for (const item of items(join(this.root, 'notes'))) {
      if (!item.name.toLowerCase().endsWith('.md')) continue;
      const key = item.name.slice(0, -3);
      const id = uuid.test(key) ? key : 'copy-' + digest(item.name).slice(0, 32);
      try {
        const path = join(this.root, 'notes', item.name);
        const stat = lstatSync(path);
        const cached = this.files.get(item.name);
        let note;
        if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) note = cached.note;
        else {
          if (stat.size > 6_500_000) throw new Error('Note exceeds size limit');
          note = decode(readFileSync(path, 'utf8'), id, key);
          if (!(uuid.test(key) && item.name === id + '.md')) note = {...note, deleted: false, fileConflict: item.name};
        }
        files.set(item.name, {mtimeMs: stat.mtimeMs, size: stat.size, note});
        next.set(id, note);
      } catch {
        issues.push(item.name);
      }
    }
    this.db.exec('BEGIN');
    try {
      for (const id of this.notes.keys()) if (!next.has(id)) this.unindex(id);
      for (const [id, note] of next) {
        const previous = this.notes.get(id);
        if (previous !== note && (previous?.revision !== note.revision || previous?.deleted !== note.deleted)) this.index(note);
      }
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    this.notes = next;
    this.files = files;
    this.issues = issues;
  }
  // Record a note the app itself just wrote, so the next request needs no re-read.
  remember(note) {
    const name = note.id + '.md';
    const stat = lstatSync(join(this.root, 'notes', name), {throwIfNoEntry: false});
    if (stat) this.files.set(name, {mtimeMs: stat.mtimeMs, size: stat.size, note});
    this.notes.set(note.id, note);
    this.index(note);
  }
  forget(id) {
    this.files.delete(id + '.md');
    this.notes.delete(id);
    this.unindex(id);
  }
  createFolder(value) {
    const name = folderName(value);
    const path = join(this.root, 'folders', digest(name) + '.json');
    if (!plainFile(path)) atomicWrite(path, JSON.stringify({name}));
    return name;
  }
  listFolders() {
    const result = [];
    for (const item of items(join(this.root, 'folders'))) {
      const key = ('folders/' + item.name).match(folderMarker)?.[1];
      if (!key) continue;
      try {
        const path = join(this.root, 'folders', item.name);
        if (lstatSync(path).size <= 4096) result.push(folderRecord(readFileSync(path), key));
      } catch { /* Ignore invalid external marker files. */ }
    }
    return result;
  }
  list(query = '', deleted = false) {
    this.refresh();
    const needle = query.trim().slice(0, 160);
    let found;
    if (needle && !deleted) {
      const safe = term => '"' + term.replaceAll('"', '""') + '"';
      const terms = needle.match(/[\p{L}\p{N}]+/gu) ?? [];
      found = new Set();
      if (terms.length) for (const row of this.db.prepare('SELECT key FROM search WHERE search MATCH ?').all(terms.map(term => safe(term) + '*').join(' AND '))) found.add(row.key);
      if ([...needle].length >= 3) for (const row of this.db.prepare('SELECT key FROM substring WHERE text MATCH ?').all(safe(needle))) found.add(row.key);
    }
    const lower = needle.toLowerCase();
    return [...this.notes.values()].filter(note => {
      if (note.deleted !== deleted) return false;
      if (!needle || found?.has(note.id)) return true;
      // Short queries and trash searches fall back to a plain substring check.
      if ([...needle].length >= 3 && !deleted) return false;
      return [note.title, note.body, note.folder, ...note.tags].some(value => value.toLowerCase().includes(lower));
    }).sort((a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id));
  }
  get(id) {
    this.refresh();
    const note = this.notes.get(id);
    if (!note) throw problem(404, 'Note not found');
    return note;
  }
  getSelected(ids) {
    this.refresh();
    return ids.map(id => {
      const note = this.notes.get(id);
      if (!note) throw problem(409, 'A selected note is no longer available');
      return note;
    });
  }
  create(input = {}, preserveTrash = false) {
    const id = randomUUID();
    return this.commit(normalize({...input, parentRevision:undefined, deleted: preserveTrash && input.deleted === true}, id));
  }
  getRevision(id, revision) {
    if (!uuid.test(id) || !hashPattern.test(revision)) throw problem(404, 'Revision not found');
    const path = join(this.root, 'history', id + '.' + revision + '.md');
    if (!plainFile(path) || lstatSync(path).size > 6_500_000) throw problem(404, 'Revision not available');
    const raw = readFileSync(path, 'utf8');
    if (digest(raw) !== revision) throw problem(409, 'Revision checksum mismatch');
    return decode(raw, id, '');
  }
  // Snapshot files per note, oldest first. Built once, then kept current by our own writes.
  historyIndex() {
    if (this.history) return this.history;
    const directory = join(this.root, 'history');
    const index = new Map();
    for (const item of items(directory)) {
      const id = historyName.exec(item.name)?.[1];
      if (!id) continue;
      const time = lstatSync(join(directory, item.name), {throwIfNoEntry: false})?.mtimeMs || 0;
      if (!index.has(id)) index.set(id, []);
      index.get(id).push({name: item.name, time});
    }
    for (const entries of index.values()) entries.sort((a, b) => a.time - b.time);
    this.history = index;
    return index;
  }
  pruneHistory(id) {
    const index = this.historyIndex();
    for (const key of id ? [id] : [...index.keys()]) {
      const entries = index.get(key);
      if (!entries) continue;
      entries.sort((a, b) => a.time - b.time);
      while (entries.length > HISTORY_LIMIT) {
        const oldest = entries.shift();
        try { unlinkSync(join(this.root, 'history', oldest.name)); }
        catch (error) { if (error.code !== 'ENOENT') { entries.unshift(oldest); break; } }
      }
    }
  }
  revisions(id) {
    const current = this.get(id);
    if (current.fileConflict) return [];
    const prefix = id + '.';
    const history = join(this.root, 'history');
    const candidates = items(history).filter(file => file.name.startsWith(prefix) && file.name.endsWith('.md') &&
      hashPattern.test(file.name.slice(prefix.length, -3))).map(file => ({
      name:file.name, time:lstatSync(join(history, file.name), {throwIfNoEntry:false})?.mtimeMs || 0,
    })).sort((left, right) => right.time - left.time);
    // A sync client may have delivered snapshots from another device.
    const known = new Map((this.historyIndex().get(id) || []).map(entry => [entry.name, entry]));
    this.history.set(id, [...candidates].reverse().map(entry => known.get(entry.name) || entry));
    const revisions = [];
    for (const {name} of candidates.slice(0, 200)) {
      try {
        const {revision, parentRevision, updated, title} = this.getRevision(id, name.slice(prefix.length, -3));
        revisions.push({revision, parentRevision, updated, title, current:revision === current.revision});
      } catch { /* An incoming or damaged sync file is not ready to restore. */ }
    }
    const byRevision = new Map(revisions.map(note => [note.revision, note]));
    const parents = new Set(revisions.map(note => note.parentRevision).filter(Boolean));
    const ancestry = revision => {
      const seen = new Set();
      while (revision && !seen.has(revision)) {
        seen.add(revision);
        revision = byRevision.get(revision)?.parentRevision;
      }
      return seen;
    };
    const lineage = ancestry(current.revision);
    return revisions.sort((a, b) => b.updated.localeCompare(a.updated)).map(note => ({
      ...note, alternate: !lineage.has(note.revision) && !parents.has(note.revision) &&
        [...ancestry(note.revision)].some(revision => lineage.has(revision)),
    }));
  }
  purgeExpiredTrash(clock = Date.now()) {
    this.refresh();
    const removed = [];
    for (const note of [...this.notes.values()]) {
      if (!note.deleted || note.fileConflict) continue;
      try {
        if (Date.parse(note.deletedAt) <= clock - trashLifetime) {
          removed.push(this.removeTrashedFile(note));
        }
      } catch (error) {
        if (error.status !== 409) console.error('Trash cleanup failed:', error);
      }
    }
    this.collectAttachments(removed.flat());
    this.pruneHistory();
  }
  deleteForever(id, revision) {
    const note = this.get(id);
    if (!note.deleted || note.fileConflict || note.revision !== revision) {
      throw problem(409, 'Only an unchanged note in Trash can be permanently deleted');
    }
    this.collectAttachments(this.removeTrashedFile(note));
  }
  trashSnapshot(notes) {
    return {count: notes.length, revision: digest(JSON.stringify(notes.map(({id, revision}) => [id, revision])))};
  }
  emptyTrash(revision) {
    const notes = this.list('', true);
    if (this.trashSnapshot(notes).revision !== revision) throw problem(409, 'Trash changed. Review the current count and try again.');
    const deleted = [];
    const candidates = [];
    for (const note of notes) {
      try {
        candidates.push(...this.removeTrashedFile(note));
        deleted.push(note.id);
      } catch (error) {
        if (!error.status) console.error('Trash cleanup failed:', error);
      }
    }
    this.collectAttachments(candidates);
    return {deleted, remaining: notes.length - deleted.length};
  }
  // Remove a trashed note and its snapshots. Returns the attachment hashes it used.
  removeTrashedFile(note) {
    const file = join(this.root, 'notes', note.id + '.md');
    const verify = () => {
      if (!plainFile(file) || digest(readFileSync(file)) !== note.revision) throw problem(409, 'The file changed on disk');
    };
    verify();
    const used = new Set(note.attachments.map(item => item.hash));
    const history = join(this.root, 'history');
    const prefix = note.id + '.';
    for (const item of items(history)) {
      if (item.name.startsWith(prefix) && hashPattern.test(item.name.slice(prefix.length, -3)) && item.name.endsWith('.md')) {
        try {
          const prior = decode(readFileSync(join(history, item.name), 'utf8'), note.id, '');
          for (const attachment of prior.attachments) used.add(attachment.hash);
        } catch { /* A damaged snapshot cannot reference anything we can verify. */ }
        unlinkSync(join(history, item.name));
      }
    }
    this.history?.delete(note.id);
    verify();
    unlinkSync(file);
    this.forget(note.id);
    return [...used];
  }
  // Delete attachments that no remaining note or snapshot mentions. Only files
  // that belonged to the removed notes are candidates, so files arriving from a
  // sync client before their note are never touched.
  collectAttachments(candidates) {
    let pending = new Set(candidates.filter(hash => hashPattern.test(hash)));
    if (!pending.size) return [];
    const still = text => { for (const hash of pending) if (text.includes(hash)) pending.delete(hash); };
    this.refresh();
    for (const note of this.notes.values()) {
      for (const attachment of note.attachments) pending.delete(attachment.hash);
      if (pending.size) still(note.body);
      if (!pending.size) return [];
    }
    for (const name of this.issues) {
      try { still(readFileSync(join(this.root, 'notes', name), 'utf8')); } catch { return []; }
    }
    const directory = join(this.root, 'history');
    for (const item of items(directory)) {
      if (!pending.size) return [];
      if (!item.name.endsWith('.md')) continue;
      try { still(readFileSync(join(directory, item.name), 'utf8')); } catch { /* Unreadable snapshot. */ }
    }
    const removed = [];
    for (const hash of pending) {
      const path = join(this.root, 'files', hash);
      if (!plainFile(path)) continue;
      try { unlinkSync(path); removed.push(hash); } catch { /* Locked by another program; try again next time. */ }
    }
    return removed;
  }
  /** @param {{start: number, first: boolean}} [window] editing window of this save; a new one by default */
  commit(note, window = {start: Date.now(), first: true}) {
    const raw = encode(note);
    const revision = digest(raw);
    this.snapshot(note.id, revision, raw, window);
    atomicWrite(join(this.root, 'notes', note.id + '.md'), raw);
    const saved = {...note, revision};
    this.remember(saved);
    return saved;
  }
  snapshot(id, revision, raw, window) {
    const name = id + '.' + revision + '.md';
    if (existsSync(join(this.root, 'history', name))) return;
    // Build the index before writing, so the new file is not listed twice.
    const entries = this.historyIndex().get(id) || [];
    atomicWrite(join(this.root, 'history', name), raw);
    entries.push({name, time: Date.now(), ...(window ? {start: window.start, first: window.first} : {})});
    this.history.set(id, entries);
    this.pruneHistory(id);
  }
  // The snapshot entry of a revision this process wrote, if it is still on disk.
  ownSnapshot(id, revision) {
    return this.historyIndex().get(id)?.find(entry => entry.start && entry.name === id + '.' + revision + '.md');
  }
  dropSnapshot(id, entry) {
    try { unlinkSync(join(this.root, 'history', entry.name)); }
    catch (error) { if (error.code !== 'ENOENT') return; }
    const entries = this.history?.get(id);
    if (entries) entries.splice(entries.indexOf(entry), 1);
  }
  update(id, patch, revision) {
    this.refresh();
    const previous = this.notes.get(id);
    if (!previous) throw problem(409, 'The file was removed or became unreadable');
    if (previous.fileConflict) throw problem(409, 'Copy this file to a new note before editing');
    if (typeof revision !== 'string' || previous.revision !== revision) throw problem(409, 'The file changed on disk');
    return this.writeUpdate(previous, patch);
  }
  writeUpdate(previous, patch) {
    const {id, revision} = previous;
    const file = join(this.root, 'notes', id + '.md');
    const contents = readFileSync(file);
    if (digest(contents) !== revision) {
      this.refresh();
      throw problem(409, 'The file changed on disk');
    }
    // Keep the on-disk version even if another program or device wrote it.
    this.snapshot(id, revision, contents);
    if (!plainFile(file) || digest(readFileSync(file)) !== revision) throw problem(409, 'The file changed on disk');
    const deleted = patch.deleted ?? previous.deleted;
    const now = Date.now();
    const own = this.ownSnapshot(id, revision);
    // Moving a note in or out of Trash always starts a new window, so the prior version stays.
    const sameWindow = own && deleted === previous.deleted && now - own.start < HISTORY_INTERVAL;
    // An autosave in the middle of a window replaces the previous intermediate snapshot.
    const intermediate = sameWindow && !own.first;
    const parentRevision = intermediate && previous.parentRevision ? previous.parentRevision : revision;
    const updated = new Date(now).toISOString();
    const deletedAt = deleted === true ? previous.deletedAt || updated : null;
    const saved = this.commit(normalize({...previous, ...patch, parentRevision, deleted, deletedAt, created: previous.created, updated}, id),
      sameWindow ? {start: own.start, first: false} : {start: now, first: true});
    if (intermediate && saved.revision !== revision) this.dropSnapshot(id, own);
    return saved;
  }
  applyToNotes(input) {
    const ids = selectionIds(input.ids);
    const {action, value} = input;
    if (!['favorites', 'trash', 'folder', 'tag'].includes(action)) throw problem(400, 'Unknown note action');
    const folder = action === 'folder' ? folderName(value) : '';
    const tag = action === 'tag' ? cleanText(value, 80) : '';
    if (action === 'tag' && (!tag || tag !== value || /[\x00-\x1f\x7f]/.test(tag))) throw problem(400, 'Invalid tag');
    this.refresh();
    let changed = 0;
    let skipped = 0;
    for (const id of ids) {
      const note = this.notes.get(id);
      if (!note || note.deleted || (action === 'tag' && !note.tags.includes(tag) && note.tags.length >= 100)) {
        skipped++;
        continue;
      }
      let patch;
      if (action === 'trash') patch = {deleted: true};
      if (action === 'favorites' && !note.favorite) patch = {favorite: true};
      if (action === 'folder' && note.folder !== folder) patch = {folder};
      if (action === 'tag' && !note.tags.includes(tag)) patch = {tags: [...note.tags, tag]};
      if (!patch) continue;
      try {
        this.writeUpdate(note, patch);
        changed++;
      } catch (error) {
        if (!error.status && !['ENOENT', 'EPERM', 'EACCES', 'EBUSY', 'ENOSPC'].includes(error.code)) console.error(error);
        skipped++;
      }
    }
    return {changed, skipped};
  }
  addFile(name, bytes) {
    const hash = digest(bytes);
    const target = join(this.root, 'files', hash);
    if (!plainFile(target) || digest(readFileSync(target)) !== hash) atomicWrite(target, bytes);
    return {name: safeName(name), hash};
  }
  readFile(hash) {
    const path = join(this.root, 'files', hash);
    if (!hashPattern.test(hash) || !plainFile(path)) throw problem(404, 'Attachment unavailable');
    const bytes = readFileSync(path);
    if (digest(bytes) !== hash) throw problem(409, 'Attachment checksum mismatch');
    return bytes;
  }
  fileSize(hash) {
    const path = join(this.root, 'files', hash);
    if (!hashPattern.test(hash) || !plainFile(path)) throw problem(404, 'Attachment unavailable');
    return lstatSync(path).size;
  }
  filePath(hash) {
    if (!hashPattern.test(hash)) throw problem(404, 'Attachment unavailable');
    return join(this.root, 'files', hash);
  }
}
