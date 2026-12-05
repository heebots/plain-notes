// Entry point of Plain Notes: start the on-device backend (notes in this browser's
// storage, optional Google Drive sync), then the interface on top of it.
import { startDeviceBackend } from './device-backend.mjs';
import { webTokens } from './web-tokens.mjs';

const title = document.getElementById('startupTitle');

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
    // Look for a new version hourly, and on return to the app at most every 15 minutes.
    let checked = Date.now();
    const check = () => { checked = Date.now(); void registration.update().catch(() => null); };
    setInterval(check, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checked > 15 * 60_000) check(); });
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
  const app = await import('./app.mjs');
  await app.start();
} catch (error) {
  if (title) title.textContent = 'Plain Notes could not open its storage';
  const message = document.getElementById('startupMessage');
  if (message) message.textContent = error.message || String(error);
}
