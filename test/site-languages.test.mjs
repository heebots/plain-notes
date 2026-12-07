import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUAGES, PAGES, extractSegments, translatePage } from '../scripts/site-languages.mjs';

const page = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), 'utf8');
const table = (code) => JSON.parse(readFileSync(new URL(`../site/i18n/${code}.json`, import.meta.url), 'utf8'));
const tags = (html) => (html.match(/<\/?[a-z]+/g) || []).sort().join(' ');

test('every English website text has a translation in every website language', () => {
  for (const {code} of LANGUAGES.slice(1)) {
    const t = table(code);
    for (const name of PAGES) {
      const missing = extractSegments(page(name)).filter((s) => !(s in t));
      assert.deepEqual(missing, [], `${code}/${name} needs translations in site/i18n/${code}.json`);
    }
  }
});

test('translations keep the markup of the English text and drop stale entries', () => {
  const used = new Set(PAGES.flatMap((name) => extractSegments(page(name))));
  for (const {code} of LANGUAGES.slice(1)) {
    for (const [english, translated] of Object.entries(table(code))) {
      if (english.startsWith('@')) continue;
      assert.ok(used.has(english), `${code}: "${english.slice(0, 60)}" is no longer on the website; remove it`);
      assert.equal(tags(translated), tags(english), `${code}: markup differs for "${english.slice(0, 60)}"`);
      for (const href of english.match(/href="[^"]*"/g) || []) assert.ok(translated.includes(href), `${code}: link ${href} missing`);
    }
  }
});

test('translated pages point back to shared files and offer every language', () => {
  const {html} = translatePage(page('privacy.html'), 'ko', 'privacy.html', table('ko'));
  assert.match(html, /<html lang="ko">/);
  assert.match(html, /href="\.\.\/style\.css"/);
  assert.doesNotMatch(html, /(href|src)="app\//);
  assert.match(html, /translation-note/);
  for (const {code} of LANGUAGES) assert.match(html, new RegExp(`hreflang="${code}"`));
  assert.match(html, /hreflang="x-default"/);
});
