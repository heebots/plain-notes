// The desktop launcher uses 43147, or 43148 when another program holds that port.
const origins = ['http://127.0.0.1:43147', 'http://127.0.0.1:43148'];
async function findApp() {
  for (const origin of origins) {
    try {
      const response = await fetch(origin + '/', {cache: 'no-store', signal: AbortSignal.timeout(1500)});
      const running = Boolean(response.headers.get('X-Plain-Notes-Version'));
      await response.body?.cancel().catch(() => {});
      if (running) return origin;
    } catch { /* Not running on this port. */ }
  }
  // Nothing answered: open the default address, which explains how to start the app.
  return origins[0];
}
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
  const origin = await findApp();
  try { await chrome.tabs.create({url: origin + '/#plain-notes-capture=' + id}); }
  catch (error) { await storage.remove(id); throw error; }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === menu) void saveSelection(info, tab).catch(console.error);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'plain-notes-capture' || !/^[a-f0-9-]{36}$/.test(message.id) || sender.frameId !== 0 ||
      !origins.some(origin => [origin + '/', origin + '/#plain-notes-capture=' + message.id].includes(sender.url))) return;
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
