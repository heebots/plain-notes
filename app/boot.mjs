// Entry point of Plain Notes: start the on-device backend (notes in this browser's
// storage, optional Google Drive sync), then the interface on top of it.
import { startDeviceBackend } from './device-backend.mjs';
import { webTokens } from './web-tokens.mjs';

const title = document.getElementById('startupTitle');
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
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname))) void navigator.serviceWorker.register('./sw.js').catch(() => null);
  const app = await import('./app.mjs');
  await app.start();
} catch (error) {
  if (title) title.textContent = 'Plain Notes could not open its storage';
  const message = document.getElementById('startupMessage');
  if (message) message.textContent = error.message || String(error);
}
