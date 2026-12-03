import { crc32, inflateRawSync } from 'node:zlib';
import { problem } from './vault.mjs';

export const MAX_ARCHIVE = 160 * 1024 * 1024;
// One import request (a folder of Markdown files and their attachments) may be larger
// than a single ZIP; ENEX files are already sent one per request.
export const MAX_IMPORT = 512 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', {fatal: true});
const invalid = () => problem(400, 'Invalid or unsupported ZIP archive');
export function archivePath(name) {
  const parts = name.replaceAll('\\', '/').split('/');
  if (parts.at(-1) === '') parts.pop();
  if (parts.some(part => !part || part === '..' || part === '.' || /[:\x00-\x1f]/.test(part))) throw invalid();
  return parts.join('/');
}
export function unzip(bytes) {
  try {
    const first = Math.max(0, bytes.length - 65557);
    let end = bytes.length - 22;
    for (; end >= first; end--) {
      if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
    }
    if (end < first || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) throw invalid();
    const count = bytes.readUInt16LE(end + 10);
    const start = bytes.readUInt32LE(end + 16);
    const size = bytes.readUInt32LE(end + 12);
    if (count > 10000 || count !== bytes.readUInt16LE(end + 8) || start + size !== end) throw invalid();
    const output = new Map();
    let pos = start;
    let total = 0;
    for (let index = 0; index < count; index++) {
      if (pos + 46 > end || bytes.readUInt32LE(pos) !== 0x02014b50) throw invalid();
      const flags = bytes.readUInt16LE(pos + 8);
      const method = bytes.readUInt16LE(pos + 10);
      const crc = bytes.readUInt32LE(pos + 16);
      const compressed = bytes.readUInt32LE(pos + 20);
      const length = bytes.readUInt32LE(pos + 24);
      const nameLength = bytes.readUInt16LE(pos + 28);
      const local = bytes.readUInt32LE(pos + 42);
      const name = utf8.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
      pos += 46 + nameLength + bytes.readUInt16LE(pos + 30) + bytes.readUInt16LE(pos + 32);
      const path = archivePath(name);
      if (pos > end || !path || flags & 1 || ![0, 8].includes(method) || local + 30 > start || bytes.readUInt32LE(local) !== 0x04034b50) throw invalid();
      const localNameLength = bytes.readUInt16LE(local + 26);
      const localName = bytes.subarray(local + 30, local + 30 + localNameLength);
      if (localNameLength !== nameLength || utf8.decode(localName) !== name ||
          method !== bytes.readUInt16LE(local + 8) || flags !== bytes.readUInt16LE(local + 6)) throw invalid();
      const offset = local + 30 + localNameLength + bytes.readUInt16LE(local + 28);
      total += length;
      if (total > MAX_ARCHIVE || offset + compressed > start || output.has(path)) throw invalid();
      const input = bytes.subarray(offset, offset + compressed);
      const data = method === 0 ? input : inflateRawSync(input, {maxOutputLength: Math.max(1, length)});
      if (data.length !== length || crc32(data) !== crc) throw invalid();
      if (!name.endsWith('/')) output.set(path, data);
    }
    if (pos !== end) throw invalid();
    return output;
  } catch { throw invalid(); }
}
// Stored (uncompressed) ZIP written entry by entry. Each entry's bytes are loaded
// only when it is reached, so a backup never has to fit in memory at once.
// Classic ZIP offsets are 32-bit; past ~4 GB users should copy the vault folder.
export const MAX_ZIP_BYTES = 0xffffffff - 64 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 65535;
/** @param {Iterable<[string, () => Buffer]>} entries */
export function* zipChunks(entries) {
  const central = [];
  let offset = 0;
  let count = 0;
  for (const [name, load] of entries) {
    if (++count > MAX_ZIP_ENTRIES) throw problem(413, 'Too many files for one ZIP. Copy the vault folder instead.');
    const data = load();
    const filename = Buffer.from(archivePath(name));
    if (offset + 30 + filename.length + data.length > MAX_ZIP_BYTES) throw problem(413, 'Backup exceeds 4 GB. Copy the vault folder instead.');
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    yield Buffer.concat([local, filename]);
    yield data;
    central.push(entry, filename);
    offset += local.length + filename.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  yield directory;
  yield end;
}
/** @param {Map<string, Buffer>} entries */
export function zip(entries) {
  if (entries.size > 10000) throw problem(413, 'Too many files for ZIP');
  return Buffer.concat([...zipChunks([...entries].map(([name, data]) => [name, () => data]))]);
}
