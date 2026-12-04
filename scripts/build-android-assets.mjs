// Copy the web interface into the Android app as its bundled, offline assets.
// Run before building the APK: node scripts/build-android-assets.mjs
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'android', 'app', 'src', 'main', 'assets', 'www');
const exclude = new Set(['pair.html', 'pair.mjs', 'boot.js', 'web-boot.mjs', 'web-tokens.mjs']);
rmSync(target, {recursive: true, force: true});
mkdirSync(target, {recursive: true});
for (const name of readdirSync(join(root, 'app'))) {
  if (exclude.has(name) || name === 'index.html') continue;
  cpSync(join(root, 'app', name), join(target, name), {recursive: true});
}
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self' https://www.googleapis.com; base-uri 'none'; form-action 'none'";
let html = readFileSync(join(root, 'app', 'index.html'), 'utf8')
  .replace('__SESSION_TOKEN__', 'device').replace('__APP_MODE__', 'device').replace('__PREFERENCES__', '{}')
  .replace('<script defer src="./boot.js"></script>', '<script type="module" src="./device-boot.mjs"></script>')
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="' + csp + '">\n  <link rel="icon" href="./icons/icon-192.png">');
if (!html.includes('device-boot.mjs') || !html.includes('Content-Security-Policy')) throw new Error('index.html changed: update scripts/build-android-assets.mjs');
writeFileSync(join(target, 'index.html'), html);
console.log('Android assets written to ' + target);
