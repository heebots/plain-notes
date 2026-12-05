// Renders the app icons from assets/icon.svg (large sizes) and assets/icon-small.svg (fewer,
// bolder shapes for 48 px and below) with the Playwright Chromium the tests use:
//   node scripts/render-icons.mjs
// Shortcut and taskbar icons are the disk on a transparent background. Android's home screen
// (maskable) and iPhone/iPad (apple-touch-icon) get a background, as they crop or fill icons.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL('assets/' + name, root), 'utf8');
const out = name => new URL('app/icons/' + name, root).pathname;
const background = '#f3f7fc';
const jobs = [
  {file: 'icon-512.png', size: 512, svg: read('icon.svg')},
  {file: 'icon-192.png', size: 192, svg: read('icon.svg')},
  {file: 'icon-48.png', size: 48, svg: read('icon-small.svg')},
  {file: 'icon-maskable-512.png', size: 512, svg: read('icon.svg'), share: 0.62, background},
  {file: 'apple-touch-icon.png', size: 180, svg: read('icon.svg'), share: 0.76, background},
];
const browser = await chromium.launch({executablePath: process.env.PLAIN_TEST_CHROME || undefined});
const page = await browser.newPage();
for (const {file, size, svg, share = 1, background: fill} of jobs) {
  await page.setViewportSize({width: size, height: size});
  const inner = Math.round(size * share);
  await page.setContent(`<style>html,body{margin:0;width:${size}px;height:${size}px;background:${fill || 'transparent'};display:grid;place-items:center}svg{display:block;width:${inner}px;height:${inner}px}</style>${svg}`);
  await page.screenshot({path: out(file), omitBackground: !fill});
}
await browser.close();
console.log('Rendered', jobs.map(job => job.file).join(', '));
