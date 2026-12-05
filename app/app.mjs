import { languages, strings } from './strings.mjs';
import { createGridTable, createTodoTable, markdownFromEditor, renderMarkdown, richFragment } from './markdown.mjs';
import { webLink } from './rich-format.mjs';

/**
 * @typedef {{
 * title: HTMLInputElement, folder: HTMLInputElement, search: HTMLInputElement,
 * tagInput: HTMLInputElement, vaultPath: HTMLInputElement,
 * displayName: HTMLInputElement, welcomeName: HTMLInputElement, folderName: HTMLInputElement,
 * importInput: HTMLInputElement, folderInput: HTMLInputElement, attachmentInput: HTMLInputElement, imageInput: HTMLInputElement,
 * workspaceScroll: HTMLInputElement,
 * textColor: HTMLButtonElement, customTextColor: HTMLInputElement, highlightColor: HTMLInputElement,
 * exportFormat: HTMLSelectElement, exportDialog: HTMLDialogElement, exportForm: HTMLFormElement,
 * language: HTMLSelectElement, theme: HTMLSelectElement, editorSize: HTMLSelectElement,
 * attach: HTMLButtonElement, favorite: HTMLButtonElement, trash: HTMLButtonElement, deleteForever: HTMLButtonElement,
 * exportSelected: HTMLButtonElement,
 * recover: HTMLButtonElement, setVault: HTMLButtonElement, source: HTMLAnchorElement,
 * settingsDialog: HTMLDialogElement, cloudDialog: HTMLDialogElement, cloudAccountDialog: HTMLDialogElement, cloudPath: HTMLInputElement, emptyTrash: HTMLButtonElement,
 * selectionCaptureDialog: HTMLDialogElement, selectionCaptureForm: HTMLFormElement,
 * historyDialog: HTMLDialogElement, revisionList: HTMLSelectElement, restoreRevisionCopy: HTMLButtonElement,
 * welcomeDialog: HTMLDialogElement, welcomeStorage: HTMLDialogElement, quitDialog: HTMLDialogElement, folderDialog: HTMLDialogElement,
 * settingsForm: HTMLFormElement, welcomeForm: HTMLFormElement, folderForm: HTMLFormElement,
 * remoteOrigin: HTMLInputElement, remoteEnabled: HTMLInputElement, remotePair: HTMLButtonElement, remoteSave: HTMLButtonElement,
 * driveConnect: HTMLButtonElement, driveSyncNow: HTMLButtonElement, driveDisconnect: HTMLButtonElement, driveDeleteCloud: HTMLInputElement
 * }} Controls
 */
/** @template {string} Id @param {Id} id @returns {Id extends keyof Controls ? Controls[Id] : HTMLElement} */
const $ = id => /** @type {Id extends keyof Controls ? Controls[Id] : HTMLElement} */ (document.getElementById(id));
let token = document.querySelector('meta[name="plain-notes-session"]').getAttribute('content');
let attachmentTarget = null;
let selectedImage = null;
let vaultEpoch = '';
let vaultIdentity = '';
let cloudProvider = '';
let cloudReturn = null;
let checkingCloud = false;
let browserDraft = '';
let connectionNotice = '';
const dark = matchMedia('(prefers-color-scheme: dark)');
// Preferences are stored by the local app (see settings.mjs) and delivered with the page,
// so they survive a different port or browser.
const serverPreferences = (() => {
  try { return JSON.parse(document.querySelector('meta[name="plain-notes-preferences"]')?.getAttribute('content') || '{}') || {}; }
  catch { return {}; }
})();
// local: the computer running Plain Notes. remote: a paired device using that computer.
// device: the Android app, which keeps its own copy and syncs through Google Drive.
const appMode = (mode => ['remote', 'device'].includes(mode) ? mode : 'local')(document.querySelector('meta[name="plain-notes-mode"]')?.getAttribute('content'));
document.documentElement.dataset.appMode = appMode;
function preference(key, value) {
  if (value === undefined) return typeof serverPreferences[key] === 'string' ? serverPreferences[key] : null;
  serverPreferences[key] = value;
  void fetch('/api/preferences', {method: 'POST', headers: {'X-Plain-Notes': token, 'Content-Type': 'application/json'}, body: JSON.stringify({[key]: value})})
    .then(response => response.body?.cancel()).catch(() => {});
}
const savedLanguage = preference('language');
let language = languages.some(([code]) => code === savedLanguage) ? savedLanguage : 'en';
const savedTheme = preference('theme');
let theme = ['system', 'light', 'dark'].includes(savedTheme) ? savedTheme : 'light';
const savedEditorSize = preference('editorSize');
let editorSize = ['small', 'medium', 'large'].includes(savedEditorSize) ? savedEditorSize : 'small';
let displayName = (preference('displayName') || '').trim().slice(0, 40);
let welcomed = preference('welcomeCompleted') === '1';
// Tell the local app this window is open, and that it closed: the app on the computer stops
// on its own a few seconds after its last window closes (a reload keeps it running).
const windowId = crypto.randomUUID();
const heartbeat = () => void fetch('/api/heartbeat', {method: 'POST', headers: {'X-Plain-Notes': token, 'Content-Type': 'application/json'},
  body: JSON.stringify({window: windowId})}).then(response => response.body?.cancel()).catch(() => {});
if (appMode === 'local') {
  heartbeat();
  window.addEventListener('pagehide', () => {
    navigator.sendBeacon('/api/closing', new Blob([JSON.stringify({token, window: windowId})], {type: 'text/plain'}));
  });
  window.addEventListener('pageshow', event => { if (event.persisted) heartbeat(); });
}
setInterval(heartbeat, 30_000);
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
let exportSelection;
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
const t = (key, n) => (strings[language]?.[key] || strings.en[key] || key).replace('{n}', n === undefined ? '' : new Intl.NumberFormat(language).format(n));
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
  document.documentElement.dataset.editorSize = editorSize;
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
  $('editorSize').value = editorSize;
  updateBrand();
  $('body').setAttribute('aria-label', t('bodyHint'));
  $('body').dataset.placeholder = t('bodyHint');
  $('workspaceScroll').setAttribute('aria-label', t('scrollNote'));
  updateCreatedDate();
  updateExportDialog();
  if (connectionNotice) $('connectionMessage').textContent = t(connectionNotice);
  $('language').value = language;
  status(statusKey);
  updateEditorActions();
}
/** @param {string} path @param {{method?: string, data?: unknown, raw?: BodyInit, headers?: Record<string,string>}} [options] */
async function api(path, {method = 'GET', data, raw, headers = {}} = {}) {
  const response = await fetch('/api/' + path, {
    method,
    body: raw ?? (data !== undefined ? JSON.stringify(data) : undefined),
    headers: {'X-Plain-Notes': token, ...(vaultEpoch ? {'X-Plain-Vault': vaultEpoch} : {}), ...(data !== undefined ? {'Content-Type': 'application/json'} : {}), ...headers},
  }).catch(error => {
    showConnectionNotice('connectionLost');
    throw error;
  });
  if (!response.ok) {
    // A removed device lands on the pairing page.
    if (response.status === 401 && appMode === 'remote') location.reload();
    const error = await response.json().catch(() => ({}));
    if (response.status === 403 && error.error === 'Invalid local session') showConnectionNotice('connectionLost');
    throw Object.assign(new Error(error.error || response.statusText), {status: response.status});
  }
  if (!vaultEpoch || (path === 'settings' && method === 'POST')) vaultEpoch = response.headers.get('X-Plain-Vault') || '';
  if (!vaultIdentity || (path === 'settings' && method === 'POST')) vaultIdentity = response.headers.get('X-Plain-Vault-Id') || '';
  if (response.headers.get('Content-Type')?.startsWith('application/json')) return response.json();
  return response.blob();
}
function showConnectionNotice(key) {
  connectionNotice = key;
  $('connectionNotice').hidden = !key;
  $('connectionMessage').textContent = key ? t(key) : '';
}
async function requestNewSessionPage() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch('/', {cache: 'no-store', signal: AbortSignal.timeout(1500)}).catch(() => null);
    if (response?.ok) return response;
    await response?.body?.cancel();
    if (response && response.status !== 503) break;
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 180));
  }
  throw new Error(t('connectionLost'));
}
async function reconnect() {
  await run(async () => {
    const response = await requestNewSessionPage();
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const nextToken = page.querySelector('meta[name="plain-notes-session"]')?.getAttribute('content');
    if (!/^[a-f0-9]{64}$/.test(nextToken)) throw new Error(t('connectionLost'));
    const check = await fetch('/api/notes', {headers: {'X-Plain-Notes': nextToken}, signal: AbortSignal.timeout(5000)});
    const identity = check.headers.get('X-Plain-Vault-Id');
    await check.body?.cancel();
    if (!check.ok || !identity) throw new Error(t('connectionLost'));
    if (identity !== vaultIdentity) {
      if (dirty || conflict) {
        showConnectionNotice('connectionDifferent');
        return;
      }
      display(null);
      checkedNotes.clear();
      selectionAnchor = '';
      view = {kind: 'all', value: ''};
      $('search').value = '';
    }
    token = nextToken;
    vaultIdentity = identity;
    vaultEpoch = check.headers.get('X-Plain-Vault') || '';
    showConnectionNotice('');
    $('message').textContent = '';
    if (dirty && !conflict) await flush();
    await refresh();
  }, false);
}
function makeButton(label, click, className = '') {
  const element = document.createElement('button');
  element.className = className;
  element.textContent = label;
  element.addEventListener('click', click);
  return element;
}
function navigationButton(icon, label, click, className) {
  const button = makeButton(label, click, className);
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
function draftKey() { return 'plain-notes-pending:' + vaultIdentity; }
function storeDraft() {
  if (!active || !vaultIdentity || active.deleted || active.fileConflict) return;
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
  if (!vaultIdentity) return;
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
function mobilePane(pane) {
  /** @type {HTMLElement} */ (document.querySelector('.shell')).dataset.mobilePane = pane;
}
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
  for (const id of /** @type {const} */ (['title', 'folder', 'tagInput'])) $(id).readOnly = !editable;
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
  $('noteHistory').toggleAttribute('disabled', locked || Boolean(active.fileConflict));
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
    releaseEditorImages();
    return;
  }
  $('title').value = note.title;
  $('folder').value = note.folder;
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
  checkedNotes.add(note.id);
  selectionAnchor = note.id;
  display(note);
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
      void refresh().catch(failed);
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
    if (!choices.length) message(target, t(empty));
    else target.replaceChildren(...choices.map(value => {
      const button = navigationButton(kind === 'tag' ? '#' : '›', value, () => void navigate(kind, value), 'facet');
      button.setAttribute('aria-pressed', String(selected(kind, value)));
      dropTarget(button, kind, value);
      return button;
    }));
  }
  $('folderOptions').replaceChildren(...folderNames.map(value => Object.assign(document.createElement('option'), {value})));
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
        selectNote(note.id, event.shiftKey || !checkedNotes.has(note.id), event.shiftKey);
        return;
      }
      if (active?.id === note.id && matchMedia('(max-width: 760px)').matches) {
        mobilePane('editor');
        return;
      }
      void run(async () => {
        display(await api('notes/' + note.id));
        checkedNotes.clear();
        selectNote(note.id, true);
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
    snippet.textContent = note.summary.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .replace(/<\/?(?:u|span)(?: [^>]*)?>/gi, '')
      .replace(/^\s*\|\s*Done\s*\|\s*Task\s*\|\s*Type\s*\|\s*Details\s*\|\s*$/gm, '')
      .replace(/^[ \t]*\|[-:| \t]+\|[ \t]*$/gm, '')
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s*)?/gm, '')
      .replace(/\[[ xX]\]\s*\|/g, '')
      .replace(/\|/g, ' ')
      .replace(/[#*>~]/g, '').replace(/\s+/g, ' ').trim();
    const meta = document.createElement('small');
    meta.textContent = [new Intl.DateTimeFormat(language, {dateStyle: 'medium'}).format(new Date(note.updated)), note.fileConflict ? t('copyOnDisk') : note.folder].filter(Boolean).join(' · ');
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
  $('count').textContent = checkedNotes.size ? t('selectedCount', checkedNotes.size) : t('count', visibleNotes.length);
  $('exportSelected').disabled = !checkedNotes.size;
}
async function refresh() {
  const seq = ++round;
  const query = $('search').value;
  const all = await api('notes');
  const section = query || view.kind === 'trash' ? await api('notes?q=' + encodeURIComponent(query) + '&trash=' + Number(view.kind === 'trash')) : all;
  if (seq !== round || draggedNotes.length) return;
  collection = all.notes;
  $('emptyTrash').hidden = view.kind !== 'trash';
  $('emptyTrash').disabled = !section.trashCount;
  renderList(section.notes, section.conflicts, all.folders || []);
  return all;
}
async function checkCloudUpdates(force = false) {
  if ((!cloudProvider && !force) || checkingCloud || locked || dirty || conflict || currentSave || draggedNotes.length ||
      document.hidden || connectionNotice || document.querySelector('dialog[open]')) return;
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
async function downloadAttachment(file) {
  if (!file) return;
  try { download(await api('files/' + file.hash), file.name); } catch (error) { failed(error); }
}
function download(blob, name) {
  // Inside the Android app a WebView cannot save blob: links; hand the bytes to the app instead.
  const android = /** @type {any} */ (window).PlainNotesAndroid;
  if (android?.saveFile) {
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result).split(',', 2)[1] || '';
      if (!android.saveFile(name, blob.type, data)) explain('failed');
    };
    reader.readAsDataURL(blob);
    return;
  }
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
function renderEditor() {
  releaseEditorImages();
  const seq = editorRender;
  const files = new Map(active.attachments.map(file => [file.hash, file]));
  $('body').replaceChildren(renderMarkdown(draftBody, async (element, hash) => {
    try {
      if (!files.has(hash)) throw new Error();
      const blob = await api('files/' + hash);
      if (!blob.type.startsWith('image/')) throw new Error();
      if (seq !== editorRender) return;
      const url = URL.createObjectURL(blob);
      editorImageUrls.add(url);
      element.src = url;
    } catch { element.alt = t('missingImage'); }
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

function packageFiles(files) {
  const manifest = new TextEncoder().encode(JSON.stringify(files.map(file => ({path: file.webkitRelativePath || file.name, size: file.size}))));
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, manifest.length, true);
  return new Blob([header, manifest, ...files]);
}
async function importSelection(files, isFolder = false) {
  if (!files.length) return;
  await run(async () => {
    explain('importing');
    const notebooks = files.filter(file => /\.enex$/i.test(file.name));
    const remaining = files.filter(file => !/\.enex$/i.test(file.name));
    // Keep companion files together, but send each self-contained ENEX independently.
    const batches = [...notebooks.map(file => [file]), ...(remaining.length ? [remaining] : [])];
    let imported = 0;
    let folders = 0;
    const errors = [];
    for (const batch of batches) {
      try {
        const output = await api(isFolder ? 'import-batch?notebooks=1' : 'import-batch', {method: 'POST', raw: packageFiles(batch)});
        imported += output.imported;
        folders += output.folders || 0;
      } catch (error) {
        errors.push((batch.length === 1 ? batch[0].name : t('otherImportFiles')) + ' — ' + error.message);
        if (error.status === 412 || error.status === 403 || connectionNotice) break;
      }
    }
    view = {kind: 'all', value: ''};
    $('search').value = '';
    await refresh();
    const result = !imported && folders ? t('importedFolders', folders) : t('imported', imported);
    $('message').textContent = [result, ...errors].join(' · ');
  });
}

$('new').onclick = $('emptyNew').onclick = $('mobileNew').onclick = () => void newNote();
$('mobileMenu').onclick = () => { mobilePane('menu'); $('mobileMenuBack').focus(); };
$('mobileMenuBack').onclick = () => { mobilePane('list'); $('mobileMenu').focus(); };
// The Android app's back button: close an open note or the menu before leaving the app.
/** @type {any} */ (window).plainNotesBack = () => {
  const pane = /** @type {HTMLElement} */ (document.querySelector('.shell')).dataset.mobilePane;
  if (document.querySelector('dialog[open]')) {
    /** @type {HTMLDialogElement} */ (document.querySelector('dialog[open]')).close();
    return true;
  }
  if (pane === 'editor') { $('mobileNoteBack').click(); return true; }
  if (pane === 'menu') { $('mobileMenuBack').click(); return true; }
  return false;
};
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
$('addFolder').onclick = () => {
  $('folderForm').reset();
  $('folderDialog').showModal();
  $('folderName').focus();
};
$('folderForm').onsubmit = event => {
  event.preventDefault();
  const name = $('folderName').value.trim();
  if (!name) { $('folderName').focus(); return; }
  void run(async () => {
    const folder = await api('folders', {method: 'POST', data: {name}});
    $('folderDialog').close();
    view = {kind: 'folder', value: folder.name};
    $('search').value = '';
    if (active?.folder !== folder.name) display(null);
    await refresh();
  });
};
for (const id of ['title', 'folder', 'tagInput']) $(id).addEventListener('input', changes);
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
let revisionRequest = 0;
async function previewRevision() {
  const sequence = ++revisionRequest;
  const revision = $('revisionList').value;
  $('restoreRevisionCopy').disabled = true;
  $('revisionPreview').textContent = '';
  if (!revision) return;
  try {
    const preview = await api('notes/' + active.id + '/history/' + revision);
    if (sequence !== revisionRequest || !$('historyDialog').open) return;
    $('revisionPreview').textContent = preview.body;
    $('restoreRevisionCopy').disabled = false;
  } catch (error) {
    if (sequence === revisionRequest) failed(error);
  }
}
$('noteHistory').onclick = () => void run(async () => {
  const {revisions} = await api('notes/' + active.id + '/history');
  const times = new Intl.DateTimeFormat(language, {dateStyle:'medium', timeStyle:'medium'});
  $('revisionList').replaceChildren(...revisions.map(item => new Option(
    times.format(new Date(item.updated)) + ' · ' + item.revision.slice(0, 7) +
      (item.current ? ' · ' + t('currentRevision') : '') + (item.alternate ? ' · ' + t('alternateRevision') : ''), item.revision,
  )));
  if (!revisions.length) $('revisionList').append(new Option(t('noRevisions'), ''));
  const previous = revisions.find(item => item.alternate) || revisions.find(item => !item.current);
  if (previous) $('revisionList').value = previous.revision;
  $('revisionCurrent').textContent = draftBody;
  $('historyDialog').showModal();
  await previewRevision();
});
$('revisionList').onchange = () => void previewRevision();
$('historyDialog').addEventListener('close', () => {
  revisionRequest++;
  $('revisionCurrent').textContent = '';
  $('revisionPreview').textContent = '';
});
$('restoreRevisionCopy').onclick = () => void run(async () => {
  const note = await api('notes/' + active.id + '/history/' + $('revisionList').value, {method:'POST'});
  $('historyDialog').close();
  view = {kind:'all', value:''};
  $('search').value = '';
  displayCreatedNote(note);
  await refresh();
});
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
function updateExportDialog() {
  $('exportHeading').textContent = t(exportSelection ? 'exportSelected' : 'exportAll');
  $('exportHint').textContent = t($('exportFormat').value === 'zip' ? 'exportBackupHelp' : 'exportPortableHelp');
}
function openExport(ids) {
  exportSelection = ids;
  showTransfer(false);
  $('transferToggle').focus();
  $('exportFormat').value = 'zip';
  updateExportDialog();
  $('exportDialog').showModal();
}
$('exportFormat').onchange = updateExportDialog;
$('exportForm').onsubmit = event => {
  event.preventDefault();
  const ids = exportSelection;
  const format = $('exportFormat').value;
  void run(async () => {
    explain('preparingExport');
    if (appMode === 'device') {
      // The browser and Android apps build the export themselves and save it as a file.
      const response = await fetch('/api/export', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids, format})});
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || response.statusText);
      download(await response.blob(), decodeURIComponent(response.headers.get('X-Filename') || 'Plain-Notes.zip'));
      preference('lastBackup', new Date().toISOString());
      $('exportDialog').close();
      explain('downloaded');
      return;
    }
    // A one-time link lets the browser save the export straight to disk, however large.
    const {url} = await api('export-ticket', {method: 'POST', data: {ids, format}});
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = '';
    anchor.click();
    $('exportDialog').close();
    explain('downloaded');
  });
};
$('export').onclick = () => openExport();
$('exportSelected').onclick = () => {
  if (checkedNotes.size) openExport([...checkedNotes]);
};
$('settings').onclick = () => void run(async () => {
  const config = await api('settings');
  $('vaultPath').defaultValue = config.path;
  $('vaultPath').value = config.path;
  $('vaultPath').disabled = config.fixed;
  $('settingsCloud').toggleAttribute('disabled', config.fixed);
  $('settingsLocal').hidden = config.fixed || !config.provider;
  $('settingsLocalHelp').hidden = $('settingsLocal').hidden;
  $('displayName').value = displayName;
  if (appMode !== 'local') $('vaultPath').disabled = true;
  else await showRemote(await api('remote'));
  if (appMode !== 'remote') showDrive(await api('sync'));
  if (appMode === 'device') $('deviceStorageText').textContent = t(document.documentElement.dataset.platform === 'web' ? 'storageBrowser' : 'storagePhone');
  showInstall();
  $('settingsDialog').showModal();
});
// Other devices: remote access through the user's own HTTPS reverse proxy.
function showRemote(state) {
  $('remoteOrigin').value = state.origin || '';
  $('remoteEnabled').checked = state.enabled;
  $('remoteStatus').textContent = state.error || (state.enabled && state.port ? t('remoteListening', state.port).replace(/(\d),(\d)/g, '$1$2') : t('remoteOff'));
  $('remotePair').disabled = !(state.enabled && state.origin);
  const list = $('remoteDevices');
  list.replaceChildren(...state.devices.map(device => {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = device.name + ' · ' + new Intl.DateTimeFormat(language, {dateStyle: 'medium'}).format(new Date(device.lastSeen));
    const remove = makeButton(t('removeDevice'), () => void run(async () => showRemote(await api('remote/devices/' + device.id, {method: 'DELETE'}))));
    remove.type = 'button';
    item.append(label, remove);
    return item;
  }));
  if (!state.devices.length) {
    const empty = document.createElement('li');
    empty.className = 'muted';
    empty.textContent = t('noDevices');
    list.append(empty);
  }
}
$('remoteSave').onclick = () => void run(async () => {
  $('pairingCode').hidden = true;
  showRemote(await api('remote', {method: 'POST', data: {origin: $('remoteOrigin').value.trim(), enabled: $('remoteEnabled').checked}}));
});
$('remotePair').onclick = () => void run(async () => {
  const {code} = await api('remote/pairing', {method: 'POST', data: {}});
  $('pairingCode').textContent = code;
  $('pairingCode').hidden = false;
  explain('pairingCodeHint');
});
if (appMode !== 'local') $('quit').hidden = true;
$('quit').onclick = () => void run(async () => {
  if (!await flush()) return;
  await api('quit', {method: 'POST', data: {}});
  window.close();
  $('quitDialog').showModal();
});
$('quitDialog').addEventListener('cancel', event => event.preventDefault());
$('reconnect').onclick = () => void reconnect();
$('settingsForm').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    const field = $('vaultPath');
    const path = field.value.trim();
    if (field.disabled || path === field.defaultValue) {
      $('settingsDialog').close();
      return;
    }
    const config = await api('settings', {method: 'POST', data: {path, provider: ''}});
    await showSettingsVault(config.provider);
  });
};
$('settingsLocal').onclick = () => void run(async () => {
  const config = await api('settings', {method: 'POST', data: {mode: 'local'}});
  await showSettingsVault(config.provider);
});
async function showSettingsVault(provider) {
  cloudProvider = provider;
  checkedNotes.clear();
  selectionAnchor = '';
  $('settingsDialog').close();
  display(null);
  view = {kind: 'all', value: ''};
  $('search').value = '';
  await refresh();
}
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
$('welcomeForm').onsubmit = event => {
  event.preventDefault();
  $('welcomeDialog').close();
  $('welcomeStorage').showModal();
};
$('skipWelcome').onclick = () => finishWelcome($('welcomeName').value.trim());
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
function driveText(state) {
  if (!state.configured) return t('driveNotConfigured');
  if (!state.connected) return /sign-in expired/i.test(state.lastError || '') ? t('driveExpired') : t('driveNotConnected');
  if (state.syncing) {
    const progress = state.progress && state.progress.total > 20 ? tx('driveProgress', state.progress.done.toLocaleString(language) + ' / ' + state.progress.total.toLocaleString(language)) : '';
    if (!state.lastSync) return t('driveFirstSync') + (progress ? ' ' + progress : '');
    return progress || t('driveSyncing');
  }
  if (state.lastError) return tx('driveProblem', state.lastError.replace(/\.?$/, '.'));
  return state.lastSync ? tx('driveAuto', syncAgo(state.lastSync)) : t('driveNever');
}
function showSyncBadge(state) {
  const badge = $('syncBadge');
  const expired = !state?.connected && /sign-in expired/i.test(state?.lastError || '');
  badge.hidden = !state?.connected && !expired;
  if (badge.hidden) return;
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
  const connected = state.connected;
  const text = driveText(state);
  const problem = (Boolean(state.lastError) && !state.syncing) || !state.configured;
  for (const id of ['driveStatus', 'driveSettingsStatus']) {
    $(id).textContent = text;
    $(id).classList.toggle('attention', problem);
  }
  $('settingsAccountCloud').textContent = t(connected ? 'driveManage' : 'driveConnect');
  $('driveConnect').hidden = connected;
  $('driveConnect').disabled = !state.configured;
  $('driveSyncNow').hidden = !connected;
  $('driveSyncNow').disabled = Boolean(state.syncing);
  $('driveDisconnect').hidden = !connected;
  $('driveDeleteRow').hidden = !connected;
  showSyncBadge(state);
  // While a sync runs and the dialog is open, keep following it until it finishes.
  clearTimeout(driveFollow);
  if (connected && state.syncing && $('cloudAccountDialog').open) {
    driveFollow = window.setTimeout(() => void pollDrive(), 1500);
  }
}
async function pollDrive() {
  if (appMode === 'remote') return null;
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
  if (appMode === 'remote') return;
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
$('driveConnect').onclick = () => void run(async () => {
  const {url} = await api('sync/connect', {method: 'POST', data: {}});
  // On the computer, Google sign-in opens in a browser window; the Android app signs in natively.
  if (url) window.open(url, '_blank', 'noopener');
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
$('driveDisconnect').onclick = () => {
  const deleteCloud = $('driveDeleteCloud').checked;
  if (!window.confirm(t('driveConfirmDisconnect'))) return;
  if (deleteCloud && !window.confirm(t('driveConfirmDelete'))) return;
  void run(async () => {
    showDrive(await api('sync/disconnect', {method: 'POST', data: {deleteCloud}}));
    $('driveDeleteCloud').checked = false;
  });
};
$('cloudAccountDialog').addEventListener('close', () => { clearInterval(driveWatch); clearTimeout(driveFollow); });

// Installing the browser app: Chrome and Edge offer an install prompt; Safari on iPhone and
// iPad installs through Share → Add to Home Screen.
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || /** @type {any} */ (navigator).standalone === true;
function showInstall() {
  if (document.documentElement.dataset.platform !== 'web') return;
  $('installSettings').hidden = false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('installApp').hidden = installed();
  $('installHint').textContent = installed() ? t('installDone') : t('installHelp');
  installHowTo = ios ? t('installHelpIos') : t('installHelpManual');
}
let installHowTo = '';
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; showInstall(); });
window.addEventListener('appinstalled', () => { installPrompt = null; showInstall(); });
$('installApp').onclick = () => void run(async () => {
  // Browsers that do not offer an install prompt get the steps for their menu instead.
  if (!installPrompt) { $('installHint').textContent = installHowTo; return; }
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
function openCloudDialog(parent) {
  void run(async () => {
    const config = await api('settings');
    if (config.fixed) return;
    cloudReturn = parent;
    $('cloudPath').value = config.provider ? config.path : '';
    parent.close();
    $('cloudDialog').showModal();
  });
}
$('settingsCloud').onclick = () => openCloudDialog($('settingsDialog'));
$('cloudDialog').addEventListener('close', () => {
  if (cloudReturn) {
    const dialog = cloudReturn;
    cloudReturn = null;
    dialog.showModal();
  }
});
$('cloudForm').addEventListener('submit', event => {
  event.preventDefault();
  const button = event.submitter;
  void run(async () => {
    const {provider} = await api('settings', {method: 'POST', data: {
      path: $('cloudPath').value.trim(), provider: 'google',
      mode: button instanceof HTMLButtonElement ? button.value : 'open',
    }});
    cloudProvider = provider;
    cloudReturn = null;
    $('cloudDialog').close();
    display(null);
    checkedNotes.clear();
    selectionAnchor = '';
    view = {kind: 'all', value: ''};
    $('search').value = '';
    await refresh();
  });
});
$('language').onchange = () => {
  language = $('language').value;
  preference('language', language);
  applyPreferences();
  if (active) { renderEditor(); updateEditorActions(); }
  // Texts filled in from state follow the new language too.
  if (driveState) showDrive(driveState);
  if (appMode === 'device') $('deviceStorageText').textContent = t(document.documentElement.dataset.platform === 'web' ? 'storageBrowser' : 'storagePhone');
  if (!$('installSettings').hidden) showInstall();
  void refresh().catch(failed);
};
$('theme').onchange = () => {
  theme = $('theme').value;
  preference('theme', theme);
  applyPreferences();
};
$('editorSize').onchange = () => {
  editorSize = $('editorSize').value;
  preference('editorSize', editorSize);
  applyPreferences();
};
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
// The Android app's background sync changed notes: show them.
window.addEventListener('plain-notes-synced', event => {
  const detail = /** @type {CustomEvent} */ (event).detail || {};
  if (detail.downloaded || detail.deletedHere || detail.conflicts) void checkCloudUpdates(true);
  void pollDrive();
});
window.addEventListener('focus', () => {
  if (!locked && !draggedNotes.length && !connectionNotice) void refresh().catch(failed);
  // Coming back to the window: catch up with other devices now rather than at the next minute.
  if (appMode === 'local' && driveState?.connected && !driveState.syncing &&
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
export async function start() {
  $('language').replaceChildren(...languages.map(([value, label]) => {
    const option = new Option(label, value);
    option.lang = value;
    return option;
  }));
  applyPreferences();
  await refresh();
  const config = await api('settings');
  cloudProvider = config.provider;
  // Google Drive sync is offered on every device that keeps its own notes.
  $('welcomeCloud').toggleAttribute('hidden', appMode === 'remote');
  if (appMode === 'device') {
    const welcomeHint = $('welcomeStorage').querySelector('.hint');
    welcomeHint?.setAttribute('data-text', document.documentElement.dataset.platform === 'web' ? 'cloudWelcomeWeb' : 'cloudWelcomePhone');
    if (welcomeHint) welcomeHint.textContent = t(welcomeHint.getAttribute('data-text'));
  }
  $('welcomeStorage').querySelector('.hint')?.toggleAttribute('hidden', appMode === 'remote');
  await restoreDraft();
  $('startup').hidden = true;
  document.querySelector('.shell').toggleAttribute('hidden', false);
  const scrollObserver = new ResizeObserver(syncWorkspaceScroll);
  for (const id of ['workspace', 'editor', 'empty', 'statusBar', 'connectionNotice']) scrollObserver.observe($(id));
  $('workspace').addEventListener('scroll', syncWorkspaceScroll, {passive: true});
  $('workspaceScroll').addEventListener('input', () => { $('workspace').scrollTop = $('workspaceScroll').valueAsNumber; });
  if (!welcomed) $('welcomeDialog').showModal();
  document.documentElement.dataset.captureReady = 'true';
  setInterval(() => void checkCloudUpdates(), 5000);
  if (appMode !== 'remote') {
    await pollDrive();
    setInterval(() => { if (!document.hidden) void pollDrive(); }, 5000);
  }
  // In the browser app, notes without sync live only in this browser: remind about backups.
  const lastBackup = Date.parse(preference('lastBackup') || '') || 0;
  if (document.documentElement.dataset.platform === 'web' && !driveState?.connected && collection.length && Date.now() - lastBackup > 14 * 86_400_000) {
    explain('backupReminder');
  }
}

