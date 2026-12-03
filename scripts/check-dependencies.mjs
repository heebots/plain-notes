import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
const manifest = read('package.json');
const lock = read('package-lock.json');
const reviewed = new Map([
  ['@types/node', 'MIT'],
  ['fsevents', 'MIT'],
  ['playwright', 'Apache-2.0'],
  ['playwright-core', 'Apache-2.0'],
  ['typescript', 'Apache-2.0'],
  ['undici-types', 'MIT'],
]);
if (Object.keys(manifest.dependencies || {}).length || Object.keys(manifest.optionalDependencies || {}).length) {
  throw new Error('Review new runtime dependencies before packaging.');
}
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue;
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  if (!entry.dev || entry.license !== reviewed.get(name) || !entry.license ||
      !entry.integrity?.startsWith('sha512-') || !entry.resolved?.startsWith('https://registry.npmjs.org/')) {
    throw new Error('Review the dependency before updating the inventory: ' + path);
  }
  console.log(name + '@' + entry.version + ' ' + entry.license + ' (development only)');
}
