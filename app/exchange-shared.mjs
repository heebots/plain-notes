// Import parsing for Plain Notes (used by app/web-exchange.mjs): Evernote ENEX, Notion and Obsidian exports, Markdown, text
// and HTML. Pure JavaScript with no Node or browser APIs beyond TextDecoder and atob.
import { problem } from './note-format.mjs';
import { cleanRichMarkup, richPrefix } from './rich-format.mjs';
import { writeTableBlock } from './table-format.mjs';

// POSIX-style path helpers for archive entry names (always "/"-separated).
export function extname(name) {
  const base = basename(name);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot) : '';
}
export function basename(name, ext = '') {
  const base = name.replace(/\/+$/, '').split('/').pop() || '';
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base;
}
export function dirname(name) {
  const trimmed = name.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index < 0 ? '.' : index === 0 ? '/' : trimmed.slice(0, index);
}
export function normalize(path) {
  const absolute = path.startsWith('/');
  const output = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && output.length && output.at(-1) !== '..') output.pop();
    else if (part !== '..' || !absolute) output.push(part);
  }
  return (absolute ? '/' : '') + output.join('/') || (absolute ? '/' : '.');
}
export const join = (...parts) => normalize(parts.filter(Boolean).join('/'));
export function base64Bytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function text(bytes) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}
export const extension = name => extname(name).toLowerCase();
export const titleOf = name => basename(name, extname(name));
/**
 * @typedef {{title: string, body: string, folder?: string, tags?: string[],
 * created?: string, updated?: string, source?: string, deleted?: boolean, favorite?: boolean,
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
// Remove a pattern until none is left, so that nested pieces like "<scr<script>ipt>" or
// "<!<!---->--" cannot leave a fragment behind after one pass. The result is note text,
// which the editor always shows as text, never as HTML.
function strip(value, pattern, replacement = '') {
  for (let guard = 0; guard < 100; guard++) {
    const next = value.replace(pattern, replacement);
    if (next === value) return next;
    value = next;
  }
  return value.replace(/[<>]/g, '');
}
export function htmlToMarkdown(html) {
  const cleaned = strip(strip(html, /<!--[\s\S]*?-->/g), /<(script|style|head|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi);
  return entities(strip(cleaned
    .replace(/<(h[1-6])\b[^>]*>/gi, (_, tag) => '\n\n' + '#'.repeat(Number(tag[1])) + ' ')
    .replace(/<\/h[1-6]\s*>|<\/(?:p|div|ul|ol|blockquote|pre)\s*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(?:strong|b)\b[^>]*>/gi, '**')
    .replace(/<\/?(?:em|i)\b[^>]*>/gi, '*')
    .replace(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => '[' + label + '](' + href.replaceAll(' ', '%20') + ')')
    .replace(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi, (_, src) => '![Image](' + src.replaceAll(' ', '%20') + ')'),
  /<[^>]+>/g)).replace(/\n{3,}/g, '\n\n').trim();
}
const todoMark = checked => '@@PLAINNOTES' + (checked ? 'DONE' : 'OPEN') + '@@';
const todoTag = /<en-todo\b([^>]*)\/?>(?:\s*<\/en-todo>)?/gi;
const isChecked = attributes => /\bchecked\s*=\s*["']?true/i.test(attributes);
function cellText(html) {
  return entities(strip(html
    .replace(todoTag, (_, attributes) => isChecked(attributes) ? '☑ ' : '☐ ')
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>/gi, '\n'), /<[^>]+>/g))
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
export function enex(xml, add, md5) {
  const roots = fields(xml, 'en-export', true);
  if (roots.length !== 1) throw problem(400, 'Invalid ENEX document');
  return fields(roots[0], 'note', true).map(note => {
    const media = new Map();
    for (const resource of fields(note, 'resource')) {
      const raw = field(resource, 'data').replace(/\s/g, '');
      if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) continue;
      const buffer = base64Bytes(raw);
      const mime = field(resource, 'mime');
      const attachment = add(field(resource, 'file-name') || 'attachment.' + (mime.split('/')[1] || 'bin'), buffer);
      media.set(md5(buffer), {attachment, isImage: /^image\/(png|gif|jpeg|webp)$/i.test(mime)});
    }
    const body = enmlToMarkdown(field(note, 'content').replace(/<en-media\b[^>]*\bhash=["']([a-f0-9]+)["'][^>]*>/gi, (_, hash) => {
      const file = media.get(hash.toLowerCase());
      return file ? (file.isImage ? '!' : '') + '[Attachment](attachment:' + file.attachment.hash + ')' : '[Missing attachment]';
    }));
    return {title: field(note, 'title'), body, attachments: [...media.values()].map(file => file.attachment), tags: fields(note, 'tag').map(entities), created: date(note, 'created'), updated: date(note, 'updated'), source: field(note, 'source-url')};
  });
}

export function markdown(source, fallback, decode) {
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
        let value = field[2];
        if (/^".*"$/.test(value)) { try { value = JSON.parse(value); } catch { value = value.slice(1, -1); } }
        properties.set(current, value.replace(/^'|'$/g, ''));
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
    ...(/^(true|yes)$/i.test(properties.get('favorite') || properties.get('pinned') || '') ? {favorite: true} : {}),
  };
}
export function localLinks(note, name, entries, add) {
  const found = new Map();
  function resolve(href) {
    try { href = decodeURIComponent(href.replace(/^<|>$/g, '')); } catch { return; }
    if (!href || href.startsWith('/') || /^[\w-]+:/.test(href)) return;
    const path = normalize(join(dirname(name), href));
    const candidates = entries.has(path) ? [path] : [...entries.keys()].filter(key => basename(key) === href);
    if (candidates.length !== 1) return;
    const asset = candidates[0];
    // A linked page is a note of its own, unless it sits in an attachments folder.
    const inAttachments = /(^|\/)(attachments|assets|_resources|resources)\//i.test(asset);
    if (!inAttachments && ['.md', '.markdown', '.html', '.htm', '.enex', '.zip'].includes(extension(asset))) return;
    if (!found.has(asset)) found.set(asset, add(basename(asset), entries.get(asset), asset));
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

/** Text on one line: line breaks become spaces. */
export const oneLine = value => String(value ?? '').replace(/\s*\n\s*/g, ' ').trim();
