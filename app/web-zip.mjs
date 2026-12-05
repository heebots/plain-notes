// ZIP reading and writing in the browser, with strict checks and size limits
// (DecompressionStream for deflate).
import { problem } from './note-format.mjs';

export const MAX_ARCHIVE = 160 * 1024 * 1024;
export const MAX_IMPORT = 512 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', {fatal: true});
const encoder = new TextEncoder();
const invalid = () => problem(400, 'Invalid or unsupported ZIP archive');

const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) crc = table[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function archivePath(name) {
  const parts = name.replaceAll('\\', '/').split('/');
  if (parts.at(-1) === '') parts.pop();
  if (parts.some(part => !part || part === '..' || part === '.' || /[:\x00-\x1f]/.test(part))) throw invalid();
  return parts.join('/');
}
async function inflate(input, length) {
  const stream = new Blob([/** @type {BlobPart} */ (input)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const output = new Uint8Array(length);
  let offset = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    if (offset + value.length > length) { await reader.cancel(); throw invalid(); }
    output.set(value, offset);
    offset += value.length;
  }
  if (offset !== length) throw invalid();
  return output;
}

/** @param {Uint8Array} bytes @returns {Promise<Map<string, Uint8Array>>} */
export async function unzip(bytes) {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u32 = at => view.getUint32(at, true);
    const u16 = at => view.getUint16(at, true);
    const first = Math.max(0, bytes.length - 65557);
    let end = bytes.length - 22;
    for (; end >= first; end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    if (end < first || u16(end + 4) || u16(end + 6)) throw invalid();
    const count = u16(end + 10);
    const start = u32(end + 16);
    const size = u32(end + 12);
    if (count > 10000 || count !== u16(end + 8) || start + size !== end) throw invalid();
    const output = new Map();
    let pos = start;
    let total = 0;
    for (let index = 0; index < count; index++) {
      if (pos + 46 > end || u32(pos) !== 0x02014b50) throw invalid();
      const flags = u16(pos + 8);
      const method = u16(pos + 10);
      const crc = u32(pos + 16);
      const compressed = u32(pos + 20);
      const length = u32(pos + 24);
      const nameLength = u16(pos + 28);
      const local = u32(pos + 42);
      const name = utf8.decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
      pos += 46 + nameLength + u16(pos + 30) + u16(pos + 32);
      const path = archivePath(name);
      if (pos > end || !path || flags & 1 || ![0, 8].includes(method) || local + 30 > start || u32(local) !== 0x04034b50) throw invalid();
      const localNameLength = u16(local + 26);
      if (localNameLength !== nameLength || utf8.decode(bytes.subarray(local + 30, local + 30 + localNameLength)) !== name ||
          method !== u16(local + 8) || flags !== u16(local + 6)) throw invalid();
      const offset = local + 30 + localNameLength + u16(local + 28);
      total += length;
      if (total > MAX_ARCHIVE || offset + compressed > start || output.has(path)) throw invalid();
      const input = bytes.subarray(offset, offset + compressed);
      const data = method === 0 ? input : await inflate(input, length);
      if (data.length !== length || crc32(data) !== crc) throw invalid();
      if (!name.endsWith('/')) output.set(path, data);
    }
    if (pos !== end) throw invalid();
    return output;
  } catch { throw invalid(); }
}

/**
 * Build a stored (uncompressed) ZIP one file at a time. Each file's bytes are handed to a Blob
 * as soon as it is added, so the browser can keep them out of the page's memory, and a large
 * export does not need all its attachments in memory at once.
 */
export function zipBuilder() {
  /** @type {BlobPart[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const central = [];
  let offset = 0, count = 0;
  return {
    /** @param {string} name @param {Uint8Array} data */
    add(name, data) {
      if (count >= 65535) throw problem(413, 'Too many files for one ZIP. Export one folder at a time.');
      // Classic ZIP stops at 4 GB.
      if (offset + data.length + 1024 > 0xffffffff) throw problem(413, 'This export is larger than 4 GB. Export one folder at a time.');
      const filename = encoder.encode(archivePath(name));
      const local = new Uint8Array(30);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x800, true);
      lv.setUint16(12, 33, true);
      lv.setUint32(14, crc32(data), true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, filename.length, true);
      const entry = new Uint8Array(46);
      const ev = new DataView(entry.buffer);
      ev.setUint32(0, 0x02014b50, true);
      ev.setUint16(4, 20, true);
      entry.set(local.subarray(4, 30), 6);
      ev.setUint32(42, offset, true);
      parts.push(new Blob([local, filename, /** @type {BlobPart} */ (data)]));
      central.push(entry, filename);
      offset += 30 + filename.length + data.length;
      count++;
    },
    finish() {
      const directorySize = central.reduce((sum, part) => sum + part.length, 0);
      const endRecord = new Uint8Array(22);
      const dv = new DataView(endRecord.buffer);
      dv.setUint32(0, 0x06054b50, true);
      dv.setUint16(8, count, true);
      dv.setUint16(10, count, true);
      dv.setUint32(12, directorySize, true);
      dv.setUint32(16, offset, true);
      return new Blob([...parts, .../** @type {BlobPart[]} */ (central), endRecord], {type: 'application/zip'});
    },
  };
}
/** Stored (uncompressed) ZIP. @param {[string, Uint8Array][]} entries */
export function zip(entries) {
  const builder = zipBuilder();
  for (const [name, data] of entries) builder.add(name, data);
  return builder.finish();
}
