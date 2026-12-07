// Builds the translated website pages (site/<lang>/*.html) from the English pages in site/ and
// the translation tables in site/i18n/<lang>.json. English stays the only source: each table maps
// an English text segment (the inner HTML of a heading, paragraph, list item, link, …) to its
// translation, and the test in test/site-languages.test.mjs fails when an English segment has no
// translation, so editing the English text means updating the tables too.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const SITE_URL = 'https://heebots.github.io/plain-notes/';
export const PAGES = ['index.html', 'install.html', 'privacy.html'];
export const LANGUAGES = [
  {code: 'en', name: 'English'},
  {code: 'ko', name: '한국어'},
  {code: 'ja', name: '日本語'},
  {code: 'zh-Hans', name: '简体中文'},
  {code: 'es', name: 'Español'},
  {code: 'de', name: 'Deutsch'},
];

const BLOCK = '(title|h1|h2|h3|p|figcaption|li|strong|small|button)';
// Whether a segment has Latin letters outside its tags (only words need translating).
const hasWords = (s) => s.split(/<[^>]*>/).some((text) => /[A-Za-z]/.test(text));

/** The English text segments of a page that need a translation. */
export function extractSegments(html) {
  const segments = new Set();
  const add = (s) => { s = s.trim(); if (s && hasWords(s)) segments.add(s); };
  const block = new RegExp(`<${BLOCK}(\\s[^>]*)?>([\\s\\S]*?)</\\1>`, 'y');
  for (const start of html.matchAll(new RegExp(`<${BLOCK}[\\s>]`, 'g'))) {
    block.lastIndex = start.index;
    const m = block.exec(html);
    if (!m) continue;
    const [, tag, , inner] = m;
    if (tag === 'li' && /<(p|ul|ol|li|strong)\b/.test(inner)) {
      // A list item holding a nested list: its text before the list is a segment of its own.
      const lead = inner.split(/<(?:ul|ol)\b/)[0];
      if (!/<(p|li|strong)\b/.test(lead)) add(lead);
      continue;
    }
    if (tag === 'p' && /<(p|ul|ol|li)\b/.test(inner)) continue;
    add(inner);
  }
  for (const nav of html.matchAll(/<nav[^>]*>([\s\S]*?)<\/nav>/g)) {
    for (const a of nav[1].matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)) add(a[1]);
  }
  // Links that stand after a paragraph, such as "How to install →".
  for (const a of html.matchAll(/<\/p>\s*<a [^>]*>([^<]+)<\/a>/g)) add(a[1]);
  for (const attr of html.matchAll(/(?:name="description" content|aria-label)="([^"]*)"/g)) add(attr[1]);
  const footer = html.match(/<footer[^>]*>[\s\S]*?<span>([\s\S]*?)<\/span>/);
  if (footer) add(footer[1]);
  for (const demo of html.matchAll(/<div class="demo-(?:nav|list|note)">([\s\S]*?)<\/div>/g)) {
    for (const t of demo[1].matchAll(/<(?:b|span|strong|small|h2|h3|li)[^>]*>([^<]+)</g)) add(t[1]);
  }
  return [...segments];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function languageMenu(current, page, prefix) {
  const links = LANGUAGES.map(({code, name}) => {
    const href = code === 'en' ? `${prefix}${page}` : `${prefix}${code}/${page}`;
    const here = code === current ? ' aria-current="true"' : '';
    return `<a href="${href}" hreflang="${code}" lang="${code}" data-lang="${code}"${here}>${name}</a>`;
  }).join('');
  const name = LANGUAGES.find((l) => l.code === current).name;
  return `<details class="lang"><summary><span aria-hidden="true">🌐</span> ${name}</summary><div class="lang-menu">${links}</div></details>`;
}

function alternates(page) {
  const url = (code) => SITE_URL + (code === 'en' ? '' : `${code}/`) + (page === 'index.html' ? '' : page);
  return LANGUAGES.map(({code}) => `<link rel="alternate" hreflang="${code}" href="${url(code)}">`).join('\n  ')
    + `\n  <link rel="alternate" hreflang="x-default" href="${url('en')}">`;
}

/** Adds the language menu, hreflang links and language script to a page in language `code`. */
export function decorate(html, code, page) {
  const prefix = code === 'en' ? '' : '../';
  return html
    .replace('</head>', `  ${alternates(page)}\n  <script src="${prefix}lang.js" defer></script>\n</head>`)
    .replace(/(<header class="header wrap">[\s\S]*?<\/nav>)/, `$1${languageMenu(code, page, prefix)}`);
}

/** Translates one English page into the language of `table`. Returns the page and the segments it missed. */
export function translatePage(html, code, page, table) {
  const missing = extractSegments(html).filter((s) => !(s in table));
  let out = html.replace('<html lang="en">', `<html lang="${code}">`);
  const keys = Object.keys(table).filter((k) => !k.startsWith('@')).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const value = table[key];
    out = out
      .replace(new RegExp(`(>\\s*)${escape(key)}(\\s*<)`, 'g'), (_, a, b) => a + value + b)
      .replace(new RegExp(`((?:name="description" content|aria-label)=")${escape(key)}"`, 'g'), (_, a) => `${a}${value.replace(/"/g, '&quot;')}"`);
  }
  out = out
    .replace(/(href|src)="(app\/|style\.css)/g, '$1="../$2');
  if (page === 'privacy.html' && table['@privacyNote']) {
    out = out.replace(/(<h1[^>]*>[\s\S]*?<\/h1>)/, `$1\n    <p class="small translation-note">${table['@privacyNote']}</p>`);
  }
  return {html: decorate(out, code, page), missing};
}

/** Writes the decorated English pages and every translated page into `outDir`. */
export function buildSiteLanguages(siteDir, outDir) {
  const missing = [];
  for (const page of PAGES) {
    const english = readFileSync(join(siteDir, page), 'utf8');
    writeFileSync(join(outDir, page), decorate(english, 'en', page));
    for (const {code} of LANGUAGES.slice(1)) {
      const table = JSON.parse(readFileSync(join(siteDir, 'i18n', `${code}.json`), 'utf8'));
      const result = translatePage(english, code, page, table);
      mkdirSync(join(outDir, code), {recursive: true});
      writeFileSync(join(outDir, code, page), result.html);
      for (const s of result.missing) missing.push(`${code}/${page}: ${s.slice(0, 80)}`);
    }
  }
  return missing;
}

export const translationFiles = (siteDir) => readdirSync(join(siteDir, 'i18n')).filter((f) => f.endsWith('.json'));
