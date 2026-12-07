// Rendering notes for export as Markdown, plain text or HTML (used by app/web-exchange.mjs).
import { decodeTableCell, readTableBlock } from './table-format.mjs';
import { cleanRichMarkup, richPlainText, richPrefix } from './rich-format.mjs';

export const types = new Map([
  ['md', 'text/markdown; charset=utf-8'],
  ['txt', 'text/plain; charset=utf-8'],
  ['html', 'text/html; charset=utf-8'],
]);
export const zipType = 'application/zip';
export const namePart = value => value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 116).replace(/[ .]+$/, '') || 'file';
const escape = value => value.replace(/[&<>"']/g, match => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[match]);
const mdLabel = value => value.replace(/[\[\]\r\n]/g, ' ');
const attachmentLink = /(!?)\[([^\]\n]*)\]\(attachment:([a-f0-9]{64})\)/g;
function publicUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function htmlText(source, localUrls, depth = 0) {
  if (depth >= 24) return escape(source);
  const tokens = /(!?)\[([^\]\n]+)\]\(([^)\n]+)\)|\x60([^\x60\n]+)\x60|\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|<u>(.+?)<\/u>|<span style="color:\s*(#[a-f0-9]{6})">(.+?)<\/span>/gi;
  let result = '';
  let start = 0;
  for (const token of source.matchAll(tokens)) {
    result += escape(source.slice(start, token.index));
    start = token.index + token[0].length;
    const [, image, label, url, code, combined, bold, italic, strike, underline, color, colored] = token;
    if (label) {
      const href = localUrls.has(url) ? url : publicUrl(url);
      result += image && localUrls.has(url) ? '<img src="' + escape(url) + '" alt="' + escape(label) + '">' :
        href ? '<a href="' + escape(href) + '">' + escape(label) + '</a>' : escape(label);
    } else if (code) result += '<code>' + escape(code) + '</code>';
    else if (combined) result += '<strong><em>' + htmlText(combined, localUrls, depth + 1) + '</em></strong>';
    else if (color) result += '<span style="color:' + color + '">' + htmlText(colored, localUrls, depth + 1) + '</span>';
    else {
      const tag = bold ? 'strong' : italic ? 'em' : strike ? 's' : 'u';
      result += '<' + tag + '>' + htmlText(bold || italic || strike || underline, localUrls, depth + 1) + '</' + tag + '>';
    }
  }
  return result + escape(source.slice(start));
}
function htmlDocument(title, body, localUrls) {
  let fenced = false;
  const lines = body.split(/\r?\n/);
  const sections = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*\x60{3}/.test(line)) {
      fenced = !fenced;
      sections.push(fenced ? '<pre><code>' : '</code></pre>');
      continue;
    }
    if (fenced) { sections.push(escape(line)); continue; }
    if (line.startsWith(richPrefix)) { sections.push(line.slice(richPrefix.length)); continue; }
    const table = readTableBlock(lines, index);
    if (table) {
      const renderCell = value => htmlText(decodeTableCell(value), localUrls);
      const head = table.headers.map(cell => '<th>' + renderCell(cell) + '</th>').join('');
      const rows = table.rows.map(row => '<tr>' + row.map((cell, column) =>
        '<td>' + (table.todo && column === 0 ? (cell.toLowerCase() === '[x]' ? '☑' : '☐') : renderCell(cell)) + '</td>').join('') + '</tr>').join('');
      sections.push('<table><thead><tr>' + head + '</tr></thead><tbody>' + rows + '</tbody></table>');
      index = table.end;
      continue;
    }
    const task = line.match(/^\s*[-+*]\s+\[([ xX])\](?:[ \t]+(.*))?$/);
    if (task) { sections.push((task[1].toLowerCase() === 'x' ? '☑ ' : '☐ ') + htmlText(task[2] || '', localUrls)); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(6, heading[1].length + 1);
      sections.push('<h' + level + '>' + htmlText(heading[2], localUrls) + '</h' + level + '>');
    } else sections.push(htmlText(line, localUrls));
  }
  const content = sections.join('\n');
  return '<!doctype html>\n<html lang="und"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' file:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>' + escape(title) + '</title><style>main{max-width:720px;margin:3rem auto;padding:0 1rem;font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}.' +
    'body{white-space:pre-wrap}pre{white-space:pre-wrap;background:#f3f5f7;padding:1rem}h2,h3,h4,h5,h6{margin:.7rem 0 .25rem}img{max-width:100%;height:auto}table{border-collapse:collapse}th,td{padding:.25rem .4rem;border:1px solid #cfd8e2;text-align:start}</style>' +
    '<main><h1>' + escape(title) + '</h1><div class="body">' + content + (fenced ? '</code></pre>' : '') + '</div></main></html>\n';
}
function plainText(body) {
  const lines = body.split(/\r?\n/);
  const output = [];
  let fenced = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*\x60{3}/.test(line)) { fenced = !fenced; continue; }
    if (!fenced && line.startsWith(richPrefix)) {
      output.push(richPlainText(line.slice(richPrefix.length)));
      continue;
    }
    const table = fenced ? null : readTableBlock(lines, index);
    if (table) {
      for (const row of [table.headers, ...table.rows]) output.push(row.map(cell => decodeTableCell(cell).replaceAll('\n', ' / ')).join('\t'));
      index = table.end;
    } else output.push(line);
  }
  return output.join('\n')
    .replace(/<\/?u>|<span style="color:\s*#[a-f0-9]{6}">|<\/span>/gi, '')
    .replace(/^(?:#{1,6}|>)\s+([^\r\n]+)/gm, '$1')
    .replace(/!?\[([^\]\n]+)\]\(([^)\n]+)\)/g, '$1 ($2)')
    .replace(/\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\x60([^\x60\n]+)\x60|~~([^~\n]+)~~/g, (_, a, b, c, d, e) => a || b || c || d || e);
}
export function renderNote(note, format, paths) {
  const title = note.title.replace(/[\r\n]+/g, ' ') || 'Untitled note';
  const linked = new Set();
  let fenced = false;
  const body = note.body.split(/\r?\n/).map(line => {
    if (/^\s*\x60{3}/.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    if (line.startsWith(richPrefix)) {
      const html = cleanRichMarkup(line.slice(richPrefix.length), hash => {
        const path = paths.get(hash);
        if (path) linked.add(hash);
        return path || '';
      }).replaceAll('\n', '&#10;');
      return richPrefix + html;
    }
    return line.replace(attachmentLink, (token, marker, label, hash) => {
    const path = paths.get(hash);
    if (!path) return token;
    linked.add(hash);
      return (format === 'txt' ? '' : marker) + '[' + label + '](' + path + ')';
    });
  }).join('\n');
  const extraFiles = note.attachments.filter(file => !linked.has(file.hash)).map(file => '- [' + mdLabel(file.name) + '](' + paths.get(file.hash) + ')');
  const content = [body, extraFiles.length && '## Attachments\n' + extraFiles.join('\n')].filter(Boolean).join('\n\n');
  if (format === 'html') return htmlDocument(title, content, new Set(paths.values()));
  if (format === 'txt') return title + '\n\n' + plainText(content) + '\n';
  // Markdown keeps the details other apps (Obsidian and others) read from a front-matter header.
  const header = ['---', 'title: ' + JSON.stringify(title)];
  if (note.tags?.length) header.push('tags: ' + JSON.stringify(note.tags));
  if (note.created && !note.created.startsWith('1970')) header.push('created: ' + note.created);
  if (note.updated && !note.updated.startsWith('1970')) header.push('updated: ' + note.updated);
  if (note.favorite) header.push('favorite: true');
  if (note.source) header.push('source: ' + JSON.stringify(note.source));
  header.push('---', '');
  return header.join('\n') + content + '\n';
}

