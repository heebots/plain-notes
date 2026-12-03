import { decodeTableCell, readTableBlock, writeTableBlock } from './table-format.mjs';
import { cleanRichMarkup, richPrefix } from './rich-format.mjs';

/** @param {string} markup @param {(element: HTMLImageElement, hash: string) => void} [image] */
export function richFragment(markup, image = () => {}) {
  const template = document.createElement('template');
  template.innerHTML = cleanRichMarkup(markup);
  for (const element of template.content.querySelectorAll('[style]')) {
    if (!(element instanceof HTMLElement)) continue;
    const declarations = element.getAttribute('style').split(';');
    element.removeAttribute('style');
    for (const declaration of declarations) {
      const [name, value] = declaration.split(':');
      element.style.setProperty(name, value);
    }
  }
  for (const element of template.content.querySelectorAll('img[data-attachment]')) {
    if (!(element instanceof HTMLImageElement)) continue;
    element.contentEditable = 'false';
    image(element, element.dataset.attachment);
  }
  for (const element of template.content.children) element.setAttribute('data-rich-root', '');
  return template.content;
}

const attachment = /^attachment:([a-f0-9]{64})$/;
const originals = new WeakMap();
const inlineSources = new WeakMap();
const taskLine = /^\s*[-+*]\s+\[([ xX])\](?:[ \t]+(.*))?$/;
const hexColor = /^#[0-9a-f]{6}$/i;
const richStyle = ['background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'margin-inline-start']
  .map(property => '[style*="' + property + '"]').join(', ');
function normalizedColor(value = '') {
  if (hexColor.test(value)) return value.toLowerCase();
  const rgb = value.match(/^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/i);
  if (!rgb) return '';
  const channels = rgb.slice(1).map(Number);
  return channels.every(channel => channel <= 255) ? '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('') : '';
}

function tableInput(value, label, onChange, multiline = false) {
  const input = multiline ? document.createElement('textarea') : document.createElement('input');
  if (input instanceof HTMLTextAreaElement) input.rows = 1;
  else input.type = 'text';
  input.value = value || '';
  input.placeholder = label;
  input.setAttribute('aria-label', label);
  input.addEventListener('input', event => {
    if (!(event instanceof InputEvent) || !event.isComposing) onChange();
  });
  input.addEventListener('compositionend', onChange);
  return input;
}
function tableButton(text, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.addEventListener('click', action);
  return button;
}
function addTaskRow(table, task, labels, onChange) {
  const row = table.tBodies[0].insertRow();
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = task.done;
  check.setAttribute('aria-label', labels.done);
  check.addEventListener('input', onChange);
  row.insertCell().append(check);
  const input = tableInput(task.text, labels.task, onChange);
  input.classList.add('task-text');
  input.addEventListener('keydown', event => {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const next = row.nextElementSibling?.querySelector('.task-text');
    if (next instanceof HTMLElement) next.focus();
    else insertTask(table, labels, onChange);
  });
  row.insertCell().append(input);
  row.insertCell().append(tableInput(task.type, labels.type, onChange));
  row.insertCell().append(tableInput(task.details, labels.details, onChange, true));
  row.insertCell().append(tableButton('×', labels.remove, () => {
    const focus = (row.nextElementSibling || row.previousElementSibling)?.querySelector('.task-text');
    row.remove();
    if (!table.tBodies[0].rows.length) {
      const editor = table.parentElement;
      table.remove();
      editor?.focus();
    }
    else if (focus instanceof HTMLElement) focus.focus();
    onChange();
  }));
  return input;
}
const emptyTask = () => ({done:false, text:'', type:'', details:''});
function insertTask(table, labels, onChange) {
  addTaskRow(table, emptyTask(), labels, onChange).focus();
  onChange();
}
export function createTodoTable(labels, onChange, tasks = [emptyTask()]) {
  const table = document.createElement('table');
  table.className = 'todo-table';
  table.contentEditable = 'false';
  table.setAttribute('aria-label', labels.title);
  const header = table.createTHead().insertRow();
  for (const label of [labels.done, labels.task, labels.type, labels.details, '']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    header.append(cell);
  }
  header.lastElementChild.append(tableButton('+', labels.add, () => insertTask(table, labels, onChange)));
  table.createTBody();
  for (const task of tasks) addTaskRow(table, task, labels, onChange);
  return table;
}
export function createGridTable(labels, onChange, headers = ['', ''], rows = [['', ''], ['', '']]) {
  const table = document.createElement('table');
  table.className = 'grid-table';
  table.contentEditable = 'false';
  table.setAttribute('aria-label', labels.title);
  const controls = table.createCaption();
  const header = table.createTHead().insertRow();
  const body = table.createTBody();
  const end = document.createElement('th');
  header.append(end);
  const addColumn = value => {
    const cell = document.createElement('th');
    cell.scope = 'col';
    header.insertBefore(cell, end);
    const input = tableInput(value, labels.column(header.cells.length - 1), onChange);
    cell.append(input);
    return input;
  };
  for (const value of headers) addColumn(value);
  const insertCell = (row, index, value) => {
    const input = tableInput(value, labels.cell(index + 1), onChange, true);
    row.insertCell(index).append(input);
    return input;
  };
  const addRow = (values = []) => {
    const row = body.insertRow();
    for (let index = 0; index < header.cells.length - 1; index++) insertCell(row, index, values[index]);
    row.insertCell().append(tableButton('×', labels.removeRow, () => { row.remove(); onChange(); }));
    return row.cells[0].querySelector('textarea');
  };
  for (const values of rows) addRow(values);
  const removeColumn = tableButton('−', labels.removeColumn, () => {
    const index = header.cells.length - 2;
    if (index < 1) return;
    header.deleteCell(index);
    for (const row of body.rows) row.deleteCell(index);
    updateColumnAction();
    onChange();
  });
  function updateColumnAction() {
    removeColumn.disabled = header.cells.length <= 2;
    removeColumn.toggleAttribute('data-table-minimum', removeColumn.disabled);
  }
  controls.append(
    tableButton(labels.addRow, labels.addRow, () => { addRow().focus(); onChange(); }),
    tableButton(labels.addColumn, labels.addColumn, () => {
      addColumn('').focus();
      for (const row of body.rows) insertCell(row, row.cells.length - 1, '');
      updateColumnAction();
      onChange();
    }),
    removeColumn,
    tableButton('×', labels.removeTable, () => { table.remove(); onChange(); }),
  );
  updateColumnAction();
  return table;
}

function publicLink(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function renderMarkdown(source, image, download, labels, onTableChange) {
  const fragment = document.createDocumentFragment();
  const node = (tag, content = '') => {
    const element = document.createElement(tag);
    if (content) element.textContent = content;
    return element;
  };
  function inline(parent, value, depth = 0) {
    if (depth >= 24) { parent.append(value); return; }
    const tokens = /(!?)\[([^\]\n]+)\]\(([^)\n]+)\)|\x60([^\x60]+)\x60|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~\n]+)~~|<u>(.+?)<\/u>|<span style="color:\s*(#[a-f0-9]{6})">(.+?)<\/span>/gi;
    let start = 0;
    for (const token of value.matchAll(tokens)) {
      parent.append(value.slice(start, token.index));
      start = token.index + token[0].length;
      const [, marker, label, href, code, combined, bold, italic, strike, underline, color, colored] = token;
      if (href) {
        const hash = href.match(attachment)?.[1];
        const url = publicLink(href);
        if (marker && hash) {
          const element = node('img');
          element.alt = label;
          element.dataset.attachment = hash;
          element.contentEditable = 'false';
          inlineSources.set(element, token[0]);
          image(element, hash);
          parent.append(element);
        } else if (hash) {
          const element = node('button', label);
          element.contentEditable = 'false';
          inlineSources.set(element, token[0]);
          element.addEventListener('click', () => download(hash));
          parent.append(element);
        } else if (url) {
          const element = node('a', label);
          element.href = url;
          element.target = '_blank';
          element.rel = 'noreferrer noopener';
          parent.append(element);
        } else {
          const element = node('span', label);
          element.contentEditable = 'false';
          inlineSources.set(element, token[0]);
          parent.append(element);
        }
      } else if (code) parent.append(node('code', code));
      else if (combined) {
        const strong = node('strong');
        const emphasis = node('em');
        inline(emphasis, combined, depth + 1);
        strong.append(emphasis);
        parent.append(strong);
      }
      else {
        const element = node(bold ? 'strong' : italic ? 'em' : strike ? 's' : underline ? 'u' : 'span');
        if (color) element.style.color = color;
        inline(element, bold || italic || strike || underline || colored, depth + 1);
        parent.append(element);
      }
    }
    parent.append(value.slice(start));
  }

  let block = null;
  let fence = null;
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const ranges = new Map();
  const record = (element, index) => {
    const range = ranges.get(element);
    if (range) range.end = index;
    else ranges.set(element, {start: index, end: index});
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*\x60{3}/.test(line)) {
      if (fence) {
        record(fence.parentElement, index);
        fence = null;
      }
      else {
        block = null;
        fence = node('code');
        const pre = node('pre');
        pre.append(fence);
        fragment.append(pre);
        record(pre, index);
      }
      continue;
    }
    if (fence) { fence.append(line + '\n'); record(fence.parentElement, index); continue; }
    if (line.startsWith(richPrefix)) {
      const rich = richFragment(line.slice(richPrefix.length), image);
      if (rich.children.length === 1) record(rich.firstElementChild, index);
      fragment.append(rich);
      block = null;
      continue;
    }
    const grid = readTableBlock(lines, index);
    if (grid) {
      const values = grid.rows.map(row => row.map(decodeTableCell));
      const table = grid.todo
        ? createTodoTable(labels.todo, onTableChange, values.map(([status, text, type, details]) => ({done:status.toLowerCase() === '[x]', text, type, details})))
        : createGridTable(labels.grid, onTableChange, grid.headers.map(decodeTableCell), values);
      fragment.append(table);
      record(table, index);
      record(table, grid.end);
      index = grid.end;
      block = null;
      continue;
    }
    const task = line.match(taskLine);
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const bullet = line.match(/^\s*(?:[-*+]|\d+\.)\s+(.+)$/);
    if (task) {
      if (!(block instanceof HTMLTableElement)) {
        block = createTodoTable(labels.todo, onTableChange, []);
        fragment.append(block);
      }
      addTaskRow(block, {...emptyTask(), done: task[1].toLowerCase() === 'x', text: task[2] || ''}, labels.todo, onTableChange);
      record(block, index);
    } else if (heading) {
      block = node('h' + heading[1].length);
      inline(block, heading[2]);
      fragment.append(block);
      record(block, index);
      block = null;
    } else if (bullet) {
      const tag = /^\s*\d+\./.test(line) ? 'OL' : 'UL';
      if (block?.tagName !== tag) {
        block = node(tag);
        const start = line.match(/^\s*(\d+)\./)?.[1];
        if (start && start !== '1') block.setAttribute('start', start);
        fragment.append(block);
      }
      const item = node('li');
      inline(item, bullet[1]);
      block.append(item);
      record(block, index);
    } else if (/^>\s?/.test(line)) {
      block = node('blockquote');
      inline(block, line.replace(/^>\s?/, ''));
      fragment.append(block);
      record(block, index);
      block = null;
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      const separator = node('hr');
      fragment.append(separator);
      record(separator, index);
      block = null;
    } else if (!line.trim()) block = null;
    else {
      if (block?.tagName !== 'P') {
        block = node('p');
        fragment.append(block);
      } else block.append(node('br'));
      inline(block, line);
      record(block, index);
    }
  }
  for (const [element, {start, end}] of ranges) {
    originals.set(element, {text: lines.slice(start, end + 1).join('\n'), signature: serialize(element)});
  }
  if (fragment.lastElementChild instanceof HTMLTableElement) {
    const paragraph = node('p');
    paragraph.append(node('br'));
    fragment.append(paragraph);
  }
  return fragment;
}

function serialize(node) {
  if (node.nodeType === 3) return node.textContent.replaceAll('\u00a0', ' ');
  if (!(node instanceof Element)) return '';
  const raw = inlineSources.get(node);
  if (raw !== undefined && !(node instanceof HTMLImageElement && node.style.width)) return raw;
  if (node instanceof HTMLElement && (node.matches('[data-rich-root]') || node.querySelector('[data-rich-root]') ||
    node.matches('figure, img[data-attachment], table:not(.grid-table,.todo-table), ' + richStyle) ||
    node.querySelector('figure, img[data-attachment], table:not(.grid-table,.todo-table), :is(ul,ol) :is(ul,ol), input[type="checkbox"]:not(.todo-table input), mark, ' + richStyle) ||
    node.matches('mark, font[size], font[face]') || node.querySelector('font[size], font[face]')
  )) {
    const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
    const controls = Array.from(node.querySelectorAll('input[type="checkbox"]'));
    Array.from(copy.querySelectorAll('input[type="checkbox"]')).forEach((control, index) =>
      control.toggleAttribute('checked', controls[index] instanceof HTMLInputElement && /** @type {HTMLInputElement} */ (controls[index]).checked));
    for (const font of [copy, ...copy.querySelectorAll('font')].filter(element => element.tagName === 'FONT')) {
      const size = Number(font.getAttribute('size'));
      const face = font.getAttribute('face');
      if (size >= 1 && size <= 7) font.style.fontSize = [10, 13, 16, 18, 24, 32, 48][size - 1] + 'px';
      if (face) font.style.fontFamily = face;
      if (font.getAttribute('color')) font.style.color = font.getAttribute('color');
    }
    return richPrefix + cleanRichMarkup(copy.outerHTML.replace(/<\/?font\b/gi, match => match.replace('font', 'span'))).replaceAll('\n', '&#10;');
  }
  const inner = () => Array.from(node.childNodes, child => {
    const value = serialize(child);
    return child instanceof Element && /^(P|DIV)$/.test(child.tagName) ? '\n' + value : value;
  }).join('');
  const tag = node.tagName;
  if (node instanceof HTMLTableElement) {
    /** @param {Iterable<HTMLTableCellElement>} cells */
    const values = cells => Array.from(cells).slice(0, -1).map(cell =>
      /** @type {HTMLInputElement | HTMLTextAreaElement} */ (cell.querySelector('input, textarea')).value);
    const todo = node.classList.contains('todo-table');
    const rows = Array.from(node.tBodies[0].rows, row => {
      if (!todo) return values(row.cells);
      const checked = row.cells[0].querySelector('input').checked;
      return [checked ? '[x]' : '[ ]', ...values(Array.from(row.cells).slice(1))];
    });
    return writeTableBlock(todo ? [] : values(node.tHead.rows[0].cells), rows, todo);
  }
  if (/^H[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + inner().trimEnd();
  if (tag === 'B' || tag === 'STRONG' || tag === 'I' || tag === 'EM') {
    const value = inner();
    if (!value.trim()) return value;
    const marker = tag === 'B' || tag === 'STRONG' ? '**' : '*';
    return value.replace(/^(\s*)(.*?)(\s*)$/s, '$1' + marker + '$2' + marker + '$3');
  }
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') return inner() ? '~~' + inner() + '~~' : '';
  if (tag === 'U') return inner() ? '<u>' + inner() + '</u>' : '';
  if (node instanceof HTMLElement && (tag === 'FONT' || tag === 'SPAN')) {
    const color = normalizedColor(node.getAttribute('color') || node.style.color);
    if (color) return '<span style="color:' + color + '">' + inner() + '</span>';
  }
  if (tag === 'BR') return '\n';
  if (tag === 'HR') return '---';
  if (tag === 'A') {
    const href = node.getAttribute('href');
    return publicLink(href) ? '[' + inner() + '](' + href + ')' : inner();
  }
  if (tag === 'PRE') return '\x60\x60\x60\n' + node.textContent.trimEnd() + '\n\x60\x60\x60';
  if (tag === 'CODE') return '\x60' + inner() + '\x60';
  if (tag === 'BLOCKQUOTE') return inner().trimEnd().split('\n').map(line => '> ' + line).join('\n');
  if (tag === 'UL' || tag === 'OL') {
    const first = Number(node.getAttribute('start')) || 1;
    return Array.from(node.children).filter(item => item.tagName === 'LI').map((item, index) => {
      const marker = tag === 'UL' ? '- ' : (first + index) + '. ';
      return marker + serialize(item).trimEnd().replaceAll('\n', '\n' + ' '.repeat(marker.length));
    }).join('\n');
  }
  return inner();
}

export function markdownFromEditor(editor) {
  const blocks = [];
  let line = '';
  for (const node of editor.childNodes) {
    const value = serialize(node);
    if (node instanceof Element && (/^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|PRE|HR|TABLE|FIGURE)$/.test(node.tagName) || value.startsWith(richPrefix))) {
      if (line) blocks.push(line);
      line = '';
      const original = originals.get(node);
      blocks.push(original?.signature === value ? original.text : value.replace(/\n$/, ''));
    } else if (node instanceof Element && node.tagName === 'BR') {
      blocks.push(line);
      line = '';
    } else line += value;
  }
  if (line) blocks.push(line);
  return blocks.join('\n\n').trimEnd();
}


