// Test helpers: the on-device vault on an in-memory store, as the app uses on IndexedDB.
import { deviceVault, vaultSyncStore } from '../app/device-backend.mjs';
import { sha256Hex } from '../app/note-format.mjs';
import { driveClient } from '../app/drive-client.mjs';
import { syncOnce } from '../app/sync-core.mjs';

export function memoryStorage() {
  const files = new Map();
  const meta = new Map();
  return {
    files, meta,
    async all() { return [...files]; },
    async get(path) { return files.get(path) || null; },
    async put(path, bytes) { files.set(path, {bytes, hash: path.startsWith('files/') ? path.slice(6) : sha256Hex(bytes)}); },
    async delete(path) { files.delete(path); },
    async meta(key, value) {
      if (value === undefined) return meta.has(key) ? structuredClone(meta.get(key)) : null;
      if (value === null) meta.delete(key); else meta.set(key, structuredClone(value));
      return value;
    },
    async clear() { files.clear(); meta.clear(); },
  };
}
export async function memoryVault() {
  const storage = memoryStorage();
  return {storage, vault: await deviceVault(storage)};
}
/** One device: its vault and a sync function against the stand-in Drive. */
export async function device(drive, name) {
  const {storage, vault} = await memoryVault();
  const store = vaultSyncStore(storage, vault);
  let current = '';
  const client = driveClient({token: async force => (current = force || !current ? drive.issue() : current), base: drive.base});
  return {storage, vault, store, drive: client, sync: options => syncOnce(store, client, {device: name, ...options}),
    list: () => vault.list(''), trash: () => vault.list('', true)};
}
export const bytes = text => new TextEncoder().encode(text);
export const text = data => new TextDecoder().decode(data);
export async function blobBytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }
