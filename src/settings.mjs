import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { atomicWrite, problem, vaultPaths } from './vault.mjs';

const preferenceRules = {
  language: value => typeof value === 'string' && /^[a-z]{2}(?:-[A-Za-z]{2,4})?$/.test(value),
  theme: value => ['system', 'light', 'dark'].includes(value),
  editorSize: value => ['small', 'medium', 'large'].includes(value),
  displayName: value => typeof value === 'string' && value.length <= 40,
  welcomeCompleted: value => value === '1',
};
export function settings(env = process.env) {
  const data = resolve(env.PLAIN_NOTES_DATA || join(env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'Plain Notes'));
  const config = join(data, 'settings.json');
  const fixed = env.PLAIN_NOTES_VAULT ? resolve(env.PLAIN_NOTES_VAULT) : '';
  const saved = () => existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {};
  const current = () => fixed || saved().vault || join(data, 'vault');
  const provider = () => !fixed && saved().provider === 'google' ? 'google' : '';
  const preferenceFile = join(data, 'preferences.json');
  return {
    data, fixed: Boolean(fixed), current, provider,
    // Interface preferences live beside settings.json, not in browser storage,
    // so they survive a change of local port or browser.
    preferences() {
      try {
        const stored = existsSync(preferenceFile) ? JSON.parse(readFileSync(preferenceFile, 'utf8')) : {};
        return Object.fromEntries(Object.entries(stored).filter(([key, value]) => preferenceRules[key]?.(value)));
      } catch { return {}; }
    },
    /** @param {Record<string, unknown>} changes */
    setPreferences(changes) {
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw problem(400, 'Expected preferences');
      const next = this.preferences();
      for (const [key, value] of Object.entries(changes)) {
        if (!preferenceRules[key]?.(value)) throw problem(400, 'Invalid preference: ' + key);
        next[key] = value;
      }
      mkdirSync(data, {recursive: true});
      atomicWrite(preferenceFile, JSON.stringify(next));
      return next;
    },
    /** @param {string} path @param {(path: string) => void} [prepare] @param {{provider?: string, mode?: string}} [options] */
    set(path, prepare, options = {}) {
      if (fixed) throw problem(409, 'Vault is configured by the launcher');
      if (typeof path !== 'string' || !isAbsolute(path) || /^[\\/]{2}/.test(path) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path))) throw problem(400, 'Enter an absolute local folder path');
      const folder = resolve(path);
      const selectedProvider = options.provider ?? provider();
      if (!['', 'google'].includes(selectedProvider)) throw problem(400, 'Unknown cloud provider');
      if (options.mode && !['open', 'create'].includes(options.mode)) throw problem(400, 'Unknown vault setup action');
      const isVault = vaultPaths.every(name => existsSync(join(folder, name)) && lstatSync(join(folder, name)).isDirectory());
      if (options.mode === 'open' && !isVault) throw problem(400, 'Existing vault not found. Let your cloud client fully download the vault folder first.');
      if (options.mode === 'create' && existsSync(folder)) throw problem(409, 'Choose a new folder name, or open the existing vault.');
      mkdirSync(folder, {recursive: true});
      const target = realpathSync(folder);
      for (const name of vaultPaths) {
        const path = join(target, name);
        if (existsSync(path) && !lstatSync(path).isDirectory()) throw problem(400, 'Invalid vault folder: ' + name);
      }
      prepare?.(target);
      mkdirSync(data, {recursive: true});
      atomicWrite(config, JSON.stringify({vault: target, provider: selectedProvider}));
      return target;
    },
  };
}

