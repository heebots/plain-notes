const todoMarker = '<!-- plain-notes:todo -->';
const todoHeader = ['Done', 'Task', 'Type', 'Details'];

function rowCells(line = '') {
  const source = line.trim();
  if (!source.includes('|')) return null;
  const cells = [];
  let value = '';
  let separators = 0;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (character === '\\' && ['\\', '|'].includes(source[index + 1])) value += source[++index];
    else if (character === '|') {
      if (index > 0) cells.push(value.trim());
      value = '';
      separators++;
    } else value += character;
  }
  if (source.at(-1) !== '|' || value) cells.push(value.trim());
  if (!separators || !cells.length) return null;
  return cells;
}

export function decodeTableCell(value) {
  return value.replace(/<br\s*\/?>/gi, '\n').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
}

export function readTableBlock(lines, start) {
  const todo = lines[start]?.trim() === todoMarker;
  const headerIndex = start + Number(todo);
  const headers = rowCells(lines[headerIndex]);
  const divider = rowCells(lines[headerIndex + 1]);
  if (!headers || !divider || divider.length !== headers.length || !divider.every(cell => /^:?-{3,}:?$/.test(cell))) return null;
  if (todo && (headers.length !== 4 || headers.some((value, index) => value !== todoHeader[index]))) return null;
  const rows = [];
  let next = headerIndex + 2;
  while (next < lines.length) {
    const row = rowCells(lines[next]);
    if (!row || row.length !== headers.length || (todo && !/^\[[ xX]\]$/.test(row[0]))) break;
    rows.push(row);
    next++;
  }
  return {todo, headers, rows, end: next - 1};
}

function encodeTableCell(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|').replace(/\r?\n/g, '<br>');
}

export function writeTableBlock(headers, rows, todo = false) {
  const header = todo ? todoHeader : headers;
  const line = cells => '| ' + cells.map(encodeTableCell).join(' | ') + ' |';
  return [...(todo ? [todoMarker] : []), line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

