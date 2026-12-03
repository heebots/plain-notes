import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
for (const directory of ['src', 'app', 'scripts', 'test', 'e2e', 'site', 'browser-extension']) {
  for (const name of readdirSync(directory)) {
    if (!/\.(mjs|js)$/.test(name)) continue;
    const result = spawnSync(process.execPath, ['--check', join(directory, name)], {stdio: 'inherit'});
    if (result.status !== 0) process.exit(result.status || 1);
  }
}

