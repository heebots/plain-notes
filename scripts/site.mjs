import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/install.html': ['install.html', 'text/html; charset=utf-8'],
  '/privacy.html': ['privacy.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
createServer((req, res) => {
  const file = Object.hasOwn(files, req.url) ? files[req.url] : null;
  if (!file) { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type': file[1]});
  res.end(readFileSync(new URL('../site/' + file[0], import.meta.url)));
}).listen(Number(process.env.PLAIN_SITE_PORT || 0), '127.0.0.1', function () {
  console.log('http://127.0.0.1:' + this.address().port);
});

