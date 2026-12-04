// Entry point of the browser app (the installable web app on the Plain Notes website):
// the same on-device backend as the Android app, with Google sign-in in the browser.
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
    device: 'web',
  });
  document.querySelector('meta[name="plain-notes-preferences"]')?.setAttribute('content', JSON.stringify(backend.preferences));
  document.querySelector('meta[name="plain-notes-mode"]')?.setAttribute('content', 'device');
  document.documentElement.dataset.platform = 'web';
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(location.hostname))) void navigator.serviceWorker.register('./sw.js').catch(() => null);
  const app = await import('./app.mjs');
  await app.start();
} catch (error) {
  if (title) title.textContent = 'Plain Notes could not open its storage';
  const message = document.getElementById('startupMessage');
  if (message) message.textContent = error.message || String(error);
}
