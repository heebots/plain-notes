// Entry point of Plain Notes: start the on-device backend (notes in this browser's
// storage, optional Google Drive sync), then the interface on top of it.
import { startDeviceBackend } from './device-backend.mjs';
import { webTokens } from './web-tokens.mjs';

const title = document.getElementById('startupTitle');
// Which step opening is at. If the window is still opening after 20 seconds, it says where it
// stopped and offers to try again, instead of showing "Opening your notes…" forever.
const step = name => { /** @type {any} */ (globalThis).__plainNotesStep = name; };
step('storage');
setTimeout(() => {
  const startup = document.getElementById('startup');
  const message = document.getElementById('startupMessage');
  if (!startup || startup.hidden || !message || title?.textContent === 'Plain Notes could not open its storage') return;
  const korean = /^ko\b/i.test(navigator.language || '');
  const at = /** @type {any} */ (globalThis).__plainNotesStep || 'storage';
  message.textContent = korean
    ? '여는 데 평소보다 오래 걸리고 있습니다 (단계: ' + at + '). 다른 창이나 탭에 열려 있는 Plain Notes를 닫은 뒤 다시 시도하세요. 노트는 이 기기에 그대로 있습니다.'
    : 'Opening is taking longer than usual (step: ' + at + '). Close Plain Notes in any other window or tab, then try again. Your notes are still on this device.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'primary';
  retry.textContent = korean ? '다시 시도' : 'Try again';
  retry.addEventListener('click', () => location.reload());
  message.after(retry);
}, 20_000);

// A new version installs in the background. This page keeps running the version it
// loaded, so tell the app to offer a reload. Updates are checked hourly and on return.
function watchForUpdates() {
  const sw = navigator.serviceWorker;
  const hadVersion = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => {
    if (!hadVersion) return; // The first install, not an update.
    const test = /** @type {any} */ (globalThis);
    test.__plainNotesUpdateReady = true;
    window.dispatchEvent(new Event('plain-notes-update'));
  });
  void sw.register('./sw.js').then(registration => {
    // Look for a new version hourly and on every return to the app (at most once a minute):
    // iPhone and iPad keep Home Screen apps running in the background for days, so a return
    // is often the only moment to notice an update. The check fetches only the small sw.js.
    let checked = Date.now();
    const check = () => { checked = Date.now(); void registration.update().catch(() => null); };
    setInterval(check, 60 * 60 * 1000);
    const onReturn = () => { if (!document.hidden && Date.now() - checked > 60_000) check(); };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('focus', onReturn);
  }).catch(() => null);
}
try {
  const config = JSON.parse(document.querySelector('meta[name="plain-notes-web"]')?.getAttribute('content') || '{}');
  // Ask the browser to keep this site's storage instead of clearing it under pressure.
  void navigator.storage?.persist?.().catch(() => false);
  const test = /** @type {any} */ (globalThis);
  const backend = await startDeviceBackend({
    driveBase: test.__PLAIN_NOTES_TEST_DRIVE__,
    tokens: test.__PLAIN_NOTES_TEST_TOKENS__ || (config.googleClientId ? webTokens(config.googleClientId) : null),
    device: 'browser',
  });
  document.querySelector('meta[name="plain-notes-preferences"]')?.setAttribute('content', JSON.stringify(backend.preferences));
  // The notes folder needs the page itself (a folder handle cannot travel through /api).
  test.plainNotesFolder = backend.folder;
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname))) watchForUpdates();
  step('app');
  const app = await import('./app.mjs');
  step('interface');
  await app.start();
} catch (error) {
  if (title) title.textContent = 'Plain Notes could not open its storage';
  const message = document.getElementById('startupMessage');
  if (message) message.textContent = error.message || String(error);
}
