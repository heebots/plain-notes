// Microsoft Word (.docx) import. A .docx is a ZIP of XML; this reads it with regular
// expressions instead of DOMParser so the same code runs in Node tests.
import { basename, join, normalize, text, entities } from './exchange-shared.mjs';
import { problem } from './note-format.mjs';

/** @typedef {import('./exchange-shared.mjs').ImportNote} ImportNote */

// This reads the main text: headings, paragraphs, bold, italic and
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
