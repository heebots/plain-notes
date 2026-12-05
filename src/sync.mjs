import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite, digest, problem } from './vault.mjs';
import { beginAuthorization, refreshAccess, revoke, endpoints } from './google-auth.mjs';
import { driveClient } from '../app/drive-client.mjs';
import { syncOnce, syncable } from '../app/sync-core.mjs';

// Google Drive sync for the desktop app. Every device keeps a full copy of the
// vault; this module keeps this computer's copy and the user's Drive folder equal.

const INTERVAL = 60_000;
const SETTLE = 4_000;

/** OAuth client of the desktop app: environment first, then the file a release build writes. */
export function googleClient(env = process.env) {
  if (env.PLAIN_NOTES_GOOGLE_CLIENT_ID) return {clientId: env.PLAIN_NOTES_GOOGLE_CLIENT_ID, clientSecret: env.PLAIN_NOTES_GOOGLE_CLIENT_SECRET || ''};
  const file = fileURLToPath(new URL('./google-client.json', import.meta.url));
  if (!existsSync(file)) return null;
  try {
    const {clientId, clientSecret} = JSON.parse(readFileSync(file, 'utf8'));
    return typeof clientId === 'string' && clientId ? {clientId, clientSecret: typeof clientSecret === 'string' ? clientSecret : ''} : null;
  } catch { return null; }
}

/**
 * The vault folder as a sync store. Hashes are cached by size and modification time.
 * @param {() => import('./vault.mjs').Vault} getVault
 * @param {string} stateFile
 */
export function vaultStore(getVault, stateFile) {
  /** @type {Map<string, {size: number, mtimeMs: number, hash: string}>} */
  const hashes = new Map();
  const root = () => getVault().root;
  const full = path => {
    if (!syncable(path)) throw new Error('Unsupported sync path');
    return join(root(), ...path.split('/'));
  };
  return {
    async list() {
      const result = new Map();
      for (const folder of ['notes', 'folders', 'files']) {
        const directory = join(root(), folder);
        if (!existsSync(directory)) continue;
        for (const item of readdirSync(directory, {withFileTypes: true})) {
          if (!item.isFile() || item.name.endsWith('.tmp')) continue;
          const path = folder + '/' + item.name;
          if (!syncable(path)) continue;
          if (folder === 'files') { result.set(path, item.name); continue; }
          const file = join(directory, item.name);
          const stat = lstatSync(file, {throwIfNoEntry: false});
          if (!stat || stat.size > 6_500_000) continue;
          const key = file;
          const cached = hashes.get(key);
          if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) { result.set(path, cached.hash); continue; }
          const hash = digest(readFileSync(file));
          hashes.set(key, {size: stat.size, mtimeMs: stat.mtimeMs, hash});
          result.set(path, hash);
        }
      }
      return result;
    },
    async read(path) {
      try { return new Uint8Array(readFileSync(full(path))); } catch { return null; }
    },
    async write(path, bytes) {
      const file = full(path);
      mkdirSync(join(file, '..'), {recursive: true});
      atomicWrite(file, bytes);
    },
    async remove(path) {
      try { unlinkSync(full(path)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      // A note deleted on another device is deleted completely here too, history included.
      const id = path.match(/^notes\/([0-9a-f-]{36})\.md$/)?.[1];
      if (id) {
        const history = join(root(), 'history');
        for (const item of existsSync(history) ? readdirSync(history) : []) {
          if (item.startsWith(id + '.')) try { unlinkSync(join(history, item)); } catch { /* Locked; removed at next cleanup. */ }
        }
        getVault().history?.delete(id);
      }
    },
    async loadState() {
      try {
        const all = JSON.parse(readFileSync(stateFile, 'utf8'));
        return all[digest(root())] || null;
      } catch { return null; }
    },
    async saveState(state) {
      let all = {};
      try { all = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { /* First sync. */ }
      all[digest(root())] = state;
      atomicWrite(stateFile, JSON.stringify(all));
    },
  };
}

/**
 * @param {{data: string}} config
 * @param {() => import('./vault.mjs').Vault} getVault
 * @param {{client?: {clientId: string, clientSecret?: string} | null, urls?: typeof endpoints, driveBase?: string, request?: typeof fetch, interval?: number}} [options]
 */
export function syncService(config, getVault, {client = googleClient(), urls = endpoints, driveBase, request = fetch, interval = INTERVAL} = {}) {
  const accountFile = join(config.data, 'google-account.json');
  const stateFile = join(config.data, 'sync-state.json');
  const store = vaultStore(getVault, stateFile);
  let account = readAccount();
  /** @type {ReturnType<typeof beginAuthorization> | null} */
  let pending = null;
  let access = {accessToken: '', expires: 0};
  let running = null;
  let again = false;
  let settleTimer = null;
  let status = {lastSync: '', lastError: '', summary: null};
  let progress = null;
  const timer = setInterval(() => void run(), interval);
  timer.unref();

  function readAccount() {
    try {
      const value = JSON.parse(readFileSync(accountFile, 'utf8'));
      return typeof value.refreshToken === 'string' ? value : null;
    } catch { return null; }
  }
  async function token(force) {
    if (!account || !client) throw Object.assign(new Error('Google Drive is not connected'), {status: 409});
    if (force || !access.accessToken || Date.now() >= access.expires) {
      access = await refreshAccess({...client, refreshToken: account.refreshToken}, {request, urls});
    }
    return access.accessToken;
  }
  const drive = () => driveClient({token, fetch: request, ...(driveBase ? {base: driveBase} : {})});
  async function run() {
    if (!account || !client) return status;
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        const summary = await syncOnce(store, drive(), {device: 'desktop', log: message => console.warn(message), progress: (done, total) => { progress = {done, total}; }});
        status = {lastSync: new Date().toISOString(), lastError: '', summary};
        // A sync that changed files on disk is followed by another pass, so edits made
        // during it are picked up promptly.
        if (summary.downloaded || summary.deletedHere || summary.conflicts) getVault().refresh?.();
      } catch (error) {
        status = {...status, lastError: error.message};
        if (error.signedOut) { account = null; try { unlinkSync(accountFile); } catch { /* Already gone. */ } }
      } finally {
        running = null;
        if (again) { again = false; void run(); }
      }
      return status;
    })();
    return running;
  }
  return {
    status() {
      return {configured: Boolean(client), connected: Boolean(account), connectedAt: account?.connectedAt || '', syncing: Boolean(running), ...status, progress: running ? progress : null};
    },
    /** @param {string} redirectUri */
    begin(redirectUri) {
      if (!client) throw problem(409, 'This build of Plain Notes has no Google client configured. See docs/GOOGLE-DRIVE-SETUP.md.');
      pending = beginAuthorization({...client, redirectUri}, {request, urls});
      return pending.url;
    },
    /** @param {URL} callback */
    async complete(callback) {
      if (!pending) throw problem(400, 'No Google sign-in is in progress. Start again from Settings.');
      const authorization = pending;
      pending = null;
      const tokens = await authorization.complete(callback);
      account = {refreshToken: tokens.refresh_token, connectedAt: new Date().toISOString()};
      access = {accessToken: tokens.access_token, expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 60_000};
      mkdirSync(config.data, {recursive: true});
      atomicWrite(accountFile, JSON.stringify(account));
      void run();
    },
    /** Disconnect this computer; optionally delete the vault copy in Google Drive for every device. */
    async disconnect({deleteCloud = false} = {}) {
      if (!account) return;
      let removed = 0;
      if (deleteCloud) removed = await drive().removeVault();
      await revoke(account.refreshToken, {request, urls});
      account = null;
      access = {accessToken: '', expires: 0};
      for (const file of [accountFile, stateFile]) try { unlinkSync(file); } catch { /* Not present. */ }
      status = {lastSync: '', lastError: '', summary: null};
      return {removed};
    },
    /** Called after the app writes to the vault: sync shortly after edits settle. */
    touch() {
      if (!account) return;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void run(), SETTLE);
      settleTimer.unref?.();
    },
    run,
    stop() { clearInterval(timer); clearTimeout(settleTimer); },
  };
}
