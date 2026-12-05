import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { languages, strings } from '../app/strings.mjs';

// English and Korean are built in; every other language has its full text in app/locales.
test('every interface language translates every text, with the same placeholders', () => {
  const placeholders = value => (String(value).match(/\{\w+\}/g) || []).sort().join();
  for (const [code] of languages) {
    if (code === 'en') continue;
    const pack = code === 'ko' ? strings.ko : {...strings[code], ...JSON.parse(readFileSync(new URL('../app/locales/' + code + '.json', import.meta.url), 'utf8'))};
    for (const [key, value] of Object.entries(strings.en)) {
      assert.ok(typeof pack[key] === 'string' && pack[key].trim(), code + ' is missing ' + key);
      assert.equal(placeholders(pack[key]), placeholders(value), code + ' ' + key);
    }
  }
});
