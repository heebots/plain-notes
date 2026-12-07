// Test helpers: the on-device vault on an in-memory store, as the app uses on IndexedDB.
import { deviceVault, vaultSyncStore, driveAttachmentFetcher } from '../app/device-backend.mjs';
import { sha256Hex } from '../app/note-format.mjs';
import { driveClient } from '../app/drive-client.mjs';
import { syncOnce } from '../app/sync-core.mjs';

export function memoryStorage() {
  const files = new Map();
  const meta = new Map();
  const sync = new Map();
  const writes = {syncEntries: 0, meta: 0};
  // Which records were read with their bytes, so tests can check nothing extra is read.
  const reads = [];
  const entry = (path, record) => ({hash: record.hash, size: record.bytes?.length || record.size || 0, ...(record.stub ? {stub: true} : {}), ...(record.folder ? {folder: true} : {})});
  return {
    files, meta, reads, sync, writes,
    async syncEntries(prefix = '') { return new Map([...sync].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key, structuredClone(value)])); },
    async syncEntry(key) { return sync.has(key) ? structuredClone(sync.get(key)) : null; },
    async writeSyncEntries(puts, deletes) {
      writes.syncEntries += puts.length + deletes.length;
      for (const [key, value] of puts) sync.set(key, structuredClone(value));
      for (const key of deletes) sync.delete(key);
    },
    async clearSync() { sync.clear(); },
    async entries(prefix) {
      const found = [...files].filter(([path]) => path.startsWith(prefix));
      reads.push(...found.map(([path]) => path));
      return found;
    },
    async index() { return new Map([...files].map(([path, record]) => [path, entry(path, record)])); },
    async info(path) { return files.has(path) ? entry(path, files.get(path)) : null; },
    async get(path) { if (files.has(path)) reads.push(path); return files.get(path) || null; },
    async put(path, bytes) { files.set(path, {bytes, hash: path.startsWith('files/') ? path.slice(6) : sha256Hex(bytes)}); },
    async putStub(path, size, {folder = false} = {}) { files.set(path, {bytes: null, hash: path.slice(6), size, stub: true, ...(folder ? {folder: true} : {})}); },
    async delete(path) { files.delete(path); },
    async meta(key, value) {
      if (value === undefined) return meta.has(key) ? structuredClone(meta.get(key)) : null;
      writes.meta++;
      if (value === null) meta.delete(key); else meta.set(key, structuredClone(value));
      return value;
    },
    async clear() { files.clear(); meta.clear(); sync.clear(); },
  };
}
export async function memoryVault() {
  const storage = memoryStorage();
  return {storage, vault: await deviceVault(storage)};
}
/** One device: its vault and a sync function against the stand-in Drive. */
export async function device(drive, name) {
  const storage = memoryStorage();
  let current = '';
  const client = driveClient({token: async force => (current = force || !current ? drive.issue() : current), base: drive.base});
  const vault = await deviceVault(storage, {fetchMissing: driveAttachmentFetcher(storage, () => client)});
  const store = vaultSyncStore(storage, vault);
  return {storage, vault, store, drive: client, sync: options => syncOnce(store, client, {device: name, ...options}),
    list: () => vault.list(''), trash: () => vault.list('', true)};
}
export const bytes = text => new TextEncoder().encode(text);
export const text = data => new TextDecoder().decode(data);
export async function blobBytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }
