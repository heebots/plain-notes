// Entry point of the Android app: start the on-device backend, then the regular
// Plain Notes interface on top of it.
import { startDeviceBackend } from './device-backend.mjs';

const title = document.getElementById('startupTitle');
try {
  // Tests point the app at a stand-in for Google Drive; the shipped app never sets this.
  const backend = await startDeviceBackend({driveBase: /** @type {any} */ (globalThis).__PLAIN_NOTES_TEST_DRIVE__});
  document.querySelector('meta[name="plain-notes-preferences"]')?.setAttribute('content', JSON.stringify(backend.preferences));
  document.querySelector('meta[name="plain-notes-mode"]')?.setAttribute('content', 'device');
  const app = await import('./app.mjs');
  await app.start();
} catch (error) {
  if (title) title.textContent = 'Plain Notes could not open its storage';
  const message = document.getElementById('startupMessage');
  if (message) message.textContent = error.message || String(error);
}
