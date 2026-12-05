// Build the website with the app and serve it at http://127.0.0.1:<port>/plain-notes/,
// the same path as GitHub Pages. Run: npm start  (PORT=… to choose another port, 0 for any free one)
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = resolve(root, process.argv[2] || '_site');
execFileSync(process.execPath, [join(root, 'scripts', 'build-web-app.mjs'), site], {stdio: 'inherit'});
const types = {'.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml'};
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  if (path === '/') { res.writeHead(302, {Location: '/plain-notes/'}).end(); return; }
  if (!path.startsWith('/plain-notes/')) { res.writeHead(404).end(); return; }
  let file = normalize(join(site, path.slice('/plain-notes/'.length)));
  if (!file.startsWith(site)) { res.writeHead(403).end(); return; }
  if (path.endsWith('/')) file = join(file, 'index.html');
  let content;
  try { content = readFileSync(file); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache'}).end(content);
});
server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () => {
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  console.log('Plain Notes: http://127.0.0.1:' + address.port + '/plain-notes/app/');
});
