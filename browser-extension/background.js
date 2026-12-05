// Save selected text from any web page (including AI chat pages) to Plain Notes.
// The selection waits in session storage for a few minutes; the Plain Notes app opens
// in a new tab, asks for it through handoff.js, and shows it for review before saving.
// Nothing is sent anywhere else: the note is saved on this device by the app.
const APP = 'https://heebots.github.io/plain-notes/app/';
const lifetime = 10 * 60 * 1000;
const menu = 'plain-notes-selection';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({id: menu, title: 'Save selection to Plain Notes', contexts: ['selection'], documentUrlPatterns: ['https://*/*', 'http://*/*']});
});

async function saveSelection(info, tab) {
  const text = info.selectionText?.trim();
  if (!text || !info.pageUrl) return;
  const source = new URL(info.frameUrl || info.pageUrl);
  if (!['http:', 'https:'].includes(source.protocol) || source.username || source.password) return;
  const storage = chrome.storage.session;
  const previous = await storage.get(null);
  const expired = Object.entries(previous).filter(([, value]) => value.expires < Date.now()).map(([key]) => key);
  if (expired.length) await storage.remove(expired);
  const id = crypto.randomUUID();
  await storage.set({[id]: {text: text.slice(0, 100_000), shortened: text.length > 100_000, title: (tab?.title || source.hostname).slice(0, 300), source: source.href, expires: Date.now() + lifetime}});
  try { await chrome.tabs.create({url: APP + '#plain-notes-capture=' + id}); }
  catch (error) { await storage.remove(id); throw error; }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === menu) void saveSelection(info, tab).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // Only the Plain Notes app's own top-level page may collect a selection.
  if (message?.type !== 'plain-notes-capture' || !/^[a-f0-9-]{36}$/.test(message.id) || sender.frameId !== 0 ||
      !sender.url || ![APP, APP + 'index.html'].includes(sender.url.split('#')[0])) return;
  void (async () => {
    const storage = chrome.storage.session;
    const id = message.id;
    const {[id]: record} = await storage.get(id);
    if (!record || record.expires < Date.now()) { reply(null); return; }
    const {expires, ...capture} = record;
    if (message.consume) await storage.remove(id);
    reply(capture);
  })().catch(() => reply(null));
  return true;
});
