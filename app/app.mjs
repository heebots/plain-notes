import { languages, strings } from './strings.mjs';
import { createGridTable, createTodoTable, markdownFromEditor, renderMarkdown, richFragment } from './markdown.mjs';
import { webLink } from './rich-format.mjs';

/**
 * @typedef {{
 * title: HTMLInputElement, folder: HTMLSelectElement, search: HTMLInputElement,
 * tagInput: HTMLInputElement,
 * displayName: HTMLInputElement, welcomeName: HTMLInputElement, folderName: HTMLInputElement,
 * importInput: HTMLInputElement, folderInput: HTMLInputElement, attachmentInput: HTMLInputElement, imageInput: HTMLInputElement,
 * workspaceScroll: HTMLInputElement,
 * textColor: HTMLButtonElement, customTextColor: HTMLInputElement, highlightColor: HTMLInputElement,
 * exportFormat: HTMLSelectElement, exportDialog: HTMLDialogElement, driveDeleteDialog: HTMLDialogElement, updateReload: HTMLButtonElement, keepAttachments: HTMLButtonElement, askDialog: HTMLDialogElement, askForm: HTMLFormElement, askInput: HTMLInputElement, exportForm: HTMLFormElement,
 * language: HTMLSelectElement, theme: HTMLSelectElement, editorSize: HTMLInputElement,
 * attach: HTMLButtonElement, favorite: HTMLButtonElement, trash: HTMLButtonElement, deleteForever: HTMLButtonElement,
 * confirmExport: HTMLButtonElement, welcomeFolder: HTMLButtonElement, exportFolder: HTMLSelectElement, exportScopeSelected: HTMLInputElement, exportScopeFolder: HTMLInputElement, exportScopeAll: HTMLInputElement,
 * recover: HTMLButtonElement, setVault: HTMLButtonElement, source: HTMLAnchorElement,
 * settingsDialog: HTMLDialogElement, cloudAccountDialog: HTMLDialogElement, emptyTrash: HTMLButtonElement,
 * selectionCaptureDialog: HTMLDialogElement, selectionCaptureForm: HTMLFormElement,
 * welcomeDialog: HTMLDialogElement, welcomeStorage: HTMLDialogElement, folderDialog: HTMLDialogElement,
 * renameDialog: HTMLDialogElement, renameForm: HTMLFormElement, renameInput: HTMLInputElement,
 * settingsForm: HTMLFormElement, welcomeForm: HTMLFormElement, folderForm: HTMLFormElement,
 * driveConnect: HTMLButtonElement, driveSyncNow: HTMLButtonElement, driveDisconnect: HTMLButtonElement, driveDeleteSynced: HTMLButtonElement, folderChoose: HTMLButtonElement, folderStop: HTMLButtonElement, phoneStatus: HTMLElement, welcomeLanguage: HTMLSelectElement, shareFileDialog: HTMLDialogElement
 * }} Controls
 */
/** @template {string} Id @param {Id} id @returns {Id extends keyof Controls ? Controls[Id] : HTMLElement} */
const $ = id => /** @type {Id extends keyof Controls ? Controls[Id] : HTMLElement} */ (document.getElementById(id));
let attachmentTarget = null;
let selectedImage = null;
let checkingCloud = false;
/** Changes arrived while a dialog was open or a note was being edited: show them afterwards. */
let cloudPending = false;
let browserDraft = '';
const dark = matchMedia('(prefers-color-scheme: dark)');
// Preferences live in the on-device backend and are handed to the page at start-up.
const serverPreferences = (() => {
  try { return JSON.parse(document.querySelector('meta[name="plain-notes-preferences"]')?.getAttribute('content') || '{}') || {}; }
  catch { return {}; }
})();
function preference(key, value) {
  if (value === undefined) return typeof serverPreferences[key] === 'string' ? serverPreferences[key] : null;
  serverPreferences[key] = value;
  void fetch('/api/preferences', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({[key]: value})})
    .then(response => response.body?.cancel()).catch(() => {});
}
// The language follows the device unless the person chose one ("system" or nothing saved).
const savedLanguage = preference('language');
let languageChoice = languages.some(([code]) => code === savedLanguage) ? savedLanguage : 'system';
/** The first of the device's languages that Plain Notes has, or English. */
function deviceLanguage() {
  const codes = languages.map(([code]) => code);
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language || 'en']) {
    const lower = String(tag).toLowerCase();
    if (lower.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(lower) ? 'zh-Hant' : 'zh-Hans';
    if (lower.startsWith('pt')) return 'pt-BR';
    const exact = codes.find(code => code.toLowerCase() === lower);
    if (exact) return exact;
    const primary = codes.find(code => code.toLowerCase() === lower.split('-')[0]);
    if (primary) return primary;
  }
  return 'en';
}
const resolveLanguage = () => languageChoice === 'system' ? deviceLanguage() : languageChoice;
let language = resolveLanguage();
const savedTheme = preference('theme');
let theme = ['system', 'light', 'dark'].includes(savedTheme) ? savedTheme : 'light';
// Editor text size in pixels, 12 to 22. Earlier versions saved small, medium or large.
const savedEditorSize = preference('editorSize');
const namedSizes = {small: 14, medium: 15.5, large: 17.5};
let editorSize = Math.min(22, Math.max(12, Number(namedSizes[savedEditorSize] ?? savedEditorSize) || 14));
let displayName = (preference('displayName') || '').trim().slice(0, 40);
let welcomed = preference('welcomeCompleted') === '1';
let view = {kind: 'all', value: ''};
let active = null;
let collection = [];
let draggedNotes = [];
let visibleNotes = [];
let editorSelection;
const palette = [
  ['#262f3e','colorInk'], ['#53647a','colorGray'], ['#355982','colorBlue'], ['#337c96','colorTeal'], ['#28735d','colorGreen'], ['#745c35','colorBrown'],
  ['#a04038','colorRed'], ['#ad5a31','colorOrange'], ['#8b6b21','colorGold'], ['#a44574','colorPink'], ['#79539e','colorPurple'], ['#514da4','colorIndigo'],
];
let selectionAnchor = '';
const checkedNotes = new Set();
const noteDragType = 'application/x-plain-notes-note';
let currentSave = null;
let dirty = false;
let conflict = false;
let statusKey = 'saved';
let timer;
let searchTimer;
let round = 0;
let locked = false;
let draftBody = '';
const editorImageUrls = new Set();
let editorRender = 0;
// English and Korean are built in; other languages load their full text when chosen
// (app/locales/<code>.json, cached for offline use like the rest of the app).
async function loadLanguage(code) {
  if (code === 'en' || code === 'ko' || !strings[code] || strings[code].__loaded) return;
  try {
    const response = await fetch(new URL('./locales/' + code + '.json', import.meta.url));
    if (response.ok) Object.assign(strings[code], await response.json(), {__loaded: true});
  } catch { /* Offline before the first load: the built-in labels and English fill in. */ }
}
/** A size in the reader's language: 812 kB, 86.4 MB, 1.2 GB. */
function size(bytes) {
  const [unit, value] = bytes >= 1e9 ? ['gigabyte', bytes / 1e9] : bytes >= 1e6 ? ['megabyte', bytes / 1e6] : ['kilobyte', Math.max(bytes, 1000) / 1e3];
  return new Intl.NumberFormat(language, {style: 'unit', unit, maximumFractionDigits: value < 10 ? 1 : 0}).format(value);
}
const t = (key, n) => (strings[language]?.[key] || strings.en[key] || key).replace('{n}', n === undefined ? '' : typeof n === 'string' ? n : new Intl.NumberFormat(language).format(n));
/** A text with a {name} (a folder or tag) and, if given, a {n}. */
const tn = (key, name, n) => t(key, n).replace('{name}', name);
const explain = (key, n) => { $('message').textContent = t(key, n); };
function failed(error) {
  const text = t('failed') + ' · ' + error.message;
  $('message').textContent = text;
  const dialogError = document.querySelector('dialog[open] .dialog-error');
  if (dialogError) dialogError.textContent = text;
}
function status(key) {
  statusKey = key;
  $('saveStatus').textContent = t(key);
  $('saveStatus').classList.toggle('attention', ['conflict', 'saveFailed', 'copyOnDisk', 'vaultChanged'].includes(key));
  $('recover').hidden = !conflict && !active?.fileConflict;
}
function updateBrand() {
  const label = displayName ? t('personalBrand').replace('{name}', () => displayName) : 'Plain Notes';
  $('brandName').textContent = label;
  $('brandName').title = label;
  $('home').setAttribute('aria-label', label + ' · ' + t('home'));
}
function applyPreferences() {
  document.documentElement.lang = language;
  document.documentElement.dir = ['ar', 'fa', 'he'].includes(language) ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme;
  document.documentElement.style.setProperty('--editor-body-size', editorSize + 'px');
  document.documentElement.style.setProperty('--editor-title-size', 'clamp(' + (editorSize * 1.5).toFixed(1) + 'px, ' + (editorSize * 0.15).toFixed(2) + 'vw, ' + (editorSize * 2).toFixed(1) + 'px)');
  for (const element of document.querySelectorAll('[data-text]')) element.textContent = t(element.getAttribute('data-text'));
  const placeholders = /** @type {NodeListOf<HTMLInputElement | HTMLTextAreaElement>} */ (document.querySelectorAll('[data-placeholder]'));
  for (const input of placeholders) {
    input.placeholder = t(input.dataset.placeholder);
    if (!input.labels?.length || ['title', 'body', 'search'].includes(input.id)) input.setAttribute('aria-label', input.id === 'title' ? t('title') : input.placeholder);
  }
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-label]'))) {
    button.title = t(button.dataset.label);
    button.setAttribute('aria-label', button.title);
  }
  for (const element of document.querySelectorAll('[data-aria]')) element.setAttribute('aria-label', t(element.getAttribute('data-aria')));
  renderColorPalette();
  $('theme').value = theme;
  $('editorSize').value = String(Math.round(editorSize));
  showEditorSize();
  updateBrand();
  $('body').setAttribute('aria-label', t('bodyHint'));
  $('body').dataset.placeholder = t('bodyHint');
  $('workspaceScroll').setAttribute('aria-label', t('scrollNote'));
  updateCreatedDate();
  updateExportDialog();
  // "Device language (한국어)": the first choice, named in the language it resolves to.
  for (const select of languageSelects()) {
    const first = select.options[0];
    if (first?.value === 'system') first.textContent = t('languageSystem') + ' (' + (languages.find(([code]) => code === deviceLanguage())?.[1] || 'English') + ')';
    select.value = languageChoice;
  }
  // "Menus are shown in your device's language": true only while following the device.
  $('welcomeLanguageHint').hidden = languageChoice !== 'system';
  status(statusKey);
  updateEditorActions();
}
/** @param {string} path @param {{method?: string, data?: unknown, raw?: BodyInit, headers?: Record<string,string>}} [options] */
async function api(path, {method = 'GET', data, raw, headers = {}} = {}) {
  // Requests go to the on-device backend (app/device-backend.mjs), never to a server.
  const response = await fetch('/api/' + path, {
    method,
    body: raw ?? (data !== undefined ? JSON.stringify(data) : undefined),
    headers: {...(data !== undefined ? {'Content-Type': 'application/json'} : {}), ...headers},
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.error || response.statusText), {status: response.status});
  }
  if (response.headers.get('Content-Type')?.startsWith('application/json')) return response.json();
  return response.blob();
}
function makeButton(label, click, className = '') {
  const element = document.createElement('button');
  element.className = className;
  element.textContent = label;
  element.addEventListener('click', click);
  return element;
}
function navigationButton(icon, label, click, className) {
  const button = makeButton('', click, className);
  const text = document.createElement('span');
  text.className = 'nav-label';
  text.textContent = label;
  button.append(text);
  button.title = label;
  const glyph = document.createElement('span');
  glyph.className = 'nav-icon';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = icon;
  button.prepend(glyph);
  return button;
}
function message(container, label) {
  const element = document.createElement('p');
  element.className = 'muted';
  element.textContent = label;
  container.replaceChildren(element);
}
function tags() { return $('tagInput').value.split(',').map(value => value.trim()).filter(Boolean); }
function fields() { return {title: $('title').value, folder: $('folder').value, tags: tags(), body: draftBody}; }
function draftKey() { return 'plain-notes-pending:device'; }
function storeDraft() {
  if (!active || active.deleted || active.fileConflict) return;
  try {
    const record = JSON.stringify({id: active.id, revision: active.revision, patch: fields()});
    localStorage.setItem(draftKey(), record);
    browserDraft = record;
  } catch { /* Storage may be disabled or full. The unsaved edit still stays in memory. */ }
}
function clearDraft() {
  try {
    if (browserDraft && localStorage.getItem(draftKey()) === browserDraft) localStorage.removeItem(draftKey());
  } catch { /* Storage may be disabled. */ }
  browserDraft = '';
}
async function restoreDraft() {
  let record;
  let pending;
  try {
    record = localStorage.getItem(draftKey());
    pending = record ? JSON.parse(record) : null;
  } catch { return; }
  if (!pending || !/^[a-f0-9-]{36}$/.test(pending.id) || !/^[a-f0-9]{64}$/.test(pending.revision)) return;
  const {patch} = pending;
  if (!patch || ![patch.title, patch.folder, patch.body].every(value => typeof value === 'string') ||
      !Array.isArray(patch.tags) || !patch.tags.every(value => typeof value === 'string')) return;
  const note = await api('notes/' + pending.id).catch(() => null);
  if (!note || note.deleted || note.fileConflict) return;
  browserDraft = record;
  if (['title', 'folder', 'body', 'tags'].every(field => JSON.stringify(note[field]) === JSON.stringify(patch[field]))) {
    clearDraft();
    return;
  }
  display({...note, ...patch});
  dirty = true;
  conflict = note.revision !== pending.revision;
  status(conflict ? 'conflict' : 'unsaved');
  updateEditorActions();
  explain('draftRecovered');
  if (!conflict) void flush();
}
// The Back button (Android) works inside Plain Notes: it closes an open window (Settings, Sync…),
// then goes from a note or the menu back to the list; at the list, pressing it twice within two
// seconds leaves. Each of these is a step in the browser's history.
const phoneLayout = () => matchMedia('(max-width: 760px)').matches;
const touchDevice = () => phoneLayout() || matchMedia('(pointer: coarse)').matches;
/** history.back() calls of Plain Notes' own, whose popstate is not a press of Back. */
let ownBack = 0;
let exitAsked = 0;
function stepBack() { ownBack++; history.back(); }
if (touchDevice() && history.state?.plain !== 'guard') {
  history.replaceState({plain: 'root'}, '');
  history.pushState({plain: 'guard'}, '');
}
function mobilePane(pane, fromBack = false) {
  /** @type {HTMLElement} */ (document.querySelector('.shell')).dataset.mobilePane = pane;
  if (fromBack || !phoneLayout()) return;
  const forward = history.state?.plain === 'pane';
  if (pane !== 'list' && !forward) history.pushState({plain: 'pane'}, '');
  else if (pane === 'list' && forward) stepBack();
}
const openDialog = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () {
  openDialog.call(this);
  if (touchDevice()) history.pushState({plain: 'dialog'}, '');
};
document.addEventListener('close', event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement)) return;
  if (dialog.dataset.closedByBack) { delete dialog.dataset.closedByBack; return; }
  if (history.state?.plain === 'dialog') stepBack();
}, true);
window.addEventListener('popstate', () => {
  if (ownBack) { ownBack--; return; }
  const dialogs = /** @type {HTMLDialogElement[]} */ ([...document.querySelectorAll('dialog[open]')]);
  const top = dialogs.at(-1);
  if (top) { top.dataset.closedByBack = '1'; top.close(); return; }
  const shell = /** @type {HTMLElement} */ (document.querySelector('.shell'));
  if (shell.dataset.mobilePane !== 'list') {
    const fromNote = shell.dataset.mobilePane === 'editor';
    if (fromNote && dirty && !conflict) void flush();
    mobilePane('list', true);
    if (fromNote) {
      const row = Array.from($('list').querySelectorAll('button')).find(button => button.dataset.id === active?.id);
      (row || $('search')).focus();
    } else $('mobileMenu').focus();
    return;
  }
  if (history.state?.plain !== 'root') return;
  if (Date.now() - exitAsked < 2000) { history.back(); return; }
  exitAsked = Date.now();
  if (dirty && !conflict) void flush();
  explain('backAgainToExit');
  history.pushState({plain: 'guard'}, '');
});
function updateCreatedDate() {
  const date = active?.created ? new Date(active.created) : null;
  const available = date && Number.isFinite(date.getTime());
  $('createdNote').hidden = !available;
  if (available) {
    $('createdTime').textContent = new Intl.DateTimeFormat(language, {dateStyle:'medium'}).format(date);
    $('createdTime').setAttribute('datetime', date.toISOString());
  }
}
function updateEditorActions() {
  if (!active) return;
  const editable = !active.deleted && !active.fileConflict && !locked;
  for (const id of /** @type {const} */ (['title', 'tagInput'])) $(id).readOnly = !editable;
  $('folder').disabled = !editable;
  $('body').contentEditable = String(editable);
  $('body').setAttribute('aria-readonly', String(!editable));
  for (const control of $('format').querySelectorAll('button, select, input')) control.toggleAttribute('disabled', !editable);
  for (const control of $('body').querySelectorAll('input[type="checkbox"]')) control.toggleAttribute('disabled', !editable);
  $('textColor').disabled = !editable;
  $('customTextColor').disabled = !editable;
  if (!editable) showColorPalette(false);
  for (const control of $('body').querySelectorAll('table :is(button, input, textarea)')) {
    if (control instanceof HTMLButtonElement || control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
      control.disabled = !editable || control.hasAttribute('data-table-minimum');
    }
  }
  $('attach').disabled = !editable || conflict;
  $('favorite').disabled = !editable || conflict;
  $('favorite').textContent = t(active.favorite ? 'pinned' : 'notPinned');
  $('favorite').title = t(active.favorite ? 'unstar' : 'star');
  $('favorite').setAttribute('aria-label', $('favorite').title);
  $('favorite').setAttribute('aria-pressed', String(active.favorite));
  $('trash').disabled = Boolean(active.fileConflict) || locked || conflict;
  $('trash').textContent = t(active.deleted ? 'restore' : 'remove');
  $('deleteForever').hidden = !active.deleted && !active.fileConflict;
  $('deleteForever').disabled = active.fileConflict ? locked : $('trash').disabled;
  $('trashRetention').hidden = !active.deleted;
  $('recover').disabled = locked;
}
function display(note) {
  active = note;
  mobilePane(note ? 'editor' : 'list');
  closeToolMenus();
  selectedImage = null;
  $('imageActions').hidden = true;
  editorSelection = null;
  showColorPalette(false);
  updateCreatedDate();
  dirty = false;
  conflict = false;
  clearTimeout(timer);
  $('editor').hidden = !note;
  $('empty').hidden = Boolean(note);
  $('emptyNew').hidden = view.kind === 'trash';
  $('emptyImport').hidden = view.kind === 'trash';
  if (!note) {
    $('trashRetention').hidden = true;
    releaseEditorImages();
    return;
  }
  $('title').value = note.title;
  fillFolderChoices(note.folder);
  $('tagInput').value = note.tags.join(', ');
  draftBody = note.body;
  $('source').hidden = !note.source;
  if (note.source) $('source').href = note.source;
  else $('source').removeAttribute('href');
  status(note.fileConflict ? 'copyOnDisk' : 'saved');
  listAttachments();
  renderEditor();
  updateEditorActions();
}
function syncWorkspaceScroll() {
  const workspace = $('workspace');
  const slider = $('workspaceScroll');
  const room = workspace.scrollHeight - workspace.clientHeight;
  slider.hidden = room <= 1;
  slider.max = String(Math.max(1, room));
  slider.value = String(Math.round(workspace.scrollTop));
}
function displayCreatedNote(note) {
  checkedNotes.clear();
  selectionAnchor = note.id;
  display(note);
  highlight();
}
function changes() {
  dirty = true;
  storeDraft();
  if (conflict) return;
  status('unsaved');
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), 1000);
}
function bodyChanges() {
  const next = markdownFromEditor($('body'));
  if (next === draftBody) return;
  draftBody = next;
  changes();
}
function applyInlineShortcut(event) {
  if (!(event instanceof InputEvent) || event.inputType !== 'insertText' || !['*', '\x60'].includes(event.data)) return;
  const selection = window.getSelection();
  const text = selection.anchorNode;
  if (!selection.isCollapsed || !(text instanceof Text) || text.parentElement.closest('code, pre')) return;
  const end = selection.anchorOffset;
  const prefix = text.data.slice(0, end);
  const token = prefix.match(/(?<!\*)\*\*([^*\n]+)\*\*$|(?<!\*)\*([^*\n]+)\*$|\x60([^\x60\n]+)\x60$/);
  if (!token) return;
  const mark = document.createElement(token[1] ? 'strong' : token[2] ? 'em' : 'code');
  mark.textContent = token[1] || token[2] || token[3];
  const range = document.createRange();
  range.setStart(text, token.index);
  range.setEnd(text, end);
  range.deleteContents();
  range.insertNode(mark);
  selection.collapse(mark.parentNode, Array.from(mark.parentNode.childNodes).indexOf(mark) + 1);
  closedMark = mark;
}
/** The bold, italic or code text a shortcut just made: what is typed next goes after it, not inside. */
let closedMark = null;
function typeAfterMark(event) {
  const mark = closedMark;
  closedMark = null;
  if (!mark?.isConnected || !(event instanceof InputEvent) || event.isComposing || !['insertText', 'insertParagraph', 'insertLineBreak'].includes(event.inputType)) return;
  const selection = window.getSelection();
  if (!selection.isCollapsed) return;
  const node = selection.anchorNode, offset = selection.anchorOffset;
  // Chrome keeps the caret at the end of the mark; anywhere else, typing is already outside it.
  const atEnd = (node === mark.parentNode && offset === Array.from(node.childNodes).indexOf(mark) + 1) ||
    (mark.contains(node) && node instanceof Text && offset === node.data.length && !node.nextSibling && node.parentNode === mark);
  if (!atEnd) return;
  // A space alone at the end of a line is not shown, and the caret would slip back into the
  // mark: use a no-break space, as browsers do while typing (saved as an ordinary space).
  const typed = (event.data || '').replace(/^ /, '\u00a0');
  const after = document.createTextNode(event.inputType === 'insertText' ? typed : '\u200b');
  mark.after(after);
  if (event.inputType === 'insertText') {
    event.preventDefault();
    selection.collapse(after, after.data.length);
    bodyChanges();
  } else {
    // Enter: start the new line from plain text; the placeholder character is removed again.
    selection.collapse(after, 1);
    requestAnimationFrame(() => { if (after.isConnected && after.data === '\u200b') after.remove(); else if (after.isConnected) after.data = after.data.replace('\u200b', ''); });
  }
}
function linkify(text, before = text.length) {
  const match = /(?:^|\s)((?:https?:\/\/|www\.)[^\s<>]+)$/i.exec(text.slice(0, before).trimEnd());
  if (!match) return null;
  const label = match[1].replace(/[.,;:!?\]}'"’”]+$/u, '');
  const url = webLink(/^www\./i.test(label) ? 'https://' + label : label);
  if (!url) return null;
  const link = document.createElement('a');
  link.href = url.replaceAll('(', '%28').replaceAll(')', '%29');
  link.textContent = label;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return {link, start: match.index + match[0].length - match[1].length, length: label.length};
}
function linkAtCaret() {
  const selection = window.getSelection();
  const text = selection.anchorNode;
  if (!selection.isCollapsed || !(text instanceof Text) || text.parentElement.closest('a, code, pre')) return;
  const offset = selection.anchorOffset;
  const result = linkify(text.data, offset);
  if (!result) return;
  const range = document.createRange();
  range.setStart(text, result.start);
  range.setEnd(text, result.start + result.length);
  range.deleteContents();
  range.insertNode(result.link);
  const suffix = result.link.nextSibling;
  if (suffix instanceof Text) selection.collapse(suffix, offset - result.start - result.length);
  else selection.collapse(result.link.parentNode, Array.from(result.link.parentNode.childNodes).indexOf(result.link) + 1);
  rememberEditorSelection();
}
function insertPastedText(value) {
  const fragment = document.createDocumentFragment();
  for (const [index, line] of value.replaceAll('\r\n', '\n').split('\n').entries()) {
    if (index) fragment.append(document.createElement('br'));
    for (const part of line.split(/(\s+)/u)) {
      const result = linkify(part);
      if (result && result.start === 0) fragment.append(result.link, part.slice(result.length));
      else fragment.append(part);
    }
  }
  insertFragment(editorRange(), fragment);
  bodyChanges();
}
function linkClipboardText(fragment) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const candidates = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement?.closest('a, code, pre') && /https?:\/\/|www\./i.test(node.textContent)) candidates.push(node);
  }
  for (const node of candidates) {
    const parts = document.createDocumentFragment();
    for (const part of node.textContent.split(/(\s+)/u)) {
      const result = linkify(part);
      if (result?.start === 0) parts.append(result.link, part.slice(result.length));
      else parts.append(part);
    }
    node.parentNode.replaceChild(parts, node);
  }
  return fragment;
}
function applyBlockShortcut(event) {
  if (event.key !== ' ' || event.isComposing) return;
  const editor = $('body');
  const selection = window.getSelection();
  const text = selection.anchorNode;
  if (!selection.isCollapsed || !(text instanceof Text) || text.data.length !== selection.anchorOffset) return;
  const block = text.parentElement;
  if (block.childNodes.length !== 1 || (block !== editor && !['P', 'DIV'].includes(block.tagName))) return;
  const shortcut = text.data.match(/^(#{1,6}|[-+*]|>)$/);
  if (!shortcut) return;
  event.preventDefault();
  const range = document.createRange();
  range.selectNodeContents(text);
  selection.removeAllRanges();
  selection.addRange(range);
  document.execCommand('delete', false);
  const marker = shortcut[0];
  if (/^[-+*]$/.test(marker)) document.execCommand('insertUnorderedList', false);
  else document.execCommand('formatBlock', false, marker === '>' ? 'blockquote' : 'h' + marker.length);
  bodyChanges();
}
/** The one-line preview of a note in the list. */
function snippetText(summary) {
  return String(summary || '').replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<\/?(?:u|span)(?: [^>]*)?>/gi, '')
    .replace(/^\s*\|\s*Done\s*\|\s*Task\s*\|\s*Type\s*\|\s*Details\s*\|\s*$/gm, '')
    .replace(/^[ \t]*\|[-:| \t]+\|[ \t]*$/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s*)?/gm, '')
    .replace(/\[[ xX]\]\s*\|/g, '')
    .replace(/\|/g, ' ')
    .replace(/[#*>~]/g, '').replace(/\s+/g, ' ').trim();
}
const metaText = note => [new Intl.DateTimeFormat(language, {dateStyle: 'medium'}).format(new Date(note.updated)), note.fileConflict ? t('copyOnDisk') : note.folder].filter(Boolean).join(' · ');
// After an autosave only that note's line in the list changes: update it in place instead of
// rebuilding the whole list, unless the note moved to another folder, tag or search result.
function showSavedInList(before, saved) {
  const button = [...$('list').children].find(item => /** @type {HTMLElement} */ (item).dataset.id === saved.id);
  const sameGroup = before.folder === saved.folder && before.favorite === saved.favorite && before.tags.join('\u0000') === saved.tags.join('\u0000');
  if (!button || !sameGroup || $('search').value.trim() || view.kind === 'trash') { void refresh().catch(failed); return; }
  const entry = collection.find(item => item.id === saved.id);
  if (entry) Object.assign(entry, {title: saved.title, summary: saved.summary, updated: saved.updated, revision: saved.revision});
  const title = button.querySelector('.note-title-line strong');
  if (title) title.textContent = saved.title || t('untitled');
  const snippet = button.querySelector('.snippet');
  if (snippet) snippet.textContent = snippetText(saved.summary);
  const meta = button.querySelector('small');
  if (meta) meta.textContent = metaText(saved);
  if ($('list').firstElementChild !== button) $('list').prepend(button);
}
async function flush() {
  clearTimeout(timer);
  if (currentSave) {
    await currentSave;
    if (conflict || statusKey === 'saveFailed' || statusKey === 'vaultChanged') return false;
    return dirty ? flush() : true;
  }
  if (conflict) return false;
  if (!active || !dirty) return true;
  const note = active;
  dirty = false;
  status('saving');
  currentSave = (async () => {
    try {
      active = await api('notes/' + note.id, {method: 'PATCH', data: {revision: note.revision, patch: fields()}});
      if (dirty) storeDraft();
      else clearDraft();
      status(dirty ? 'unsaved' : 'saved');
      showSavedInList(note, active);
      return true;
    } catch (error) {
      dirty = true;
      conflict = error.status === 409;
      status(conflict ? 'conflict' : error.status === 412 ? 'vaultChanged' : 'saveFailed');
      updateEditorActions();
      return false;
    } finally { currentSave = null; }
  })();
  const saved = await currentSave;
  return saved && (!dirty || await flush());
}
async function run(action, save = true) {
  if (locked) return;
  locked = true;
  updateEditorActions();
  try {
    if (!save || await flush()) await action();
  } catch (error) { failed(error); }
  finally { locked = false; updateEditorActions(); }
}
function selected(kind, value = '') { return view.kind === kind && view.value === value; }
async function navigate(kind, value = '') {
  await run(async () => {
    view = {kind, value};
    if (kind === 'trash' ? !active?.deleted : active?.deleted) display(null);
    await refresh();
    mobilePane('list');
  });
}
function dropTarget(button, action, value = '') {
  button.addEventListener('dragover', event => {
    if (!draggedNotes.length || !event.dataTransfer.types.includes(noteDragType) || locked) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    button.classList.add('drop-target');
  });
  button.addEventListener('dragleave', event => {
    if (!(event.relatedTarget instanceof Node) || !button.contains(event.relatedTarget)) button.classList.remove('drop-target');
  });
  button.addEventListener('drop', event => {
    button.classList.remove('drop-target');
    const ids = draggedNotes;
    if (!ids.length || event.dataTransfer.getData(noteDragType) !== JSON.stringify(ids)) return;
    event.preventDefault();
    draggedNotes = [];
    void applyDrop(ids, action, value);
  });
}
async function applyDrop(ids, action, value) {
  await run(async () => {
    explain('busy');
    const result = await api('notes/batch', {method: 'POST', data: {ids, action, value}});
    checkedNotes.clear();
    selectionAnchor = '';
    if (ids.includes(active?.id)) {
      try {
        const note = await api('notes/' + active.id);
        display(note.deleted ? null : note);
      } catch (error) {
        if (error.status !== 404) throw error;
        display(null);
      }
    }
    await refresh();
    $('message').textContent = [t('batchUpdated', result.changed), result.skipped ? t('batchSkipped', result.skipped) : ''].filter(Boolean).join(' ');
  });
}
// Right-click (or a long press on a phone) on notes: what can be done with the selected ones.
// Right-clicking a note outside the selection selects just that note first, as in a file manager.
const noteMenu = $('noteMenu');
let longPressAt = 0;
/** The menu selected its note itself (it was not selected before): dismissing the menu unselects it. */
let menuSelectedNote = false;
const closeNoteMenu = (dismissed = true) => {
  if (noteMenu.hidden) return;
  noteMenu.hidden = true;
  if (dismissed && menuSelectedNote) { checkedNotes.clear(); highlight(); }
  menuSelectedNote = false;
};
function selectedIds(id) {
  if (!checkedNotes.has(id)) { checkedNotes.clear(); selectionAnchor = ''; selectNote(id, true); menuSelectedNote = true; }
  return visibleNotes.filter(note => checkedNotes.has(note.id) && !note.fileConflict).map(note => note.id);
}
function deleteForeverMany(ids) {
  if (!ids.length || !window.confirm(ids.length > 1 ? t('confirmDeleteForeverMany', ids.length) : t('confirmDeleteForever'))) return;
  void applyDrop(ids, 'deleteForever');
}
function askAndApply(kind, ids) {
  const names = kind === 'folder' ? [...new Set(collection.map(note => note.folder).filter(Boolean))] : [...new Set(collection.flatMap(note => note.tags || []))];
  $('askOptions').replaceChildren(...names.sort((a, b) => a.localeCompare(b, language)).map(value => new Option(value, value)));
  $('askHeading').textContent = t(kind === 'folder' ? 'askFolder' : 'askTag', ids.length);
  $('askInput').value = '';
  $('askForm').onsubmit = event => {
    event.preventDefault();
    const value = $('askInput').value.trim();
    if (!value) return;
    $('askDialog').close();
    void applyDrop(ids, kind, value);
  };
  $('askDialog').showModal();
}
function openNoteMenu(id, x, y) {
  if (locked || !id) return;
  const ids = selectedIds(id);
  if (!ids.length) return;
  const notes = visibleNotes.filter(note => ids.includes(note.id));
  /** @type {Array<[string, () => void, string?]>} */
  const items = view.kind === 'trash'
    ? [['restore', () => void applyDrop(ids, 'restore')], ['deleteForever', () => deleteForeverMany(ids), 'danger']]
    : [['menuTrash', () => void applyDrop(ids, 'trash'), 'danger'],
      notes.every(note => note.favorite) ? ['menuUnfavorite', () => void applyDrop(ids, 'unfavorite')] : ['menuFavorite', () => void applyDrop(ids, 'favorites')],
      ['menuFolder', () => askAndApply('folder', ids)], ['menuTag', () => askAndApply('tag', ids)], ['exportNotes', () => openExport(ids)]];
  showMenu(items, x, y);
}
/** @param {Array<[string, () => void, string?]>} items */
function showMenu(items, x, y) {
  noteMenu.replaceChildren(...items.map(([key, action, kind]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.textContent = t(key);
    if (kind) item.className = kind;
    item.onclick = () => { closeNoteMenu(false); action(); };
    return item;
  }));
  noteMenu.hidden = false;
  // Next to the pointer, kept inside the window.
  const box = noteMenu.getBoundingClientRect();
  noteMenu.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
  noteMenu.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
  /** @type {HTMLElement | null} */ (noteMenu.querySelector('button'))?.focus();
}
$('list').addEventListener('contextmenu', event => {
  const row = event.target instanceof Element ? event.target.closest('.note') : null;
  if (!(row instanceof HTMLElement)) return;
  event.preventDefault();
  if (Date.now() - longPressAt < 800) return; // Android also sends this after our long press.
  // From the keyboard (menu key, Shift+F10) there is no pointer: open by the note.
  const box = row.getBoundingClientRect();
  const fromKeyboard = !event.clientX && !event.clientY;
  openNoteMenu(row.dataset.id || '', fromKeyboard ? box.left + 24 : event.clientX, fromKeyboard ? box.bottom - 4 : event.clientY);
});
// A long press on a phone or tablet opens the same menu (iPhone sends no right-click).
let pressTimer = 0, pressStart = null, pressed = false;
$('list').addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch') return;
  const row = event.target instanceof Element ? event.target.closest('.note') : null;
  if (!(row instanceof HTMLElement)) return;
  pressStart = {x: event.clientX, y: event.clientY};
  pressed = false;
  clearTimeout(pressTimer);
  pressTimer = window.setTimeout(() => { pressed = true; longPressAt = Date.now(); openNoteMenu(row.dataset.id || '', pressStart.x, pressStart.y); }, 550);
});
for (const type of ['pointerup', 'pointercancel']) $('list').addEventListener(type, () => clearTimeout(pressTimer));
$('list').addEventListener('pointermove', event => {
  if (pressStart && Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y) > 10) clearTimeout(pressTimer);
});
// The tap that ends a long press does not also open the note.
$('list').addEventListener('click', event => { if (pressed) { pressed = false; event.preventDefault(); event.stopPropagation(); } }, true);
document.addEventListener('pointerdown', event => { if (!noteMenu.hidden && !(event.target instanceof Node && noteMenu.contains(event.target))) closeNoteMenu(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !noteMenu.hidden) closeNoteMenu(); });
for (const type of ['resize', 'blur']) addEventListener(type, () => closeNoteMenu());
$('list').addEventListener('scroll', () => closeNoteMenu());
// Delete in the list: the selected notes go to Trash (in Trash: deleted forever, after asking).
$('list').addEventListener('keydown', event => {
  if (event.key !== 'Delete' || locked) return;
  const row = event.target instanceof Element ? event.target.closest('.note') : null;
  if (!(row instanceof HTMLElement)) return;
  event.preventDefault();
  const ids = selectedIds(row.dataset.id || '');
  if (view.kind === 'trash') deleteForeverMany(ids);
  else if (ids.length) void applyDrop(ids, 'trash');
});
function selectNote(id, checked, extend = false) {
  const from = visibleNotes.findIndex(note => note.id === selectionAnchor);
  const to = visibleNotes.findIndex(note => note.id === id);
  const ids = extend && from >= 0 && to >= 0 ? visibleNotes.slice(Math.min(from, to), Math.max(from, to) + 1).map(note => note.id) : [id];
  for (const item of ids) {
    if (checked) checkedNotes.add(item);
    else checkedNotes.delete(item);
  }
  if (!extend || from < 0) selectionAnchor = id;
  highlight();
}
function renderList(notes, issues, savedFolders) {
  const folderNames = [...new Set([...savedFolders, ...collection.map(note => note.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b, language));
  const tagNames = [...new Set(collection.flatMap(note => note.tags))].sort((a, b) => a.localeCompare(b, language));
  const nav = $('navigation');
  nav.replaceChildren(...[['all', '▤'], ['favorites', '☆'], ['trash', '⊘']].map(([key, icon]) => {
    const button = navigationButton(icon, t(key), () => void navigate(key), 'nav-button');
    button.setAttribute('aria-pressed', String(selected(key)));
    if (key === 'favorites' || key === 'trash') dropTarget(button, key);
    return button;
  }));
  for (const [name, choices, kind, empty] of /** @type {const} */ ([['folders', folderNames, 'folder', 'noFolders'], ['tags', tagNames, 'tag', 'noTags']])) {
    const target = $(name);
    // Long lists fold away: closed by default past 12 entries, or as the user left them.
    const saved = preference(name + 'Group');
    const open = saved ? saved === 'open' : choices.length <= 12;
    target.hidden = !open;
    $(name + 'Toggle').setAttribute('aria-expanded', String(open));
    $(name + 'Count').textContent = choices.length ? String(choices.length) : '';
    if (!choices.length) message(target, t(empty));
    else target.replaceChildren(...choices.map(value => {
      const button = navigationButton(kind === 'tag' ? '#' : '›', value, () => void navigate(kind, value), 'facet');
      button.setAttribute('aria-pressed', String(selected(kind, value)));
      dropTarget(button, kind, value);
      // Rename or delete: the ⋯ button, a right-click, or a long press on a phone.
      const row = document.createElement('div');
      row.className = 'facet-row';
      const more = makeButton('⋯', event => { const box = more.getBoundingClientRect(); openFacetMenu(kind, value, box.left, box.bottom); event.stopPropagation(); }, 'facet-more');
      more.setAttribute('aria-label', tn(kind === 'tag' ? 'tagActions' : 'folderActions', value));
      more.title = more.getAttribute('aria-label');
      button.addEventListener('contextmenu', event => { event.preventDefault(); openFacetMenu(kind, value, event.clientX, event.clientY); });
      row.append(button, more);
      return row;
    }));
  }
  folderChoices = folderNames;
  if (active) fillFolderChoices($('folder').value);
  $('listHeading').textContent = view.value || t(view.kind);
  $('issues').hidden = !issues.length;
  $('issues').textContent = t('issues', issues.length);
  const visible = notes.filter(note => view.kind === 'favorites' ? note.favorite : view.kind === 'folder' ? note.folder === view.value : view.kind === 'tag' ? note.tags.includes(view.value) : true);
  visibleNotes = visible;
  const visibleIds = new Set(visible.map(note => note.id));
  for (const id of checkedNotes) if (!visibleIds.has(id)) checkedNotes.delete(id);
  if (!visibleIds.has(selectionAnchor)) selectionAnchor = '';
  if (!visible.length) message($('list'), t('noResults'));
  else $('list').replaceChildren(...visible.map(note => {
    const button = makeButton('', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) {
        if (event.shiftKey && !selectionAnchor && visibleIds.has(active?.id)) selectionAnchor = active.id;
        // Ctrl-click after opening a note: the open note joins the selection, as in a file manager.
        if (!checkedNotes.size && active && active.id !== note.id && visibleIds.has(active.id)) checkedNotes.add(active.id);
        selectNote(note.id, event.shiftKey || !checkedNotes.has(note.id), event.shiftKey);
        return;
      }
      if (active?.id === note.id && phoneLayout()) {
        mobilePane('editor');
        return;
      }
      // Opening a note shows it as the open one; it does not select it. Selection (Ctrl or Shift
      // click, a long press) is only for acting on several notes, and ends with the action.
      void run(async () => {
        display(await api('notes/' + note.id));
        checkedNotes.clear();
        selectionAnchor = note.id;
        highlight();
        if (matchMedia('(max-width: 760px)').matches) $('workspace').scrollTop = 0;
      });
    }, 'note');
    button.dataset.id = note.id;
    button.draggable = !note.deleted && !note.fileConflict;
    button.addEventListener('dragstart', event => {
      if (!button.draggable || locked) { event.preventDefault(); return; }
      draggedNotes = checkedNotes.has(note.id)
        ? visible.filter(item => checkedNotes.has(item.id) && !item.deleted && !item.fileConflict).map(item => item.id)
        : [note.id];
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData(noteDragType, JSON.stringify(draggedNotes));
    });
    button.addEventListener('dragend', () => {
      const cancelled = draggedNotes.length > 0;
      draggedNotes = [];
      for (const target of document.querySelectorAll('.drop-target')) target.classList.remove('drop-target');
      if (cancelled && !locked) void refresh().catch(failed);
    });
    const titleLine = document.createElement('span');
    titleLine.className = 'note-title-line';
    const title = document.createElement('strong');
    title.textContent = note.title || t('untitled');
    titleLine.append(title);
    if (note.favorite) {
      const star = document.createElement('span');
      star.className = 'note-star';
      star.setAttribute('aria-hidden', 'true');
      button.setAttribute('aria-description', t('favorites'));
      titleLine.append(star);
    }
    const snippet = document.createElement('span');
    snippet.className = 'snippet';
    snippet.textContent = snippetText(note.summary);
    const meta = document.createElement('small');
    meta.textContent = metaText(note);
    button.append(titleLine, snippet, meta);
    return button;
  }));
  highlight();
}
function highlight() {
  for (const button of $('list').querySelectorAll('button[data-id]')) {
    const id = button.getAttribute('data-id');
    button.setAttribute('aria-pressed', String(checkedNotes.has(id)));
    button.classList.toggle('is-active', id === active?.id);
  }
  $('clearSelection').hidden = !checkedNotes.size;
  const files = new Set(visibleNotes.flatMap(note => note.files || [])).size;
  $('count').textContent = checkedNotes.size ? t('selectedCount', checkedNotes.size)
    : t('count', visibleNotes.length) + (files ? ' · ' + t('countFiles', files) : '');
}
// The empty editor explains where notes are saved until there is a note, then gives the usual hint.
function updateEmptyText() {
  const key = collection.length ? 'emptyHelp' : 'emptyStorageWeb';
  $('emptyText').dataset.text = key;
  $('emptyText').textContent = t(key);
}
async function refresh() {
  const seq = ++round;
  const query = $('search').value;
  const all = await api('notes');
  const section = query || view.kind === 'trash' ? await api('notes?q=' + encodeURIComponent(query) + '&trash=' + Number(view.kind === 'trash')) : all;
  if (seq !== round || draggedNotes.length) return;
  collection = all.notes;
  updateEmptyText();
  $('emptyTrash').hidden = view.kind !== 'trash';
  $('emptyTrash').disabled = !section.trashCount;
  renderList(section.notes, section.conflicts, all.folders || []);
  return all;
}
async function checkCloudUpdates(force = false) {
  if (!force) return;
  if (checkingCloud || locked || dirty || conflict || currentSave || draggedNotes.length ||
      document.hidden || document.querySelector('dialog[open]')) { cloudPending = true; return; }
  cloudPending = false;
  checkingCloud = true;
  try {
    const current = active;
    const listing = await refresh();
    if (!listing || !current || current.deleted || active !== current || dirty || currentSave || locked) return;
    const summary = listing.notes.find(note => note.id === current.id);
    if (!summary && !listing.conflicts.length) {
      display(null);
      return;
    }
    if (summary && summary.revision !== current.revision) {
      const updated = await api('notes/' + current.id);
      if (active === current && !dirty && !currentSave && !locked) {
        const shell = /** @type {HTMLElement} */ (document.querySelector('.shell'));
        const pane = shell.dataset.mobilePane;
        const scroll = $('workspace').scrollTop;
        display(updated);
        mobilePane(pane);
        $('workspace').scrollTop = scroll;
      }
    }
  } catch (error) { failed(error); }
  finally { checkingCloud = false; }
}
async function newNote() {
  await run(async () => {
    const preset = view;
    const note = await api('notes', {method: 'POST', data: {
      folder: preset.kind === 'folder' ? preset.value : '',
      tags: preset.kind === 'tag' ? [preset.value] : [],
      favorite: preset.kind === 'favorites',
    }});
    if (view.kind === 'trash') view = {kind: 'all', value: ''};
    $('search').value = '';
    displayCreatedNote(note);
    $('title').focus();
    await refresh();
  });
}
async function patchActive(patch) {
  try {
    const note = await api('notes/' + active.id, {method: 'PATCH', data: {revision: active.revision, patch}});
    display(note);
    await refresh();
  } catch (error) {
    if (error.status === 409) {
      conflict = true;
      status('conflict');
      updateEditorActions();
    } else throw error;
  }
}
function releaseEditorImages() {
  editorRender++;
  for (const url of editorImageUrls) URL.revokeObjectURL(url);
  editorImageUrls.clear();
}
// iPhone and iPad (an iPad reports itself as a Mac with a touch screen).
const appleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let sharedFile = null;
async function downloadAttachment(file) {
  if (!file) return;
  try {
    const blob = await api('files/' + file.hash);
    // Safari on iPhone and iPad ignores downloads in a Home Screen app, and a new view cannot
    // show the file. The share sheet can: open it, save it to Files or send it on. It needs a
    // tap of its own once the file (perhaps still in Drive) has arrived, so a small window asks.
    const asFile = new File([blob], file.name, {type: blob.type || 'application/octet-stream'});
    if (appleTouch && navigator.canShare?.({files: [asFile]})) {
      sharedFile = asFile;
      $('shareFileName').textContent = file.name;
      $('shareFileDialog').showModal();
      return;
    }
    download(blob, file.name);
  } catch (error) { failed(error); }
}
$('shareFile').onclick = async () => {
  if (!sharedFile) return;
  try { await navigator.share({files: [sharedFile], title: sharedFile.name}); $('shareFileDialog').close(); }
  catch (error) { if (error?.name !== 'AbortError') failed(error); }
};
$('shareFileDialog').addEventListener('close', () => { sharedFile = null; });
function download(blob, name) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
// A picture that could not be shown. Safari shows nothing at all for a broken image, not even
// its alt text, so draw a small box that says so, with the reason.
function showMissingImage(element, error) {
  element.alt = t('missingImage');
  // Not on this device and not in Drive (404): it has not reached Drive from where it was added.
  const reason = error?.status === 404 ? t('imageNotSynced') : error?.message ? String(error.message).slice(0, 120) : '';
  element.title = reason;
  const text = [t('missingImage'), reason].filter(Boolean).join(' — ').replace(/[<>&"]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="64"><rect width="100%" height="100%" rx="8" fill="#eef3f9" stroke="#c9d6e6"/><text x="16" y="38" font-family="system-ui,sans-serif" font-size="14" fill="#4e627c">${text}</text></svg>`;
  element.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function renderEditor() {
  releaseEditorImages();
  const seq = editorRender;
  const files = new Map(active.attachments.map(file => [file.hash, file]));
  $('body').replaceChildren(renderMarkdown(draftBody, async (element, hash) => {
    try {
      if (!files.has(hash)) throw new Error('not attached to this note');
      const blob = await api('files/' + hash);
      if (!blob.type.startsWith('image/')) throw new Error('not an image (' + (blob.type || 'unknown type') + ', ' + blob.size + ' bytes)');
      if (seq !== editorRender) return;
      const url = URL.createObjectURL(blob);
      editorImageUrls.add(url);
      element.src = url;
    } catch (error) { showMissingImage(element, error); }
  }, hash => void downloadAttachment(files.get(hash)), tableLabels(), bodyChanges));
}
function editorRange() {
  const editor = $('body');
  if (editorSelection && editor.contains(editorSelection.commonAncestorContainer)) return editorSelection.cloneRange();
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  return range;
}
function restoreRange(range = editorRange()) {
  $('body').focus();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return range;
}
function insertFragment(range, fragment) {
  const editor = $('body');
  if (!editor.contains(range.commonAncestorContainer)) range = editorRange();
  range.deleteContents();
  const last = fragment.lastChild;
  if (!last) return;
  const start = range.startContainer;
  const element = start instanceof Element ? start : start.parentElement;
  const block = element?.closest('p, div, h1, h2, h3, h4, h5, h6');
  const hasBlocks = Array.from(fragment.children).some(child => child.matches('p, div, figure, table, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6'));
  if (hasBlocks && block?.parentElement === editor) {
    const after = range.cloneRange();
    after.setEnd(block, block.childNodes.length);
    const tail = /** @type {HTMLElement} */ (block.cloneNode(false));
    tail.append(after.extractContents());
    block.after(fragment, tail);
    if (!block.textContent && !block.querySelector('img, input')) block.remove();
    if (!tail.childNodes.length) tail.append(document.createElement('br'));
    range.selectNodeContents(tail);
    range.collapse(true);
  } else {
    range.insertNode(fragment);
    range.setStartAfter(last);
    range.collapse(true);
  }
  editorSelection = range.cloneRange();
  if (editor.isContentEditable) restoreRange(range);
}
function editorCommand(command, value = '', css = false) {
  restoreRange();
  document.execCommand('styleWithCSS', false, String(css));
  document.execCommand(command, false, value);
  rememberEditorSelection();
  bodyChanges();
}
function editLink() {
  const range = editorRange();
  const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const existing = element.closest('a[href]');
  const address = window.prompt(t('linkAddress'), existing?.href || 'https://');
  if (address === null) return;
  if (existing && !address.trim()) {
    existing.replaceWith(...existing.childNodes);
    bodyChanges();
    return;
  }
  const url = webLink(address.trim());
  if (!url) { explain('invalidLink'); return; }
  if (existing) {
    existing.href = url;
  } else {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.append(range.collapsed ? document.createTextNode(url) : range.extractContents());
    const fragment = document.createDocumentFragment();
    fragment.append(link);
    insertFragment(range, fragment);
  }
  bodyChanges();
}
function moreFormatting(tool) {
  if (!tool || !$('body').isContentEditable) return;
  if (['justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'].includes(tool)) return editorCommand(tool, '', true);
  const range = editorRange();
  if (tool === 'indent' || tool === 'outdent') {
    const editor = $('body');
    let target = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    if (target?.closest('li')) return editorCommand(tool);
    const blockSelector = 'p, div, h1, h2, h3, h4, h5, h6, blockquote';
    let paragraph = target?.closest(blockSelector);
    if (tool === 'indent' && paragraph === editor) {
      editorCommand('formatBlock', 'p');
      const anchor = window.getSelection().anchorNode;
      target = anchor instanceof Element ? anchor : anchor?.parentElement;
      paragraph = target?.closest(blockSelector);
    }
    if (!(paragraph instanceof HTMLElement) || paragraph === editor || !editor.contains(paragraph)) return;
    const previous = Number.parseInt(paragraph.style.marginInlineStart) || 0;
    const indentation = Math.max(0, Math.min(12, previous + (tool === 'indent' ? 2 : -2)));
    paragraph.style.marginInlineStart = indentation ? indentation + 'rem' : '';
    bodyChanges();
    return;
  }
  if (tool === 'checklist' || tool === 'richTable') {
    const fragment = richFragment(tool === 'checklist'
      ? '<p><input type="checkbox"> ' + t('task') + '</p>'
      : '<table><thead><tr><th><br></th><th><br></th></tr></thead><tbody><tr><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td></tr></tbody></table>');
    const firstCell = fragment.querySelector('th');
    insertFragment(range, fragment);
    if (firstCell) {
      range.selectNodeContents(firstCell);
      range.collapse(true);
      restoreRange(range);
    }
    bodyChanges();
    return;
  }
  const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const cell = element?.closest('td, th');
  if (!(cell instanceof HTMLTableCellElement) || cell.closest('.grid-table, .todo-table')) { explain('selectRichCell'); return; }
  if (tool === 'mergeCell') {
    const adjacent = cell.nextElementSibling;
    if (!(adjacent instanceof HTMLTableCellElement) || adjacent.rowSpan !== cell.rowSpan) return;
    if (cell.textContent && adjacent.textContent) cell.append(document.createElement('br'));
    cell.append(...adjacent.childNodes);
    cell.colSpan += adjacent.colSpan;
    adjacent.remove();
  } else if (tool === 'splitCell') {
    const span = cell.colSpan;
    cell.colSpan = 1;
    for (let index = 1; index < span; index++) {
      const sibling = document.createElement(cell.tagName);
      sibling.append(document.createElement('br'));
      cell.after(sibling);
    }
  } else if (tool === 'cellWidth') {
    const width = window.prompt(t('columnWidthPrompt'), '150');
    if (width === null || !/^[1-9]\d{1,2}$/.test(width)) return;
    const columnsBefore = Array.from(cell.parentElement.children).slice(0, cell.cellIndex)
      .reduce((total, entry) => total + (entry instanceof HTMLTableCellElement ? entry.colSpan : 0), 0);
    const table = cell.closest('table');
    for (const row of table.rows) {
      let column = 0;
      for (const entry of row.cells) {
        if (column === columnsBefore && entry.colSpan === cell.colSpan) entry.style.width = width + 'px';
        column += entry.colSpan;
      }
    }
  }
  bodyChanges();
}
function tableLabels() {
  return {
    todo:{title:t('todo'), done:t('taskDone'), task:t('task'), type:t('taskType'), details:t('taskDetails'), add:t('addTask'), remove:t('removeTask')},
    grid:{title:t('gridTable'), addRow:t('addRow'), removeRow:t('removeRow'), addColumn:t('addColumn'), removeColumn:t('removeColumn'),
      removeTable:t('removeTable'), column:index => t('columnLabel', index), cell:index => t('cellLabel', index)},
  };
}
function listAttachments() {
  $('attachments').hidden = !active.attachments.length;
  $('attachmentList').replaceChildren(...active.attachments.map(file => {
    const wrapper = document.createElement('div');
    const open = makeButton(file.name, () => void downloadAttachment(file));
    wrapper.append(open);
    if (!active.deleted && !active.fileConflict) {
      const remove = makeButton('×', () => void run(async () => {
        const attachments = active.attachments.filter(item => item.hash !== file.hash || item.name !== file.name);
        const body = attachments.some(item => item.hash === file.hash)
          ? draftBody
          : draftBody.replace(/!?\[[^\]\n]*\]\(attachment:([a-f0-9]{64})\)|<figure><img\b[^>]*data-attachment="([a-f0-9]{64})"[^>]*>(?:<figcaption>[^]*?<\/figcaption>)?<\/figure>|<img\b[^>]*data-attachment="([a-f0-9]{64})"[^>]*>/g,
            (match, ...hashes) => hashes.slice(0, 3).includes(file.hash) ? '' : match);
        await patchActive({attachments, body});
      }));
      remove.title = t('unattach');
      remove.setAttribute('aria-label', remove.title + ' ' + file.name);
      wrapper.append(remove);
    }
    return wrapper;
  }));
}
function formatText(tool) {
  const editor = $('body');
  if (!editor.isContentEditable) return;
  if (tool === 'link') { editLink(); return; }
  if (tool === 'highlight') { editorCommand('hiliteColor', $('highlightColor').value, true); return; }
  const selection = window.getSelection();
  if (tool === 'todo' || tool === 'table') {
    let block = selection.anchorNode;
    while (block && block !== editor && block.parentNode !== editor) block = block.parentNode;
    const labels = tableLabels();
    const table = tool === 'todo' ? createTodoTable(labels.todo, bodyChanges) : createGridTable(labels.grid, bodyChanges);
    if (block && block !== editor) editor.insertBefore(table, block.nextSibling);
    else editor.append(table);
    if (!table.nextSibling) {
      const paragraph = document.createElement('p');
      paragraph.append(document.createElement('br'));
      editor.append(paragraph);
    }
    bodyChanges();
    const firstField = table.querySelector('input[type="text"]');
    if (firstField instanceof HTMLElement) firstField.focus();
    return;
  }
  if (!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) editor.focus();
  if (tool === 'code') {
    if (!selection.rangeCount || selection.isCollapsed || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return;
    const range = selection.getRangeAt(0);
    if (range.toString().includes('\n')) return;
    const code = document.createElement('code');
    code.textContent = range.toString();
    range.deleteContents();
    range.insertNode(code);
    selection.collapse(code, code.childNodes.length);
  } else {
    const commands = {
      heading: ['formatBlock', 'h2'], bold: ['bold', ''], italic: ['italic', ''], underline: ['underline', ''],
      strike: ['strikeThrough', ''], clear: ['removeFormat', ''],
      bullet: ['insertUnorderedList', ''], numbered: ['insertOrderedList', ''], quote: ['formatBlock', 'blockquote'],
      codeBlock: ['formatBlock', 'pre'], divider: ['insertHorizontalRule', ''],
    };
    const [command, arg] = commands[tool];
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(command, false, arg);
    if (tool === 'clear') {
      for (const element of editor.querySelectorAll('u, font, span[style]')) {
        if (!element.textContent && !element.children.length) element.remove();
      }
    }
  }
  bodyChanges();
}

const LARGE_ZIP = 300 * 1024 * 1024;
function packageFiles(files) {
  const manifest = new TextEncoder().encode(JSON.stringify(files.map(file => ({path: file.webkitRelativePath || file.name, size: file.size}))));
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, manifest.length, true);
  return new Blob([header, manifest, ...files]);
}
// Wait for an action in progress, so a chosen file is never silently ignored.
async function idle() {
  for (let i = 0; locked && i < 600; i++) await new Promise(resolve => setTimeout(resolve, 50));
}
async function importSelection(files, isFolder = false) {
  if (!files.length) return;
  await idle();
  await run(async () => {
    explain('importing');
    // How far the import has come, in the message line.
    const watch = setInterval(async () => {
      const step = (await api('sync').catch(() => null))?.importing;
      if (step?.total) $('message').textContent = t('importing') + ' ' + step.done.toLocaleString(language) + ' / ' + step.total.toLocaleString(language);
    }, 700);
    try { await importBatches(files, isFolder); } finally { clearInterval(watch); }
  });
}
async function importBatches(files, isFolder) {
  {
    const notebooks = files.filter(file => /\.enex$/i.test(file.name));
    const remaining = files.filter(file => !/\.enex$/i.test(file.name));
    // Keep companion files together, but send each self-contained ENEX independently.
    const batches = [...notebooks.map(file => [file]), ...(remaining.length ? [remaining] : [])];
    let imported = 0, folders = 0, unchanged = 0, missing = 0;
    const errors = [];
    for (const batch of batches) {
      try {
        // A large single ZIP is restored piece by piece instead of being read into memory at once.
        const large = batch.length === 1 && /\.zip$/i.test(batch[0].name) && batch[0].size > LARGE_ZIP;
        const output = large ? await api('restore-backup', {method: 'POST', raw: batch[0]})
          // An Evernote export (.enex) holds one notebook, named by the file: it becomes a folder.
          : await api(isFolder || (batch.length === 1 && /\.enex$/i.test(batch[0].name)) ? 'import-batch?notebooks=1' : 'import-batch', {method: 'POST', raw: packageFiles(batch)});
        imported += output.imported;
        folders += output.folders || 0;
        unchanged += output.unchanged || 0;
        missing += output.missing || 0;
      } catch (error) {
        errors.push((batch.length === 1 ? batch[0].name : t('otherImportFiles')) + ' — ' + error.message);
        if (error.status === 412 || error.status === 403) break;
      }
    }
    view = {kind: 'all', value: ''};
    $('search').value = '';
    await refresh();
    const result = !imported && folders ? t('importedFolders', folders) : t('imported', imported);
    const notes = [unchanged && t('importUnchanged', unchanged), missing && t('importMissing', missing)].filter(Boolean);
    $('message').textContent = [result, ...notes, ...errors].join(' · ');
  }
}

$('new').onclick = $('emptyNew').onclick = $('mobileNew').onclick = () => void newNote();
$('mobileMenu').onclick = () => { mobilePane('menu'); $('mobileMenuBack').focus(); };
$('mobileMenuBack').onclick = () => { mobilePane('list'); $('mobileMenu').focus(); };
$('mobileNoteBack').onclick = () => {
  mobilePane('list');
  const row = Array.from($('list').querySelectorAll('button')).find(button => button.dataset.id === active?.id);
  (row || $('search')).focus();
};
$('home').onclick = () => void run(async () => {
  showTransfer(false);
  checkedNotes.clear();
  selectionAnchor = '';
  view = {kind: 'all', value: ''};
  $('search').value = '';
  display(null);
  $('workspace').scrollTop = 0;
  await refresh();
});
for (const name of ['folders', 'tags']) {
  $(name + 'Toggle').onclick = () => {
    const open = $(name + 'Toggle').getAttribute('aria-expanded') !== 'true';
    preference(name + 'Group', open ? 'open' : 'closed');
    $(name).hidden = !open;
    $(name + 'Toggle').setAttribute('aria-expanded', String(open));
  };
}
// The menu can shrink to an icon rail and the note list to a thin strip.
function applyPanes() {
  const shell = /** @type {HTMLElement} */ (document.querySelector('.shell'));
  const rail = preference('sidebarPane') === 'rail', listRail = preference('listPane') === 'rail';
  if (rail) shell.dataset.sidebar = 'rail'; else delete shell.dataset.sidebar;
  if (listRail) shell.dataset.list = 'rail'; else delete shell.dataset.list;
  /** @type {[string, boolean, string, string][]} */
  const toggles = [['toggleSidebar', rail, 'collapseSidebar', 'expandSidebar'], ['toggleList', listRail, 'collapseList', 'expandList']];
  for (const [id, collapsed, collapse, expand] of toggles) {
    $(id).setAttribute('aria-pressed', String(collapsed));
    $(id).dataset.label = collapsed ? expand : collapse;
    $(id).title = t($(id).dataset.label);
    $(id).setAttribute('aria-label', $(id).title);
  }
}
$('toggleSidebar').onclick = () => { preference('sidebarPane', preference('sidebarPane') === 'rail' ? 'full' : 'rail'); applyPanes(); };
$('toggleList').onclick = () => { preference('listPane', preference('listPane') === 'rail' ? 'full' : 'rail'); applyPanes(); };
/** Folder names for the note's folder menu, kept from the last list. */
let folderChoices = [];
const NEW_FOLDER = '\u0000new';
// The note's folder is chosen from a menu (typing a name saved every half-typed name as a folder).
function fillFolderChoices(current) {
  const names = [...new Set([...folderChoices, ...(current ? [current] : [])])].sort((a, b) => a.localeCompare(b, language));
  $('folder').replaceChildren(new Option(t('noFolder'), ''), ...names.map(name => new Option(name, name)), new Option(t('newFolderChoice'), NEW_FOLDER));
  $('folder').value = current || '';
  $('folder').dataset.current = current || '';
}
/** Whether the folder window creates a folder for the open note (from its folder menu). */
let folderForNote = false;
$('folder').addEventListener('change', () => {
  if ($('folder').value !== NEW_FOLDER) { $('folder').dataset.current = $('folder').value; changes(); return; }
  $('folder').value = $('folder').dataset.current || '';
  folderForNote = true;
  $('folderForm').reset();
  $('folderDialog').showModal();
  $('folderName').focus();
});
$('folderDialog').addEventListener('close', () => { folderForNote = false; });
$('addFolder').onclick = () => {
  folderForNote = false;
  $('folderForm').reset();
  $('folderDialog').showModal();
  $('folderName').focus();
};
$('folderForm').onsubmit = event => {
  event.preventDefault();
  const name = $('folderName').value.trim();
  if (!name) { $('folderName').focus(); return; }
  const forNote = folderForNote && active && !active.deleted;
  void run(async () => {
    const folder = await api('folders', {method: 'POST', data: {name}});
    $('folderDialog').close();
    if (forNote) {
      folderChoices = [...new Set([...folderChoices, folder.name])];
      fillFolderChoices(folder.name);
      changes();
      await flush();
      await refresh();
      return;
    }
    view = {kind: 'folder', value: folder.name};
    $('search').value = '';
    if (active?.folder !== folder.name) display(null);
    await refresh();
  });
};
// Folders and tags in the menu: rename, delete (a folder: keeping its notes, or with them).
function openFacetMenu(kind, value, x, y) {
  if (locked) return;
  closeNoteMenu();
  /** @type {Array<[string, () => void, string?]>} */
  const items = kind === 'folder'
    ? [['renameFolder', () => askRename('folder', value)], ['deleteFolderKeep', () => deleteFolder(value, 'keep')], ['deleteFolderNotes', () => deleteFolder(value, 'trash'), 'danger']]
    : [['renameTag', () => askRename('tag', value)], ['deleteTag', () => deleteTag(value), 'danger']];
  showMenu(items, x, y);
}
function askRename(kind, value) {
  $('renameHeading').textContent = t(kind === 'folder' ? 'renameFolder' : 'renameTag').replace(/\s*…$/, '');
  $('renameLabel').textContent = t(kind === 'folder' ? 'folderName' : 'tagName');
  $('renameInput').value = value;
  $('renameInput').maxLength = kind === 'folder' ? 240 : 80;
  const others = kind === 'folder' ? folderChoices : [...new Set(collection.flatMap(note => note.tags))];
  $('renameHint').hidden = true;
  $('renameInput').oninput = () => {
    const next = $('renameInput').value.trim();
    // Renaming to a name already in use joins the two.
    $('renameHint').hidden = !next || next === value || !others.includes(next);
    $('renameHint').textContent = tn(kind === 'folder' ? 'renameFolderMerge' : 'renameTagMerge', next);
  };
  $('renameForm').onsubmit = event => {
    event.preventDefault();
    const next = $('renameInput').value.trim();
    if (!next) return;
    $('renameDialog').close();
    if (next === value) return;
    void run(async () => {
      const result = await api(kind === 'folder' ? 'folders/rename' : 'tags/rename', {method: 'POST', data: {from: value, to: next}});
      if (selected(kind, value)) view = {kind, value: result.name};
      await reopenActive();
      await refresh();
      $('message').textContent = t('batchUpdated', result.changed);
    });
  };
  $('renameDialog').showModal();
  $('renameInput').select();
}
function deleteFolder(name, notesTo) {
  const count = collection.filter(note => note.folder === name).length;
  const question = notesTo === 'trash' ? tn('confirmDeleteFolderNotes', name, count) : tn('confirmDeleteFolderKeep', name, count);
  if (!window.confirm(question)) return;
  void run(async () => {
    const result = await api('folders/delete', {method: 'POST', data: {name, notes: notesTo}});
    if (selected('folder', name)) view = {kind: 'all', value: ''};
    await reopenActive();
    await refresh();
    $('message').textContent = tn(notesTo === 'trash' ? 'folderDeletedNotes' : 'folderDeleted', name, result.changed);
  });
}
function deleteTag(name) {
  if (!window.confirm(tn('confirmDeleteTag', name))) return;
  void run(async () => {
    const result = await api('tags/rename', {method: 'POST', data: {from: name, to: ''}});
    if (selected('tag', name)) view = {kind: 'all', value: ''};
    await reopenActive();
    await refresh();
    $('message').textContent = t('batchUpdated', result.changed);
  });
}
/** The open note after a change to many notes: shown again as it is now (or closed if it went to Trash). */
async function reopenActive() {
  if (!active) return;
  try {
    const note = await api('notes/' + active.id);
    display(note.deleted && view.kind !== 'trash' ? null : note);
  } catch (error) {
    if (error.status !== 404) throw error;
    display(null);
  }
}
for (const id of ['title', 'tagInput']) $(id).addEventListener('input', changes);
$('body').addEventListener('beforeinput', event => { if (event.target === $('body')) typeAfterMark(event); });
$('body').addEventListener('input', event => {
  if (event.target !== $('body')) return;
  if (event instanceof InputEvent && event.isComposing) return;
  applyInlineShortcut(event);
  if (event instanceof InputEvent && event.inputType === 'insertText' && /\s/u.test(event.data || '')) linkAtCaret();
  bodyChanges();
});
$('body').addEventListener('keydown', event => {
  if (event.target !== $('body')) return;
  if (event.key === 'Enter' && !event.isComposing) linkAtCaret();
  const anchor = window.getSelection().anchorNode;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement;
  if (event.key === 'Tab' && element?.closest('li') && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    rememberEditorSelection();
    editorCommand(event.shiftKey ? 'outdent' : 'indent');
    return;
  }
  applyBlockShortcut(event);
});
$('body').addEventListener('compositionend', event => { if (event.target === $('body')) bodyChanges(); });
$('body').addEventListener('paste', event => {
  if (event.target !== $('body') || !$('body').isContentEditable || !event.clipboardData) return;
  event.preventDefault();
  rememberEditorSelection();
  const images = [...event.clipboardData.files].filter(supportedImage);
  const html = event.clipboardData.getData('text/html');
  const plain = event.clipboardData.getData('text/plain');
  if (html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    for (const element of template.content.querySelectorAll('script, style, iframe, object, embed, svg, math, template, head, [hidden]')) element.remove();
    for (const element of template.content.querySelectorAll('[data-attachment], [data-clipboard-image]')) {
      element.removeAttribute('data-attachment');
      element.removeAttribute('data-clipboard-image');
    }
    const clipboardFiles = images.length;
    let clipboardIndex = 0;
    for (const image of template.content.querySelectorAll('img')) {
      const data = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z0-9+/=]+)$/i.exec(image.getAttribute('src') || '');
      let index = -1;
      if (clipboardIndex < clipboardFiles) index = clipboardIndex++;
      else if (data && data[2].length <= 55_924_056) {
        try {
          const bytes = Uint8Array.from(atob(data[2]), character => character.charCodeAt(0));
          index = images.length;
          images.push(new File([bytes], 'pasted-image.' + data[1].split('/')[1], {type:data[1]}));
        } catch { /* Ignore malformed clipboard images. */ }
      }
      image.removeAttribute('src');
      if (index >= 0) image.dataset.clipboardImage = String(index);
    }
    if (images.length) {
      void addAttachments(images, editorRange(), active.id, template);
      return;
    }
    const fragment = linkClipboardText(richFragment(template.innerHTML, element => element.remove()));
    if (fragment.textContent.trim() || fragment.querySelector('table, hr, input')) {
      insertFragment(editorRange(), fragment);
      bodyChanges();
    } else if (plain && !images.length) insertPastedText(plain);
  } else if (plain && !images.length) insertPastedText(plain);
  if (images.length) void addAttachments(images, editorRange(), active.id);
});
$('body').addEventListener('dragover', event => {
  if (event.dataTransfer?.types.includes('Files') && $('body').isContentEditable) event.preventDefault();
});
$('body').addEventListener('drop', event => {
  event.preventDefault();
  if (!$('body').isContentEditable || !event.dataTransfer?.files.length) return;
  const point = document.caretRangeFromPoint(event.clientX, event.clientY);
  const range = point && $('body').contains(point.startContainer) ? point : editorRange();
  void addAttachments([...event.dataTransfer.files], range, active.id);
});
$('body').addEventListener('click', event => {
  const link = event.target instanceof Element && event.target.closest('a[href]');
  if (link instanceof HTMLAnchorElement && $('body').isContentEditable && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    const url = webLink(link.href);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const image = event.target instanceof Element && event.target.closest('img[data-attachment]');
  selectedImage = image instanceof HTMLImageElement && $('body').isContentEditable ? image : null;
  $('imageActions').hidden = !selectedImage;
});
$('body').addEventListener('change', event => {
  if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') bodyChanges();
});
$('imageSize').onclick = () => {
  if (!selectedImage?.isConnected || !$('body').isContentEditable) return;
  const width = window.prompt(t('imageWidthPrompt'), selectedImage.style.width.replace('%', '') || '100');
  if (width === null || !/^(?:[1-9]\d?|100)$/.test(width)) return;
  selectedImage.style.width = width + '%';
  bodyChanges();
};
$('imageCaption').onclick = () => {
  if (!selectedImage?.isConnected || !$('body').isContentEditable) return;
  let figure = selectedImage.closest('figure');
  const caption = window.prompt(t('imageCaption'), figure?.querySelector('figcaption')?.textContent || '');
  if (caption === null) return;
  if (!figure) {
    const range = document.createRange();
    range.setStartBefore(selectedImage);
    range.collapse(true);
    figure = document.createElement('figure');
    figure.append(selectedImage);
    const fragment = document.createDocumentFragment();
    fragment.append(figure);
    insertFragment(range, fragment);
  }
  figure.querySelector('figcaption')?.remove();
  if (caption.trim()) {
    const text = document.createElement('figcaption');
    text.textContent = caption.trim();
    figure.append(text);
  }
  bodyChanges();
};
$('format').addEventListener('change', event => {
  if (!(event.target instanceof HTMLSelectElement) || !$('body').isContentEditable) return;
  const {id, value} = event.target;
  event.target.value = '';
  if (!value) return;
  if (id === 'paragraphStyle') editorCommand('formatBlock', value);
  if (id === 'fontFamily') editorCommand('fontName', value);
  if (id === 'fontScale') editorCommand('fontSize', value);
  if (id === 'tableFormat') moreFormatting(value);
  closeToolMenus();
});
$('highlightColor').onchange = () => editorCommand('hiliteColor', $('highlightColor').value, true);
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void refresh().catch(failed), 150);
});
$('format').addEventListener('mousedown', event => {
  if (event.target instanceof Element && event.target.closest('.color-custom, select, .highlight-control')) rememberEditorSelection();
  else event.preventDefault();
});
function closeToolMenus(except = null) {
  for (const menu of $('format').querySelectorAll('details[open]')) {
    if (menu !== except) menu.removeAttribute('open');
  }
}
$('format').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !(event.target instanceof Element)) return;
  const menu = event.target.closest('details[open]');
  if (!menu) return;
  event.preventDefault();
  closeToolMenus();
  menu.querySelector('summary').focus();
});
function showColorPalette(open) {
  $('colorPalette').hidden = !open;
  $('textColor').setAttribute('aria-expanded', String(open));
}
function renderColorPalette() {
  $('colorSwatches').replaceChildren(...palette.map(([color, label]) => {
    const button = makeButton('', () => applyTextColor(color));
    button.type = 'button';
    button.dataset.color = color;
    button.title = t(label);
    button.setAttribute('aria-label', t(label));
    button.style.setProperty('--swatch', color);
    return button;
  }));
}
function applyTextColor(color) {
  const editor = $('body');
  if (!/^#[a-f0-9]{6}$/.test(color) || !editor.isContentEditable) return;
  const range = editorSelection;
  showColorPalette(false);
  editor.focus();
  if (range && editor.contains(range.commonAncestorContainer)) {
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
  document.execCommand('styleWithCSS', false, 'false');
  document.execCommand('foreColor', false, color);
  $('colorIndicator').style.backgroundColor = color;
  bodyChanges();
}
$('textColor').onclick = () => {
  const open = $('colorPalette').hidden;
  if (open) rememberEditorSelection();
  showColorPalette(open);
  if (open) $('colorSwatches').querySelector('button')?.focus();
};
$('customTextColor').onchange = () => applyTextColor($('customTextColor').value);
$('colorControl').addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('colorPalette').hidden) {
    event.preventDefault();
    showColorPalette(false);
    $('textColor').focus();
  }
});
document.addEventListener('click', event => {
  if (event.target instanceof Node && !$('colorControl').contains(event.target)) showColorPalette(false);
  if (event.target instanceof Node && !$('format').contains(event.target)) closeToolMenus();
});
function rememberEditorSelection() {
  const selection = window.getSelection();
  if (!selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  if ($('body').contains(range.commonAncestorContainer)) editorSelection = range.cloneRange();
}
document.addEventListener('selectionchange', rememberEditorSelection);
$('format').addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const summary = event.target.closest('summary');
  if (summary) {
    if (!$('body').isContentEditable) event.preventDefault();
    closeToolMenus(summary.parentElement);
    return;
  }
  const button = event.target.closest('button[data-format], button[data-extra]');
  if (!(button instanceof HTMLButtonElement)) return;
  if (button.dataset.format) formatText(button.dataset.format);
  if (button.dataset.extra) moreFormatting(button.dataset.extra);
  closeToolMenus();
});
$('favorite').onclick = () => void run(() => patchActive({favorite: !active.favorite}));
// Print the open note; the browser's print window also offers Save as PDF.
$('printNote').onclick = () => { $('printTitle').textContent = $('title').value || t('untitled'); window.print(); };
addEventListener('beforeprint', () => { $('printTitle').textContent = $('title').value || t('untitled'); });
$('trash').onclick = () => void run(async () => {
  const deleted = !active.deleted;
  await patchActive({deleted});
  if (active.deleted === deleted && !conflict) {
    display(null);
    highlight();
    explain(deleted ? 'trashed' : 'restored');
  }
});
$('deleteForever').onclick = () => {
  if (!(active?.deleted || active?.fileConflict) || !window.confirm(t('confirmDeleteForever'))) return;
  const {id, revision} = active;
  void run(async () => {
    await api('notes/' + id, {method: 'DELETE', data: {revision}});
    checkedNotes.delete(id);
    if (active?.id === id) display(null);
    await refresh();
    explain('deletedForever');
  });
};
$('recover').onclick = () => void run(async () => {
  const {attachments, source} = active;
  const note = await api('notes', {method: 'POST', data: {...fields(), attachments, source, favorite: active.favorite}});
  clearDraft();
  displayCreatedNote(note);
  view = {kind: 'all', value: ''};
  $('search').value = '';
  await refresh();
}, false);
const supportedImage = file => /^image\/(?:png|jpeg|gif|webp)$/i.test(file.type) ||
  (!file.type && /\.(?:png|jpe?g|gif|webp)$/i.test(file.name));
/** @param {File[]} files @param {Range} range @param {string} noteId @param {HTMLTemplateElement} [clipboard] @param {boolean} [embedImages] */
async function addAttachments(files, range, noteId, clipboard, embedImages = true) {
  await run(async () => {
    if (active?.id !== noteId) return;
    const attachments = [...active.attachments];
    const fragment = document.createDocumentFragment();
    const links = [];
    for (const [index, file] of files.entries()) {
      const metadata = await api('files', {method: 'POST', raw: file, headers: {'X-Filename': encodeURIComponent(file.name)}});
      if (!attachments.some(item => item.hash === metadata.hash && item.name === metadata.name)) attachments.push(metadata);
      if (embedImages && supportedImage(file)) {
        const inline = clipboard?.content.querySelector('img[data-clipboard-image="' + index + '"]');
        if (inline instanceof HTMLImageElement) {
          inline.dataset.attachment = metadata.hash;
          if (!inline.alt) inline.alt = metadata.name;
          continue;
        }
        const figure = document.createElement('figure');
        const image = document.createElement('img');
        image.alt = metadata.name;
        image.dataset.attachment = metadata.hash;
        image.contentEditable = 'false';
        figure.append(image);
        fragment.append(figure);
      } else {
        links.push('[' + metadata.name.replace(/[\[\]\n]/g, '') + '](attachment:' + metadata.hash + ')');
      }
    }
    if (clipboard) fragment.prepend(linkClipboardText(richFragment(clipboard.innerHTML)));
    if (fragment.childNodes.length) {
      if (!clipboard) range.collapse(true);
      insertFragment(range, fragment);
    }
    const body = markdownFromEditor($('body'));
    const attachedBody = [body, links.join('\n')].filter(Boolean).join('\n\n');
    await patchActive({attachments, body: attachedBody});
    if (conflict) {
      active = {...active, attachments};
      draftBody = attachedBody;
      renderEditor();
      listAttachments();
    }
  });
}
function openAttachmentPicker(input) {
  if (!active || !$('body').isContentEditable) return;
  rememberEditorSelection();
  closeToolMenus();
  attachmentTarget = {range:editorRange(), noteId:active.id};
  input.click();
}
$('attach').onclick = () => openAttachmentPicker($('attachmentInput'));
$('insertImage').onclick = () => openAttachmentPicker($('imageInput'));
for (const input of [$('attachmentInput'), $('imageInput')]) {
  input.onchange = () => {
    const embedImages = input.id === 'imageInput';
    const files = [...input.files].filter(file => !embedImages || supportedImage(file));
    input.value = '';
    const target = attachmentTarget || {range:editorRange(), noteId:active?.id};
    attachmentTarget = null;
    if (files.length && target.noteId) void addAttachments(files, target.range, target.noteId, undefined, embedImages);
  };
}
function showTransfer(open) {
  $('transferToggle').setAttribute('aria-expanded', String(open));
  $('transferActions').hidden = !open;
}
$('transferToggle').onclick = () => showTransfer($('transferActions').hidden);
$('transfer').addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('transferActions').hidden) {
    showTransfer(false);
    $('transferToggle').focus();
  }
});
document.addEventListener('click', event => {
  if (event.target instanceof Node && !$('transfer').contains(event.target)) showTransfer(false);
});
$('clearSelection').onclick = () => { checkedNotes.clear(); selectionAnchor = ''; highlight(); };
$('import').onclick = $('emptyImport').onclick = () => { showTransfer(false); $('importInput').click(); };
$('folderImport').onclick = () => { showTransfer(false); $('folderInput').click(); };
for (const id of /** @type {const} */ (['importInput', 'folderInput'])) $(id).onchange = () => {
  const input = $(id);
  const files = [...input.files];
  input.value = '';
  void importSelection(files, id === 'folderInput');
};
// Export: the selected notes, one folder, or everything, in the chosen format. With Google
// Drive sync on, the full backup is already in Drive; the window says so.
const exportScope = () => /** @type {HTMLInputElement | null} */ (document.querySelector('input[name="exportScope"]:checked'))?.value || 'all';
/** The selected notes, or else the open note. */
const selectionOrOpen = () => checkedNotes.size ? [...checkedNotes] : active && !active.deleted && !active.fileConflict ? [active.id] : [];
function exportIds() {
  const scope = exportScope();
  if (scope === 'selected') return selectionOrOpen();
  if (scope === 'folder') return collection.filter(note => note.folder === $('exportFolder').value && !note.fileConflict).map(note => note.id);
  return null;
}
function updateExportDialog() {
  $('exportSelectedLabel').textContent = t('exportScopeSelected', selectionOrOpen().length);
  $('exportScopeSelected').disabled = !selectionOrOpen().length;
  $('exportFolder').disabled = exportScope() !== 'folder';
  $('exportScopeFolder').disabled = !$('exportFolder').options.length;
  const ids = exportIds();
  $('confirmExport').disabled = Array.isArray(ids) && !ids.length;
  $('exportHint').textContent = t($('exportFormat').value === 'zip' ? 'exportBackupHelp' : 'exportPortableHelp');
  // Connected but not up to date (sign-in expired, first sync not finished): don't promise a backup.
  const stale = driveState?.connected && (Boolean(driveState.lastError) || !driveState.lastSync);
  $('exportDrive').textContent = t(!driveState?.connected ? 'exportDriveOff' : stale ? 'exportDriveStale' : 'exportDriveOn');
  $('exportDrive').classList.toggle('attention', Boolean(stale));
}
function openExport(ids) {
  showTransfer(false);
  $('transferToggle').focus();
  const folders = [...new Set(collection.filter(note => note.folder && !note.fileConflict).map(note => note.folder))].sort((a, b) => a.localeCompare(b, language));
  $('exportFolder').replaceChildren(...folders.map(name => new Option(name, name)));
  if (view.kind === 'folder' && folders.includes(view.value)) $('exportFolder').value = view.value;
  // Start from what the person is looking at: their selection, the open folder, or everything.
  const start = ids?.length || checkedNotes.size > 1 ? 'selected' : view.kind === 'folder' && folders.includes(view.value) ? 'folder' : 'all';
  $(start === 'selected' ? 'exportScopeSelected' : start === 'folder' ? 'exportScopeFolder' : 'exportScopeAll').checked = true;
  $('exportFormat').value = 'zip';
  updateExportDialog();
  $('exportDialog').showModal();
}
for (const radio of document.querySelectorAll('input[name="exportScope"]')) radio.addEventListener('change', updateExportDialog);
$('exportFolder').onchange = updateExportDialog;
$('exportFormat').onchange = updateExportDialog;
$('exportForm').onsubmit = event => {
  event.preventDefault();
  const ids = exportIds() ?? undefined;
  const format = $('exportFormat').value;
  void run(async () => {
    explain('preparingExport');
    // The export is built on this device and saved as a file.
    const response = await fetch('/api/export', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids, format, scope: exportScope()})});
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || response.statusText);
    download(await response.blob(), decodeURIComponent(response.headers.get('X-Filename') || 'Plain-Notes.zip'));
    $('exportDialog').close();
    const missing = Number(response.headers.get('X-Missing-Files')) || 0;
    if (missing) $('message').textContent = t('exportMissing', missing);
    else explain('downloaded');
  });
};
$('export').onclick = () => openExport();
$('settings').onclick = () => void run(async () => {
  $('displayName').value = displayName;
  showDrive(await api('sync'));
  showInstall();
  showStorageWhere();
  void showUsage();
  $('settingsDialog').showModal();
});
$('settingsClose').onclick = () => $('settingsDialog').close();
// A click outside a window (on the dimmed page) closes it, like Esc. Not the first-run
// windows, which need an answer. A press that starts inside (selecting text) does not count.
for (const dialog of document.querySelectorAll('dialog')) {
  if (dialog.id.startsWith('welcome')) continue;
  const outside = event => {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', event => { pressedOutside = outside(event); });
  dialog.addEventListener('click', event => {
    if (!pressedOutside || !outside(event)) return;
    pressedOutside = false;
    // Finish a field being typed in (its change saves it) before the window goes.
    if (dialog.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
    dialog.close();
  });
}
$('settingsForm').onsubmit = event => {
  event.preventDefault();
  $('settingsDialog').close();
};
function saveDisplayName(value) {
  displayName = value.trim().slice(0, 40);
  preference('displayName', displayName);
  updateBrand();
}
$('displayName').onchange = () => saveDisplayName($('displayName').value);
$('displayName').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    $('displayName').blur();
  }
});
function finishWelcome(value) {
  welcomed = true;
  preference('welcomeCompleted', '1');
  saveDisplayName(value);
  $('welcomeStorage').close();
}
// First run: language and name, then where notes are kept: this device only, a folder (on a
// computer) or Google Drive sync.
$('welcomeForm').onsubmit = event => {
  event.preventDefault();
  $('welcomeDialog').close();
  showWelcomeStorage();
};
function showWelcomeStorage() {
  const folder = folderApi?.status?.() || {chosen: false};
  const hint = $('welcomeStorage').querySelector('.hint');
  if (hint) {
    if (folder.chosen) { hint.removeAttribute('data-text'); hint.textContent = t('folderChosen').replace('{name}', folder.name) + ' ' + t('welcomeNoSignIn'); }
    else { hint.setAttribute('data-text', 'cloudWelcomeWeb'); hint.textContent = t('cloudWelcomeWeb'); }
  }
  // Notes kept only in the browser: say plainly when that storage can be erased.
  $('welcomeBrowserWarning').hidden = folder.chosen;
  $('welcomeFolder').hidden = !folderSupported || folder.chosen;
  if (!$('welcomeStorage').open) $('welcomeStorage').showModal();
}
// Skip the name: the same next step, with no name (Plain Notes then says "notetaker").
$('welcomeSkip').onclick = () => { $('welcomeName').value = ''; $('welcomeForm').requestSubmit(); };
$('skipWelcome').onclick = () => finishWelcome($('welcomeName').value.trim());

// The notes folder (computers with Chrome or Edge): notes saved as ordinary files in a folder
// the person picks. Elsewhere notes stay in the browser's storage, with a clear warning.
const folderApi = /** @type {any} */ (globalThis).plainNotesFolder;
const folderSupported = Boolean(folderApi?.supported);
async function pickFolder() {
  try {
    if (/** @type {any} */ (globalThis).__PLAIN_NOTES_TEST_FOLDER__) return await navigator.storage.getDirectory();
    return await /** @type {any} */ (window).showDirectoryPicker({id: 'plain-notes', mode: 'readwrite', startIn: 'documents'});
  } catch (error) {
    if (error?.name === 'AbortError') return null;
    throw error;
  }
}
/** Use a folder the person picked; offer to bring notes back if it already has some. */
async function useFolder(handle) {
  const {restorable} = await folderApi.choose(handle);
  const name = folderApi.status().name;
  const restore = restorable > 0 && window.confirm(t('folderRestoreAsk', restorable).replace('{name}', name));
  explain('busy');
  const {restored} = await folderApi.start({restore});
  if (restored) await refresh();
  $('message').textContent = restored ? t('folderRestored', restored) : t('folderChosen').replace('{name}', name);
  showStorageWhere();
  showFolderNotice();
  if ($('settingsDialog').open) void showUsage();
}
// Settings → Where your notes are: the folder and its buttons, or browser storage with its
// warning and (on a computer) the button to start using a folder.
function showStorageWhere() {
  const state = folderApi?.status?.() || {chosen: false};
  $('storageWhereText').hidden = !state.chosen;
  if (state.chosen) $('storageWhereText').textContent = t('storageFolder').replace('{name}', state.name);
  $('browserWarning').hidden = state.chosen;
  $('folderDontEdit').hidden = !state.chosen;
  $('folderChoose').hidden = state.chosen || !folderSupported;
  $('folderLocationHint').hidden = state.chosen || !folderSupported;
  $('folderStop').hidden = !state.chosen;
}
function showFolderNotice() {
  const state = folderApi?.status?.() || {chosen: false};
  $('folderNotice').hidden = !state.chosen || state.ready;
  if (state.chosen) $('folderNoticeText').textContent = t('folderNeedsPermission').replace('{name}', state.name)
    + (driveState?.summary?.notUploaded ? ' ' + t('driveFolderWaiting', driveState.summary.notUploaded) : '');
}
$('welcomeFolder').onclick = async () => {
  const handle = await pickFolder();
  if (!handle) return;
  void run(async () => {
    await useFolder(handle);
    showWelcomeStorage();
  });
};
// Moving notes between folders, writing them all to a new one, or stopping can take a while
// with many files. It runs beside the app (Settings and the notes stay usable), shows how far
// it has come, and waits for a sync that is under way; sync waits for it in turn.
let folderBusy = false;
const folderButtons = /** @type {const} */ (['folderChoose', 'folderStop']);
async function folderAction(task, stopping = false) {
  if (folderBusy) return;
  if (stopping && folderApi.status().syncing) { $('message').textContent = t('folderWaitSync'); return; }
  folderBusy = true;
  for (const id of folderButtons) $(id).disabled = true;
  if (stopping) $('driveSyncNow').disabled = true;
  const stay = event => { event.preventDefault(); event.returnValue = ''; };
  addEventListener('beforeunload', stay);
  const watch = setInterval(() => {
    const work = folderApi.status().work;
    if (!work) return;
    const count = work.total ? work.done.toLocaleString(language) + ' / ' + work.total.toLocaleString(language) : '';
    $('message').textContent = t(work.phase === 'release' ? 'folderWorkRelease' : 'folderWorkWrite', count);
  }, 500);
  try { await task(); } catch (error) { failed(error); }
  finally {
    clearInterval(watch);
    removeEventListener('beforeunload', stay);
    folderBusy = false;
    for (const id of folderButtons) $(id).disabled = false;
    $('driveSyncNow').disabled = false;
    showStorageWhere();
    showFolderNotice();
    if ($('settingsDialog').open) void showUsage();
  }
}
$('folderChoose').onclick = async () => {
  if (folderBusy) return;
  const handle = await pickFolder();
  if (handle) void folderAction(() => useFolder(handle));
};
$('folderStop').onclick = () => {
  if (folderBusy || !window.confirm(t('folderStopConfirm'))) return;
  void folderAction(async () => { await folderApi.stop(); explain('folderStopped'); }, true);
};
$('folderAllow').onclick = () => void run(async () => {
  if (await folderApi.allow()) { showFolderNotice(); showStorageWhere(); }
});
// Google Drive sync: every device keeps a full copy and syncs through the user's own Drive.
// Sync itself is automatic (after edits, every minute, and when the window comes back);
// the window follows its status so changes from other devices appear without any button.
let driveWatch = 0;
let driveFollow = 0;
let driveState = null;
const tx = (key, text) => (strings[language]?.[key] || strings.en[key] || key).replace('{n}', text);
function syncAgo(iso) {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return t('timeJustNow');
  if (minutes < 60) return t('timeMinutes', minutes);
  return new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(iso));
}
/** How far a sync has come, as notes and attachments (the numbers Settings shows), or as files. */
function syncCount(progress) {
  if (!(progress?.total > 20)) return '';
  const number = n => n.toLocaleString(language);
  if (progress.comparing) return t('syncComparing', number(progress.done) + ' / ' + number(progress.total));
  const part = (key, step) => step?.total ? t(key, number(step.done) + ' / ' + number(step.total)) : '';
  const split = [part('syncCountNotes', progress.notes), part('syncCountFiles', progress.files)].filter(Boolean).join(' · ');
  return split || number(progress.done) + ' / ' + number(progress.total);
}
function driveText(state) {
  if (!state.configured) return t('driveNotConfigured');
  if (!state.connected) return state.vaultGone ? t('driveVaultGone') : /sign-in expired/i.test(state.lastError || '') ? t('driveExpired') : t('driveNotConnected');
  if (state.syncing) {
    const progress = syncCount(state.progress) ? t('syncingSuffix') + ' ' + syncCount(state.progress) : '';
    if (!state.lastSync) return t('driveFirstSync') + (progress ? ' ' + progress : '');
    return progress || t('driveSyncing');
  }
  // The hour-long Google sign-in ran out: one tap on Sync now renews it (never asked on its own).
  if (state.lastError && state.signIn) return t('driveSignInAgain');
  if (state.lastError) return tx('driveProblem', state.lastError.replace(/\.?$/, '.'));
  // Attachments this device only had as placeholders, from a Drive copy since deleted.
  const unavailable = (state.summary?.unavailable ? ' ' + t('driveUnavailable', state.summary.unavailable) : '')
    // Attachments kept in the notes folder that this browser may not read right now.
    + (state.summary?.notUploaded ? ' ' + t('driveFolderWaiting', state.summary.notUploaded) : '');
  return (state.lastSync ? tx('driveAuto', syncAgo(state.lastSync)) : t('driveNever')) + unavailable;
}
// On a phone the status bar sits under the note only: the list shows sync progress and the
// latest message too.
function showPhoneStatus() {
  const text = [$('message').textContent, $('storageLine').textContent].filter(Boolean).join('\n');
  $('phoneStatus').textContent = text;
}
// A message stays while it keeps changing (progress), then clears after a while so an old
// result ("Deleted the copy in Google Drive") does not sit beside what is happening now.
let messageTimer = 0;
new MutationObserver(() => {
  clearTimeout(messageTimer);
  if ($('message').textContent) messageTimer = window.setTimeout(() => { $('message').textContent = ''; }, 20_000);
  showPhoneStatus();
}).observe($('message'), {childList: true, characterData: true, subtree: true});
function showSyncBadge(state) {
  const badge = $('syncBadge');
  const expired = !state?.connected && /sign-in expired/i.test(state?.lastError || '');
  // Sync off: the same place offers to turn it on, opening the sync window in one click.
  const off = Boolean(state) && !state.connected && !expired && !state.deleting;
  badge.hidden = !state?.configured && !state?.connected;
  badge.classList.toggle('off', off);
  // Status bar: always where the notes are saved, plus what sync is doing: how far a sync or a
  // delete of the Drive copy has come, then whether the Drive copy is up to date.
  const number = n => n.toLocaleString(language);
  const count = step => step?.total ? number(step.done) + ' / ' + number(step.total) : '';
  const step = state?.deleting;
  const syncing = state?.syncing && syncCount(state.progress) ? t('syncingSuffix') + ' ' + syncCount(state.progress) : t('syncingSuffix');
  // Offline: say so rather than "Synced just now"; edits go to Drive once the device is back online.
  const offline = Boolean(state?.connected) && (!navigator.onLine || Boolean(state?.offline));
  const suffix = offline ? t('syncOfflineSuffix') : step ? (step.phase === 'download' ? t('driveDeletingDownload', count(step)) : count(step) ? t('driveDeletingFiles', count(step)) : t('driveDeleting'))
    : !state?.connected ? '' : state.syncing ? syncing : (expired || state.lastError) ? t('syncProblemSuffix') : state.lastSync ? t('syncedSuffix') : t('syncingSuffix');
  badge.classList.toggle('offline', offline);
  $('storageLine').textContent = t('storedInBrowser') + (suffix ? ' · ' + suffix : '');
  showPhoneStatus();
  if (badge.hidden) return;
  if (off) {
    badge.classList.remove('busy', 'problem');
    $('syncBadgeText').textContent = t('connectCloud');
    badge.title = driveText(state);
    return;
  }
  if (offline) {
    badge.classList.remove('busy', 'problem');
    $('syncBadgeText').textContent = t('syncBadgeOffline');
    badge.title = t('syncOfflineSuffix');
    return;
  }
  const problem = expired || (Boolean(state.lastError) && !state.syncing);
  badge.classList.toggle('busy', Boolean(state.syncing));
  badge.classList.toggle('problem', problem);
  const percent = state.syncing && state.progress?.total > 20 ? ' ' + Math.floor(100 * state.progress.done / state.progress.total) + '%' : '';
  $('syncBadgeText').textContent = state.syncing ? t('syncBadgeBusy') + percent : problem ? t('syncBadgeProblem')
    : state.lastSync ? tx('syncBadgeOn', syncAgo(state.lastSync)) : t('syncBadgeBusy');
  badge.title = driveText(state);
}
function showDrive(state) {
  driveState = state;
  showFolderNotice();
  $('driveAttachments').hidden = !state.connected;
  // Pressed while this device keeps every attachment.
  $('keepAttachments').setAttribute('aria-pressed', String(preference('keepAttachments') === 'on'));
  const usage = state.connected && state.driveUsage;
  $('driveUsage').hidden = !usage;
  if (usage) $('driveUsage').textContent = t('driveUsage', usage.files).replace('{size}', size(usage.bytes));
  const connected = state.connected;
  const text = driveText(state);
  const problem = (Boolean(state.lastError) && !state.syncing) || !state.configured;
  for (const id of ['driveStatus', 'driveSettingsStatus']) {
    $(id).textContent = text;
    const line = $(id).parentElement;
    line.classList.toggle('on', connected && !state.syncing && !problem);
    line.classList.toggle('busy', connected && Boolean(state.syncing));
    line.classList.toggle('problem', problem && (connected || Boolean(state.lastError)));
  }
  $('settingsAccountCloud').textContent = t(connected ? 'driveManage' : 'driveConnect');
  $('driveConnect').hidden = connected;
  $('driveConnect').disabled = !state.configured;
  $('driveSyncNow').hidden = !connected;
  // While notes move between folders, sync waits.
  // Busy syncing, or attachments are moving back from the folder: no second sync.
  $('driveSyncNow').disabled = Boolean(state.syncing) || folderApi?.status?.().work?.phase === 'release';
  $('driveDisconnect').hidden = !connected;
  $('driveDeleteSynced').hidden = !connected;
  showSyncBadge(state);
  // While a sync runs and the dialog is open, keep following it until it finishes.
  clearTimeout(driveFollow);
  if (connected && state.syncing && $('cloudAccountDialog').open) {
    driveFollow = window.setTimeout(() => void pollDrive(), 1500);
  }
}
// Settings: how much this device holds, and how much room the browser gives this site.
async function showUsage() {
  const line = $('storageUsage');
  try {
    const usage = await api('usage');
    const files = t('usageFiles', usage.attachments) + (usage.driveOnly ? ' (' + t('usageDriveOnly', usage.driveOnly) + ')' : '');
    // Notes in a folder: how much the folder holds. Notes in the browser: its space and promises.
    if (usage.folder) {
      line.textContent = [t('usageNotes', usage.notes), files, t('usageFolder').replace('{size}', size(usage.folderBytes + usage.bytes))].join(' · ') + '.';
      line.classList.remove('low');
      return;
    }
    const parts = [t('usageNotes', usage.notes), files, t('usageSize').replace('{size}', size(usage.bytes))];
    const estimate = await navigator.storage?.estimate?.().catch(() => null);
    const free = estimate?.quota ? Math.max(0, estimate.quota - (estimate.usage || 0)) : null;
    if (free !== null) parts.push(t('usageFree').replace('{size}', size(free)));
    const low = free !== null && (free < 200e6 || (estimate?.usage || 0) / (estimate?.quota || 1) > 0.9);
    // Whether the browser promised not to clear this site's storage when space runs low.
    const persisted = await navigator.storage?.persisted?.().catch(() => null);
    const protection = persisted === true ? ' ' + t('storageProtected') : persisted === false ? ' ' + t('storageNotProtected') : '';
    line.textContent = parts.join(' · ') + '.' + protection + (low ? ' ' + t('usageLow') : '');
    line.classList.toggle('low', low);
  } catch { line.textContent = ''; }
}
async function pollDrive() {
  const before = driveState;
  const state = await api('sync').catch(() => null);
  if (!state) return null;
  showDrive(state);
  // A finished sync that brought changes from Drive: show them, including in the open note.
  const finished = state.lastSync && state.lastSync !== before?.lastSync && !state.syncing;
  const summary = state.summary || {};
  if (finished && (summary.downloaded || summary.deletedHere || summary.conflicts)) await checkCloudUpdates(true);
  return state;
}
async function openDrive(parent) {
  parent?.close();
  const state = await api('sync');
  $('cloudAccountDialog').showModal();
  showDrive(state);
}
$('welcomeCloud').onclick = () => void run(async () => {
  finishWelcome($('welcomeName').value.trim());
  await openDrive($('welcomeStorage'));
});
$('settingsAccountCloud').onclick = () => void run(() => openDrive($('settingsDialog')));
$('syncBadge').onclick = () => void run(() => openDrive(null));
for (const name of ['online', 'offline']) addEventListener(name, () => { if (driveState) showSyncBadge(driveState); });
$('driveConnect').onclick = () => void run(async () => {
  const {url} = await api('sync/connect', {method: 'POST', data: {}});
  $('driveStatus').textContent = t('driveWaiting');
  $('driveStatus').classList.remove('attention');
  clearInterval(driveWatch);
  const started = Date.now();
  driveWatch = window.setInterval(() => void (async () => {
    const state = await api('sync').catch(() => null);
    if (!state || Date.now() - started > 10 * 60_000) { clearInterval(driveWatch); return; }
    if (state.connected) {
      showDrive(state);
      if (state.lastSync && !state.syncing) { clearInterval(driveWatch); await refresh(); }
    }
  })(), 1500);
});
$('driveSyncNow').onclick = () => void run(async () => {
  showDrive({...driveState, syncing: true});
  await api('sync/run', {method: 'POST', data: {}});
  await pollDrive();
  await refresh();
});
$('driveDisconnect').onclick = async () => {
  const driveOnly = (await api('usage').catch(() => ({})))?.driveOnly;
  if (!window.confirm(t('driveConfirmDisconnect') + (driveOnly ? ' ' + t('disconnectStubs') : ''))) return;
  void run(async () => showDrive(await api('sync/disconnect', {method: 'POST', data: {deleteCloud: false}})));
};
// Attachments from other devices download when opened; a device can keep them all instead,
// or give back the space of attachments that are safely in Drive.
// Download all: keep every attachment here from now on, starting with a sync that fetches them.
$('keepAttachments').onclick = () => {
  preference('keepAttachments', 'on');
  $('keepAttachments').setAttribute('aria-pressed', 'true');
  void api('sync/run', {method: 'POST', data: {}}).then(() => pollDrive()).catch(() => null);
};
// Remove downloaded: back to downloading on open, and give back the space they use.
$('releaseSpace').onclick = () => void run(async () => {
  preference('keepAttachments', 'off');
  $('keepAttachments').setAttribute('aria-pressed', 'false');
  const freed = await api('attachments/release', {method: 'POST', data: {}});
  $('message').textContent = t('releaseDone', freed.released).replace('{size}', size(freed.bytes));
  if ($('settingsDialog').open) void showUsage();
});
// Deleting the Drive copy asks once more, in its own window, with what it means.
$('driveDeleteSynced').onclick = () => $('driveDeleteDialog').showModal();
// It runs on its own, not under the app's lock, so the rest of the app (Settings included)
// stays usable for the minutes it can take.
let deletingDrive = false;
$('driveDeleteConfirm').onclick = async () => {
  $('driveDeleteDialog').close();
  if (deletingDrive) return;
  deletingDrive = true;
  $('driveDeleteSynced').disabled = true;
  // Progress shows in the status bar; closing the window meanwhile asks first, since that
  // would stop the delete halfway.
  showSyncBadge({...driveState, deleting: {phase: 'download', done: 0, total: 0}});
  const watch = setInterval(async () => {
    const state = await api('sync').catch(() => null);
    if (state?.deleting) showSyncBadge(state);
  }, 1000);
  const stay = event => { event.preventDefault(); event.returnValue = ''; };
  addEventListener('beforeunload', stay);
  try {
    const result = await api('sync/disconnect', {method: 'POST', data: {deleteCloud: true}});
    showDrive(result);
    // Files Plain Notes did not create keep their folder in Drive: say so.
    if (result.kept) $('message').textContent = t('driveDeletedKept');
    else explain('driveDeleted');
  } catch (error) { failed(error); void pollDrive(); }
  finally {
    clearInterval(watch);
    removeEventListener('beforeunload', stay);
    deletingDrive = false;
    $('driveDeleteSynced').disabled = false;
  }
};
$('cloudAccountDialog').addEventListener('close', () => { clearInterval(driveWatch); clearTimeout(driveFollow); });

// Installing the browser app: Chrome and Edge offer an install prompt; Safari on iPhone and
// iPad installs through Share → Add to Home Screen.
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || /** @type {any} */ (navigator).standalone === true;
// Settings → Use it as an app: installed, or how to install it in each browser, with a
// one-click button where the browser offers it.
function showInstall() {
  $('installSettings').hidden = false;
  const done = installed();
  $('installHint').textContent = t(done ? 'installDone' : 'installIntro');
  $('installWays').hidden = done;
  $('installApp').hidden = done || !installPrompt;
}
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; showInstall(); });
window.addEventListener('appinstalled', () => { installPrompt = null; showInstall(); });
$('installApp').onclick = () => void run(async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  showInstall();
});
function returnToWelcomeName() {
  $('welcomeStorage').close();
  $('welcomeDialog').showModal();
}
$('welcomeStorage').addEventListener('cancel', event => {
  event.preventDefault();
  returnToWelcomeName();
});
$('welcomeDialog').addEventListener('cancel', event => event.preventDefault());
function languageSelects() { return /** @type {HTMLSelectElement[]} */ ([$('language'), $('welcomeLanguage')]); }
async function changeLanguage(choice) {
  languageChoice = choice;
  language = resolveLanguage();
  await loadLanguage(language);
  applyPreferences();
  if (active) { renderEditor(); updateEditorActions(); }
  // Texts filled in from state follow the new language too.
  if (driveState) showDrive(driveState);
  if (!$('installSettings').hidden) showInstall();
  if ($('settingsDialog').open) { void showUsage(); showStorageWhere(); }
  showFolderNotice();
  void refresh().catch(failed);
}
// Chosen in Settings or on the first screen; "Device language" follows the device from then on.
for (const select of languageSelects()) select.onchange = () => { preference('language', select.value); void changeLanguage(select.value); };
window.addEventListener('languagechange', () => { if (languageChoice === 'system') void changeLanguage('system'); });
$('theme').onchange = () => {
  theme = $('theme').value;
  preference('theme', theme);
  applyPreferences();
};
function showEditorSize() {
  const value = Number($('editorSize').value);
  $('editorSizeValue').textContent = String(value);
  $('editorSize').style.setProperty('--fill', ((value - 12) / 10 * 100) + '%');
}
// The note text follows the slider as it moves; the choice is saved when it is let go.
$('editorSize').oninput = () => {
  editorSize = Number($('editorSize').value);
  showEditorSize();
  applyPreferences();
};
$('editorSize').onchange = () => preference('editorSize', String(editorSize));
dark.addEventListener('change', applyPreferences);
$('emptyTrash').onclick = () => void run(async () => {
  const {count, revision} = await api('trash');
  if (!count) return refresh();
  if (!window.confirm(t('confirmEmptyTrash', count))) return;
  try {
    const {deleted, remaining} = await api('trash', {method: 'DELETE', data: {revision}});
    if (active && deleted.includes(active.id)) display(null);
    explain(remaining ? 'trashRemaining' : 'trashEmptied', remaining);
  } finally {
    await refresh();
  }
});
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => {
  const error = dialog.querySelector('.dialog-error');
  if (error) error.textContent = '';
});
let awaitingCapture = null;
function showSelectionCapture() {
  if (!awaitingCapture || document.querySelector('dialog[open]')) return;
  const {title, source, body, shortened} = awaitingCapture;
  awaitingCapture = null;
  const form = $('selectionCaptureForm');
  /** @type {HTMLInputElement} */ (form.elements.namedItem('title')).value = title;
  /** @type {HTMLInputElement} */ (form.elements.namedItem('source')).value = source;
  form.querySelector('textarea').value = body;
  $('captureShortened').hidden = !shortened;
  $('selectionCaptureDialog').showModal();
}
document.addEventListener('plain-notes-capture', event => {
  if (!(event instanceof CustomEvent) || $('selectionCaptureDialog').open || awaitingCapture) return;
  const {text, title, source, shortened} = event.detail || {};
  const url = typeof source === 'string' && webLink(source);
  if (!url || typeof text !== 'string' || !text.trim() || text.length > 100_000 || typeof title !== 'string') return;
  awaitingCapture = {title: title.trim().slice(0, 300) || new URL(url).hostname, source: url, body: text, shortened: shortened === true};
  showSelectionCapture();
});
// Android: text shared to Plain Notes from another app (for example an AI chat app)
// arrives as share-title, share-text and share-url in the address.
function takeSharedText() {
  const params = new URLSearchParams(location.search);
  const text = (params.get('share-text') || '').trim();
  const sharedUrl = (params.get('share-url') || '').trim() || text.match(/https?:\/\/\S+/)?.[0] || '';
  if (!text && !sharedUrl) return;
  history.replaceState(history.state, '', location.pathname);
  const source = sharedUrl && webLink(sharedUrl) || '';
  const title = (params.get('share-title') || '').trim().slice(0, 300) || (source ? new URL(source).hostname : t('sharedNote'));
  awaitingCapture = {title, source, body: text || sharedUrl, shortened: false};
  showSelectionCapture();
}
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => queueMicrotask(showSelectionCapture));
$('selectionCaptureDialog').addEventListener('close', () => {
  document.dispatchEvent(new Event('plain-notes-capture-accepted'));
});
$('selectionCaptureForm').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    const values = Object.fromEntries(new FormData($('selectionCaptureForm')));
    const note = await api('notes', {method: 'POST', data: values});
    $('selectionCaptureDialog').close();
    view = {kind:'all', value:''};
    $('search').value = '';
    displayCreatedNote(note);
    await refresh();
  });
};
// Save right away when the window is hidden or minimized instead of waiting for the autosave delay.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && dirty && !conflict) void flush();
});
window.addEventListener('beforeunload', event => {
  if (dirty || currentSave || conflict) {
    event.preventDefault();
    event.returnValue = '';
  }
});
// A background sync changed notes: show them.
window.addEventListener('plain-notes-synced', event => {
  const detail = /** @type {CustomEvent} */ (event).detail || {};
  if (detail.downloaded || detail.deletedHere || detail.conflicts) void checkCloudUpdates(true);
  void pollDrive();
});
let focusFollow = 0;
// Changes held back while editing show once the note is saved (a local read, no network).
window.setInterval(() => { if (cloudPending) void checkCloudUpdates(true); }, 5000);
// A dialog closed: show any changes that arrived while it was open.
document.addEventListener('close', event => {
  if (cloudPending && event.target instanceof HTMLDialogElement) window.setTimeout(() => void checkCloudUpdates(true), 0);
}, true);
window.addEventListener('focus', () => {
  if (!locked && !draggedNotes.length) void refresh().catch(failed);
  // Another device may still be sending what was just done there: look once more shortly
  // (one follow-up, however often the window gains focus).
  clearTimeout(focusFollow);
  focusFollow = window.setTimeout(() => {
    if (driveState?.connected && !driveState.syncing && document.hasFocus()) void api('sync/run', {method: 'POST', data: {}}).then(() => pollDrive()).catch(() => null);
  }, 20_000);
  // Coming back to the window: catch up with other devices now rather than at the next minute.
  if (driveState?.connected && !driveState.syncing &&
      (!driveState.lastSync || Date.now() - Date.parse(driveState.lastSync) > 15_000)) {
    void api('sync/run', {method: 'POST', data: {}}).then(() => pollDrive()).catch(() => null);
    window.setTimeout(() => void pollDrive(), 500);
  }
});
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || document.querySelector('dialog[open]')) return;
  if (event.key === 's') { event.preventDefault(); void flush(); }
  if (event.key.toLowerCase() === 'a' && $('list').contains(document.activeElement)) {
    event.preventDefault();
    for (const note of visibleNotes) checkedNotes.add(note.id);
    highlight();
  }
});
// A new version is installed: offer a reload, saving the open note first.
function showUpdate() { $('updateNotice').hidden = false; }
$('updateLater').onclick = () => { $('updateNotice').hidden = true; };
$('updateReload').onclick = async () => {
  $('updateReload').disabled = true;
  if (await flush()) location.reload();
  else $('updateReload').disabled = false;
};
export async function start() {
  await loadLanguage(language);
  // Which version this window runs, at the bottom of Settings (useful after an update).
  try {
    const version = JSON.parse(document.querySelector('meta[name="plain-notes-web"]')?.getAttribute('content') || '{}').version;
    if (version) $('appVersion').textContent = 'Plain Notes ' + version;
  } catch { /* No version in a development build. */ }
  for (const select of languageSelects()) select.replaceChildren(new Option(t('languageSystem'), 'system'), ...languages.map(([value, label]) => {
    const option = new Option(label, value);
    option.lang = value;
    return option;
  }));
  applyPreferences();
  applyPanes();
  /** @type {any} */ (globalThis).__plainNotesStep = 'notes';
  await refresh();
  /** @type {any} */ (globalThis).__plainNotesStep = 'draft';
  // No Plain Notes account: notes live on this device; Google Drive sync is optional.
  const welcomeHint = $('welcomeStorage').querySelector('.hint');
  welcomeHint?.setAttribute('data-text', 'cloudWelcomeWeb');
  if (welcomeHint) welcomeHint.textContent = t('cloudWelcomeWeb');
  await restoreDraft();
  $('startup').hidden = true;
  document.querySelector('.shell').toggleAttribute('hidden', false);
  const scrollObserver = new ResizeObserver(syncWorkspaceScroll);
  for (const id of ['workspace', 'editor', 'empty', 'statusBar']) scrollObserver.observe($(id));
  $('workspace').addEventListener('scroll', syncWorkspaceScroll, {passive: true});
  $('workspaceScroll').addEventListener('input', () => { $('workspace').scrollTop = $('workspaceScroll').valueAsNumber; });
  if (!welcomed) $('welcomeDialog').showModal();
  document.documentElement.dataset.captureReady = 'true';
  takeSharedText();
  window.addEventListener('plain-notes-update', showUpdate);
  // A notes folder chosen earlier may need the person's permission again after the browser restarts.
  window.setTimeout(showFolderNotice, 1500);
  if (/** @type {any} */ (globalThis).__plainNotesUpdateReady) showUpdate();
  // Sync status: follow a running sync closely, otherwise update when a sync starts or ends.
  await pollDrive();
  let polled = Date.now();
  window.addEventListener('plain-notes-sync-start', () => void pollDrive());
  setInterval(() => {
    if (document.hidden || !(driveState?.syncing || Date.now() - polled > 60_000)) return;
    polled = Date.now();
    void pollDrive();
  }, 5000);
}

