import { posix } from 'node:path';
import { createHash } from 'node:crypto';
import { decode, digest, encode, folderMarker, folderRecord, problem } from './vault.mjs';
import { unzip, zipChunks, MAX_ARCHIVE, MAX_IMPORT } from './zip.mjs';
import { cleanRichMarkup, richPrefix } from '../app/rich-format.mjs';
import { writeTableBlock } from '../app/table-format.mjs';

function text(bytes) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}
const extension = name => posix.extname(name).toLowerCase();
const titleOf = name => posix.basename(name, posix.extname(name));
/**
 * @typedef {{title: string, body: string, folder?: string, tags?: string[],
 * created?: string, updated?: string, source?: string, deleted?: boolean,
 * attachments?: {name: string, hash: string}[]}} ImportNote
 */
const date = (root, tag) => field(root, tag).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');
export function entities(value) {
  const names = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (full, key) => {
    if (key in names) return names[key];
    if (!key.startsWith('#')) return full;
    const point = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return point <= 0x10ffff && point !== 0 ? String.fromCodePoint(point) : full;
  });
}
export function htmlToMarkdown(html) {
  return entities(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(h[1-6])\b[^>]*>/gi, (_, tag) => '\n\n' + '#'.repeat(Number(tag[1])) + ' ')
    .replace(/<\/h[1-6]\s*>|<\/(?:p|div|ul|ol|blockquote|pre)\s*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(?:strong|b)\b[^>]*>/gi, '**')
    .replace(/<\/?(?:em|i)\b[^>]*>/gi, '*')
    .replace(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => '[' + label + '](' + href.replaceAll(' ', '%20') + ')')
    .replace(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi, (_, src) => '![Image](' + src.replaceAll(' ', '%20') + ')')
    .replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}
const todoMark = checked => '@@PLAINNOTES' + (checked ? 'DONE' : 'OPEN') + '@@';
const todoTag = /<en-todo\b([^>]*)\/?>(?:\s*<\/en-todo>)?/gi;
const isChecked = attributes => /\bchecked\s*=\s*["']?true/i.test(attributes);
function cellText(html) {
  return entities(html
    .replace(todoTag, (_, attributes) => isChecked(attributes) ? '☑ ' : '☐ ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
// Evernote content (ENML) carries checkboxes and tables that plain HTML conversion
// would flatten. Keep them as Plain Notes task lines and table blocks.
export function enmlToMarkdown(html) {
  const tables = [];
  let source = html;
  const innermost = /<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table\s*>/i;
  for (let guard = 0; guard < 2000 && innermost.test(source); guard++) {
    source = source.replace(innermost, (_, inner) => {
      const rows = [...inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(row =>
        [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]\s*>/gi)].map(cell =>
          cellText(cell[1].replace(/@@PLAINNOTESTABLE(\d+)@@/g, (_, n) => tables[Number(n)].text))));
      const width = Math.max(0, ...rows.map(row => row.length));
      const index = tables.length;
      if (!width) {
        tables.push({block: '', text: ''});
      } else {
        const grid = rows.filter(row => row.length).map(row => [...row, ...Array(width - row.length).fill('')]);
        const [headers, ...body] = grid.length > 1 ? grid : [Array(width).fill(''), ...grid];
        tables.push({block: writeTableBlock(headers, body), text: grid.map(row => row.join(' ')).join('\n')});
      }
      return '<div>@@PLAINNOTESTABLE' + index + '@@</div>';
    });
  }
  source = source.replace(todoTag, (_, attributes) => todoMark(isChecked(attributes)));
  let markdown = htmlToMarkdown(source)
    .replace(/^[ \t]*@@PLAINNOTES(DONE|OPEN)@@[ \t]*/gm, (_, state) => state === 'DONE' ? '- [x] ' : '- [ ] ')
    .replace(/@@PLAINNOTES(DONE|OPEN)@@/g, (_, state) => state === 'DONE' ? '☑ ' : '☐ ');
  // Consecutive checklist items form one to-do table, so drop the blank lines between them.
  markdown = markdown.replace(/^(- \[[ x]\] .*)\n\n(?=- \[[ x]\] )/gm, '$1\n').replace(/^(- \[[ x]\] .*)\n\n(?=- \[[ x]\] )/gm, '$1\n');
  return markdown.replace(/@@PLAINNOTESTABLE(\d+)@@/g, (_, n) => tables[Number(n)]?.block ?? '').replace(/\n{3,}/g, '\n\n').trim();
}
function fields(xml, tag, balanced = false) {
  // Scan tags rather than characters. CDATA and comments are opaque.
  const pieces = new RegExp('<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|<!--[\\s\\S]*?-->|<(/?)' + tag + '(?:\\s[^>]*)?>', 'gi');
  const output = [];
  let start = -1;
  for (const match of xml.matchAll(pieces)) {
    if (match[1] === undefined) continue;
    if (match[1] === '' && !match[0].endsWith('/>')) {
      if (balanced && start >= 0) throw problem(400, 'Invalid ENEX document');
      start = match.index + match[0].length;
    } else if (match[1] === '/') {
      if (start < 0) {
        if (balanced) throw problem(400, 'Invalid ENEX document');
      } else {
        output.push(xml.slice(start, match.index));
        start = -1;
      }
    }
  }
  if (balanced && start >= 0) throw problem(400, 'Invalid ENEX document');
  return output;
}
const field = (xml, tag) => {
  const value = fields(xml, tag)[0]?.trim() || '';
  return value.startsWith('<![CDATA[') ? value.slice(9, -3).replaceAll(']]]]><![CDATA[>', ']]>') : entities(value);
};
function enex(xml, add) {
  const roots = fields(xml, 'en-export', true);
  if (roots.length !== 1) throw problem(400, 'Invalid ENEX document');
  return fields(roots[0], 'note', true).map(note => {
    const media = new Map();
    for (const resource of fields(note, 'resource')) {
      const raw = field(resource, 'data').replace(/\s/g, '');
      if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) continue;
      const buffer = Buffer.from(raw, 'base64');
      const mime = field(resource, 'mime');
      const attachment = add(field(resource, 'file-name') || 'attachment.' + (mime.split('/')[1] || 'bin'), buffer);
      media.set(importMd5(buffer), {attachment, isImage: /^image\/(png|gif|jpeg|webp)$/i.test(mime)});
    }
    const body = enmlToMarkdown(field(note, 'content').replace(/<en-media\b[^>]*\bhash=["']([a-f0-9]+)["'][^>]*>/gi, (_, hash) => {
      const file = media.get(hash.toLowerCase());
      return file ? (file.isImage ? '!' : '') + '[Attachment](attachment:' + file.attachment.hash + ')' : '[Missing attachment]';
    }));
    return {title: field(note, 'title'), body, attachments: [...media.values()].map(file => file.attachment), tags: fields(note, 'tag').map(entities), created: date(note, 'created'), updated: date(note, 'updated'), source: field(note, 'source-url')};
  });
}
// Evernote uses MD5 as the reference key inside ENML, not for storage integrity.
const importMd5 = bytes => createHash('md5').update(bytes).digest('hex');

function markdown(source, fallback) {
  if (source.startsWith('<!-- plain-notes ')) return decode(source, undefined, fallback);
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  const properties = new Map();
  if (match) {
    let current = '';
    for (const line of match[1].split(/\r?\n/)) {
      const field = line.match(/^([\w-]+):\s*(.*?)\s*$/);
      const item = line.match(/^\s*-\s+(.+)$/);
      if (field) {
        current = field[1].toLowerCase();
        properties.set(current, field[2].replace(/^["']|["']$/g, ''));
      } else if (item && current === 'tags') {
        properties.set(current, [properties.get(current), item[1]].filter(Boolean).join(','));
      }
    }
    source = source.slice(match[0].length);
  }
  return {
    title: properties.get('title') || source.match(/^#\s+(.+)$/m)?.[1] || fallback,
    body: source,
    tags: (properties.get('tags') || '').replace(/^\[|\]$/g, '').split(',').map(tag => tag.trim().replace(/^["']|["']$/g, '')).filter(Boolean),
    created: properties.get('created') || properties.get('date') || properties.get('created_at'),
    updated: properties.get('updated') || properties.get('modified'),
    source: properties.get('source') || properties.get('url'),
  };
}
function localLinks(note, name, entries, add) {
  const found = new Map();
  function resolve(href) {
    try { href = decodeURIComponent(href.replace(/^<|>$/g, '')); } catch { return; }
    if (!href || href.startsWith('/') || /^[\w-]+:/.test(href)) return;
    const path = posix.normalize(posix.join(posix.dirname(name), href));
    const candidates = entries.has(path) ? [path] : [...entries.keys()].filter(key => posix.basename(key) === href);
    if (candidates.length !== 1 || ['.md', '.html', '.htm', '.enex', '.zip'].includes(extension(candidates[0]))) return;
    const asset = candidates[0];
    if (!found.has(asset)) found.set(asset, add(posix.basename(asset), entries.get(asset)));
    return found.get(asset);
  }
  note.body = note.body.replace(/(!?\[[^\]\n]*\])\(([^)\n]+)\)/g, (full, label, href) => {
    const file = resolve(href);
    return file ? label + '(attachment:' + file.hash + ')' : full;
  }).replace(/!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, (full, href) => {
    const file = resolve(href);
    return file ? '![' + file.name + '](attachment:' + file.hash + ')' : full;
  });
  let fenced = false;
  note.body = note.body.split(/\r?\n/).map(line => {
    if (/^\s*\x60{3}/.test(line)) { fenced = !fenced; return line; }
    if (fenced || !line.startsWith(richPrefix)) return line;
    return richPrefix + cleanRichMarkup(line.slice(richPrefix.length), (_hash, href) => {
      const file = resolve(href);
      return file ? 'attachment:' + file.hash : '';
    }).replaceAll('\n', '&#10;');
  }).join('\n');
  note.attachments = [...found.values()];
}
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
      const imported = enex(text(bytes), add);
      if (enexNotebooks) for (const note of imported) Object.assign(note, {folder:titleOf(name)});
      notes.push(...imported);
      continue;
    }
    if (!['.md', '.markdown', '.txt', '.html', '.htm'].includes(ext)) continue;
    if (name.startsWith('__MACOSX/') || posix.basename(name).startsWith('._')) continue;
    if (bytes.length > 6_500_000) throw problem(413, 'Imported note exceeds size limit');
    const raw = text(bytes);
    /** @type {ImportNote} */
    let note;
    if (ext === '.md' || ext === '.markdown') note = markdown(raw, titleOf(name));
    else if (ext === '.txt') note = {title: titleOf(name), body: raw};
    else note = {
      title: entities(raw.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || raw.match(/<h1[^>]*>([^<]*)<\/h1>/i)?.[1] || titleOf(name)),
      body: htmlToMarkdown(raw),
    };
    if (raw.startsWith('<!-- plain-notes ')) {
      for (const file of note.attachments) {
        const blob = entries.get('files/' + file.hash) || entries.get(posix.join(posix.dirname(name), '../files', file.hash));
        if (blob && digest(blob) === file.hash) add(file.name, blob);
        else {
          try { vault.readFile(file.hash); } catch { throw problem(400, 'Plain Notes attachment is missing or corrupt: ' + file.name); }
        }
      }
    } else {
      if (posix.dirname(name) !== '.') note.folder = posix.dirname(name);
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
