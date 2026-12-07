// Website language: remembers the language a visitor picks, and on a first visit to an English
// page opens the same page in the browser's language when the site has it. Nothing is sent anywhere.
(() => {
  const KEY = 'plain-notes-site-language';
  const SITE = ['ko', 'ja', 'zh-Hans', 'es', 'de'];
  const lang = document.documentElement.lang;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[data-lang]');
    if (link) try { localStorage.setItem(KEY, link.dataset.lang); } catch {}
  });
  if (lang !== 'en' || saved) return;
  const pick = (tag) => {
    const t = tag.toLowerCase();
    if (t === 'zh' || t.startsWith('zh-cn') || t.startsWith('zh-sg') || t.startsWith('zh-hans')) return 'zh-Hans';
    if (t.startsWith('zh')) return null;
    return SITE.find((code) => t.split('-')[0] === code) || null;
  };
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    if (tag.toLowerCase().startsWith('en')) return;
    const code = pick(tag);
    if (code) {
      const page = location.pathname.split('/').pop() || 'index.html';
      location.replace(code + '/' + page + location.search + location.hash);
      return;
    }
  }
})();
