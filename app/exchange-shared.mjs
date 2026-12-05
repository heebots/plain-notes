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
    if (candidates.length !== 1 || ['.md', '.html', '.htm', '.enex', '.zip'].includes(extension(candidates[0]))) return;
    const asset = candidates[0];
    if (!found.has(asset)) found.set(asset, add(basename(asset), entries.get(asset)));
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

// --- Google Keep (Google Takeout) -------------------------------------------------------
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
const oneLine = value => String(value ?? '').replace(/\s*\n\s*/g, ' ').trim();

/**
 * @param {any} json a Keep note @param {string} name its path in the upload
 * @param {Map<string, Uint8Array>} entries every uploaded file, for attachments
 * @param {(name: string, bytes: Uint8Array) => {name: string, hash: string}} add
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

// --- Microsoft Word (.docx) -----------------------------------------------------------
// A .docx is a ZIP of XML. This reads the main text: headings, paragraphs, bold, italic and
// struck-through text, links, bulleted and numbered lists, tables and pictures. Page layout,
// comments, tracked changes, footnotes and fonts are left out.

const xmlAttr = (attrs, name) => attrs.match(new RegExp('(?:^|\\s)' + name.replace(':', '\\:') + '="([^"]*)"'))?.[1];
const escapeMarkdown = (value, inTable = false) => value.replace(inTable ? /([\\`*_[\]|])/g : /([\\`*_[\]])/g, '\\$1');
const decodeXml = value => entities(value);

/** Relationship ids (rId…) to targets, from a .rels file. */
function relationships(xml) {
  const map = new Map();
  for (const match of String(xml || '').matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = xmlAttr(match[1], 'Id'), target = xmlAttr(match[1], 'Target');
    if (id && target) map.set(id, {target: decodeXml(target), external: xmlAttr(match[1], 'TargetMode') === 'External'});
  }
  return map;
}
/** For each numbering id and level, whether the list is numbered or bulleted. */
function numbering(xml) {
  const abstract = new Map();
  for (const match of String(xml || '').matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const levels = new Map();
    for (const level of match[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      levels.set(level[1], /<w:numFmt\b[^>]*w:val="bullet"/.test(level[2]) ? 'bullet' : 'number');
    }
    abstract.set(match[1], levels);
  }
  const map = new Map();
  for (const match of String(xml || '').matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const id = match[2].match(/<w:abstractNumId\b[^>]*w:val="(\d+)"/)?.[1];
    if (id) map.set(match[1], abstract.get(id) || new Map());
  }
  return map;
}

/** Style ids to their English names and any list they carry (Word in other languages uses ids such as "1"). */
function styles(xml) {
  const map = new Map();
  for (const match of String(xml || '').matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = xmlAttr(match[1], 'w:styleId');
    if (!id) continue;
    const numId = match[2].match(/<w:numId\b[^>]*w:val="(\d+)"/)?.[1];
    map.set(id, {name: (match[2].match(/<w:name\b[^>]*w:val="([^"]*)"/)?.[1] || id).toLowerCase(), basedOn: match[2].match(/<w:basedOn\b[^>]*w:val="([^"]*)"/)?.[1],
      list: numId && numId !== '0' ? {id: numId, level: match[2].match(/<w:ilvl\b[^>]*w:val="(\d+)"/)?.[1] || '0'} : null});
  }
  return map;
}

/**
 * @param {Map<string, Uint8Array>} files the .docx unzipped
 * @param {string} fallback title when the document has none
 * @param {(name: string, bytes: Uint8Array) => {name: string, hash: string}} add
 * @returns {ImportNote}
 */
export function docxNote(files, fallback, add) {
  const read = path => files.has(path) ? text(/** @type {Uint8Array} */ (files.get(path))) : '';
  const document = read('word/document.xml');
  if (!document.includes('<w:body')) throw problem(400, 'This Word file has no readable document');
  const rels = relationships(read('word/_rels/document.xml.rels'));
  const lists = numbering(read('word/numbering.xml'));
  const styleMap = styles(read('word/styles.xml'));
  const styleOf = id => {
    for (let at = id, hops = 0; at && hops < 5; at = styleMap.get(at)?.basedOn, hops++) {
      const name = styleMap.get(at)?.name || at.toLowerCase();
      if (/^(heading\s?\d|title|subtitle|quote|intense quote)$/.test(name)) return name;
    }
    return styleMap.get(id)?.name || id.toLowerCase();
  };
  const coreTitle = decodeXml(read('docProps/core.xml').match(/<dc:title>([^<]*)<\/dc:title>/)?.[1] || '').trim();
  const attachments = [];
  const pictures = new Map();
  const picture = id => {
    if (pictures.has(id)) return pictures.get(id);
    const rel = rels.get(id);
    const path = rel && !rel.external ? normalize(join('word', rel.target)) : '';
    const bytes = path && files.get(path);
    const result = bytes ? add(basename(path), bytes) : null;
    if (result) attachments.push(result);
    pictures.set(id, result);
    return result;
  };

  /** @type {string[]} */ const blocks = [];
  let firstHeading = '', lastWasList = false;
  /** @type {{text: string, style: string, list: {id: string, level: string, kind?: string} | null} | null} */ let paragraph = null;
  /** @type {{text: string, bold: boolean, italic: boolean, strike: boolean} | null} */ let run = null;
  /** @type {{id: string, text: string} | null} */ let link = null;
  /** @type {string[][][] | null} */ let table = null;
  let row = null, cell = null, depth = 0;
  const finishRun = () => {
    if (!run || !paragraph) return;
    let value = run.text;
    if (value.trim()) {
      const lead = value.match(/^\s*/)[0], trail = value.match(/\s*$/)[0];
      let core = escapeMarkdown(value.trim(), Boolean(cell));
      if (run.strike) core = '~~' + core + '~~';
      if (run.italic) core = '*' + core + '*';
      if (run.bold) core = '**' + core + '**';
      value = lead + core + trail;
    }
    if (link) link.text += value; else paragraph.text += value;
    run = null;
  };
  const finishParagraph = () => {
    finishRun();
    if (!paragraph) return;
    const content = paragraph.text.replace(/[ \t]+$/g, '');
    if (cell) { cell.push(content.trim()); paragraph = null; return; }
    const style = styleOf(paragraph.style);
    const heading = style.match(/^heading\s?(\d)$/)?.[1] || (style === 'title' ? '1' : style === 'subtitle' ? '2' : '');
    if (!paragraph.list && styleMap.get(paragraph.style)?.list) paragraph.list = styleMap.get(paragraph.style).list;
    if (!paragraph.list && /^list (bullet|number)/.test(style)) paragraph.list = {id: '', level: '0', kind: style.includes('number') ? 'number' : 'bullet'};
    if (!content.trim()) { paragraph = null; return; }
    if (!paragraph.list) lastWasList = false;
    if (heading) {
      const plain = content.replace(/[*~\\]/g, '').trim();
      if (!firstHeading) firstHeading = plain;
      blocks.push('#'.repeat(Math.min(6, Number(heading))) + ' ' + content.trim());
    } else if (paragraph.list) {
      const kind = lists.get(paragraph.list.id)?.get(paragraph.list.level) || paragraph.list.kind || 'bullet';
      const item = '  '.repeat(Number(paragraph.list.level) || 0) + (kind === 'number' ? '1. ' : '- ') + content.trim();
      // Items of one list stay together: a blank line between them would start a new list.
      if (lastWasList && blocks.length) blocks[blocks.length - 1] += '\n' + item; else blocks.push(item);
      paragraph = null;
      lastWasList = true;
      return;
    } else if (/quote/.test(style)) {
      blocks.push('> ' + content.trim());
    } else {
      blocks.push(content.replace(/^([#>])/, '\\$1').replace(/^(\d+)\. /, '$1\\. '));
    }
    paragraph = null;
  };

  for (const match of document.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    const [, closing, tag, attrs = '', selfClosing, chars] = match;
    if (chars !== undefined) {
      if (run && depth === 1) run.text += decodeXml(chars);
      continue;
    }
    if (tag === 'w:t' || tag === 'w:delText' || tag === 'w:instrText') {
      // Only w:t carries visible text; deleted text and field codes are skipped.
      depth = closing || selfClosing ? 0 : tag === 'w:t' ? 1 : 2;
      continue;
    }
    if (closing) {
      if (tag === 'w:r') finishRun();
      else if (tag === 'w:p') finishParagraph();
      else if (tag === 'w:hyperlink' && link) {
        finishRun();
        const url = rels.get(link.id)?.target || '';
        if (paragraph) paragraph.text += /^https?:\/\//.test(url) && link.text.trim() ? '[' + link.text.trim() + '](' + url + ')' : link.text;
        link = null;
      } else if (tag === 'w:tc' && row && cell) { row.push(cell); cell = null; }
      else if (tag === 'w:tr' && table && row) { table.push(row); row = null; }
      else if (tag === 'w:tbl' && table) {
        lastWasList = false;
        const rows = table.map(cells => cells.map(lines => lines.filter(Boolean).join(' ')));
        const width = Math.max(1, ...rows.map(cells => cells.length));
        if (rows.length) {
          const line = cells => '| ' + Array.from({length: width}, (_, at) => cells[at] || ' ').join(' | ') + ' |';
          blocks.push([line(rows[0]), '| ' + Array(width).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n'));
        }
        table = null;
      }
      continue;
    }
    switch (tag) {
      case 'w:p': paragraph = {text: '', style: '', list: null}; break;
      case 'w:pStyle': if (paragraph) paragraph.style = xmlAttr(attrs, 'w:val') || ''; break;
      case 'w:numPr': if (paragraph) paragraph.list = {id: '', level: '0'}; break;
      case 'w:ilvl': if (paragraph?.list) paragraph.list.level = xmlAttr(attrs, 'w:val') || '0'; break;
      case 'w:numId': if (paragraph?.list) { paragraph.list.id = xmlAttr(attrs, 'w:val') || ''; if (paragraph.list.id === '0') paragraph.list = null; } break;
      case 'w:r': run = {text: '', bold: false, italic: false, strike: false}; break;
      case 'w:b': if (run) run.bold = !/^(0|false)$/.test(xmlAttr(attrs, 'w:val') || ''); break;
      case 'w:i': if (run) run.italic = !/^(0|false)$/.test(xmlAttr(attrs, 'w:val') || ''); break;
      case 'w:strike': if (run) run.strike = !/^(0|false)$/.test(xmlAttr(attrs, 'w:val') || ''); break;
      case 'w:tab': if (run) run.text += ' '; break;
      case 'w:br': if (run && paragraph) run.text += '  \n'; break;
      case 'w:hyperlink': finishRun(); link = {id: xmlAttr(attrs, 'r:id') || '', text: ''}; break;
      case 'a:blip': {
        const found = picture(xmlAttr(attrs, 'r:embed') || '');
        if (found && paragraph) { finishRun(); paragraph.text += '![' + found.name + '](attachment:' + found.hash + ')'; }
        break;
      }
      case 'w:tbl': table = []; break;
      case 'w:tr': if (table) row = []; break;
      case 'w:tc': if (row) cell = []; break;
    }
  }
  return {title: coreTitle || firstHeading || fallback, body: blocks.join('\n\n'), attachments};
}

// --- Simplenote, Day One, TextBundle (Bear, Ulysses, Craft, iA Writer) -------------------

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
 * @param {(name: string, bytes: Uint8Array) => {name: string, hash: string}} add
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
