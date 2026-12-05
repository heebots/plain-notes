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

/**
 * Read a ZIP's directory, then each file only when asked: from bytes already in memory, or
 * from a File or Blob read piece by piece, so a backup of many gigabytes never has to fit in
 * memory. Classic ZIP and ZIP64 (archives over 4 GB or 65,535 files).
 * @param {Uint8Array | Blob} source
 * @returns {Promise<{name: string, size: number, read: () => Promise<Uint8Array>}[]>}
 */
export async function openZip(source) {
  const size = source instanceof Uint8Array ? source.length : source.size;
  /** @type {(start: number, end: number) => Promise<Uint8Array>} */
  const slice = source instanceof Uint8Array ? async (start, end) => source.subarray(start, end)
    : async (start, end) => new Uint8Array(await source.slice(start, end).arrayBuffer());
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u64 = (dv, at) => { const value = dv.getBigUint64(at, true); if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid(); return Number(value); };
  try {
    // The end record is in the last 64 KiB (plus room for the ZIP64 locator before it).
    const tailStart = Math.max(0, size - 65557 - 20);
    const tail = await slice(tailStart, size);
    const tv = view(tail);
    let end = tail.length - 22;
    for (; end >= 0; end--) if (tv.getUint32(end, true) === 0x06054b50 && end + 22 + tv.getUint16(end + 20, true) === tail.length) break;
    if (end < 0 || tv.getUint16(end + 4, true) || tv.getUint16(end + 6, true)) throw invalid();
    let count = tv.getUint16(end + 10, true), directorySize = tv.getUint32(end + 12, true), start = tv.getUint32(end + 16, true);
    let directoryEnd = tailStart + end;
    if (count === 0xffff || directorySize === 0xffffffff || start === 0xffffffff) {
      if (end < 20 || tv.getUint32(end - 20, true) !== 0x07064b50) throw invalid();
      const recordAt = u64(tv, end - 12);
      const record = await slice(recordAt, recordAt + 56);
      const rv = view(record);
      if (record.length !== 56 || rv.getUint32(0, true) !== 0x06064b50) throw invalid();
      count = u64(rv, 32); directorySize = u64(rv, 40); start = u64(rv, 48);
      directoryEnd = recordAt;
    } else if (count !== tv.getUint16(end + 8, true)) throw invalid();
    if (count > 100_000 || directorySize > 64 * 1024 * 1024 || start + directorySize !== directoryEnd) throw invalid();
    const directory = await slice(start, start + directorySize);
    const dv = view(directory);
    const entries = [], names = new Set();
    let pos = 0;
    for (let index = 0; index < count; index++) {
      if (pos + 46 > directory.length || dv.getUint32(pos, true) !== 0x02014b50) throw invalid();
      const flags = dv.getUint16(pos + 8, true), method = dv.getUint16(pos + 10, true), crc = dv.getUint32(pos + 16, true);
      let compressed = dv.getUint32(pos + 20, true), length = dv.getUint32(pos + 24, true), local = dv.getUint32(pos + 42, true);
      const nameLength = dv.getUint16(pos + 28, true), extraLength = dv.getUint16(pos + 30, true);
      const nameBytes = directory.subarray(pos + 46, pos + 46 + nameLength);
      const name = utf8.decode(nameBytes);
      // ZIP64 extra field: the values that did not fit, in this order.
      for (let at = pos + 46 + nameLength, stop = at + extraLength; at + 4 <= stop;) {
        const id = dv.getUint16(at, true), fieldSize = dv.getUint16(at + 2, true);
        if (id === 1) {
          let field = at + 4;
          if (length === 0xffffffff) { length = u64(dv, field); field += 8; }
          if (compressed === 0xffffffff) { compressed = u64(dv, field); field += 8; }
          if (local === 0xffffffff) local = u64(dv, field);
        }
        at += 4 + fieldSize;
      }
      pos += 46 + nameLength + extraLength + dv.getUint16(pos + 32, true);
      const path = archivePath(name);
      if (pos > directory.length || !path || flags & 1 || ![0, 8].includes(method) || local + 30 > start || names.has(path)) throw invalid();
      names.add(path);
      if (name.endsWith('/')) continue;
      entries.push({name: path, size: length, read: async () => {
        try {
          const header = await slice(local, local + 30);
          const hv = view(header);
          if (hv.getUint32(0, true) !== 0x04034b50 || hv.getUint16(6, true) !== flags || hv.getUint16(8, true) !== method || hv.getUint16(26, true) !== nameLength) throw invalid();
          const offset = local + 30 + nameLength + hv.getUint16(28, true);
          if (utf8.decode(await slice(local + 30, local + 30 + nameLength)) !== name || offset + compressed > start) throw invalid();
          const input = await slice(offset, offset + compressed);
          const data = method === 0 ? input : await inflate(input, length);
          if (data.length !== length || crc32(data) !== crc) throw invalid();
          return data;
        } catch { throw invalid(); }
      }});
    }
    if (pos !== directory.length) throw invalid();
    return entries;
  } catch { throw invalid(); }
}

/** Unpack a whole ZIP that is already in memory (imports up to MAX_ARCHIVE). @param {Uint8Array} bytes @returns {Promise<Map<string, Uint8Array>>} */
export async function unzip(bytes) {
  const entries = await openZip(bytes);
  if (entries.length > 10000 || entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_ARCHIVE) throw invalid();
  const output = new Map();
  for (const entry of entries) output.set(entry.name, await entry.read());
  return output;
}

/**
 * Build a stored (uncompressed) ZIP one file at a time. Each file's bytes are handed to a Blob
 * as soon as it is added, so the browser can keep them out of the page's memory (on disk if
 * needed), and a large export does not need all its attachments in memory at once. Past 4 GB
 * or 65,535 files it writes ZIP64, which current systems open.
 * @param {{zip64?: boolean}} [options] zip64: always write ZIP64 records (for tests)
 */
export function zipBuilder({zip64: forceZip64 = false} = {}) {
  /** @type {BlobPart[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const central = [];
  let offset = 0, count = 0, zip64 = forceZip64;
  return {
    /** @param {string} name @param {Uint8Array} data */
    add(name, data) {
      if (data.length >= 0xffffffff) throw problem(413, 'One file in this export is larger than 4 GB.');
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
      // Where this file starts no longer fits in 32 bits: say so in a ZIP64 extra field.
      const far = forceZip64 || offset >= 0xffffffff;
      const entry = new Uint8Array(46 + (far ? 12 : 0));
      const ev = new DataView(entry.buffer);
      ev.setUint32(0, 0x02014b50, true);
      entry.set(local.subarray(4, 30), 6);
      ev.setUint16(4, far ? 45 : 20, true);
      ev.setUint16(6, far ? 45 : 20, true);
      if (far) {
        zip64 = true;
        ev.setUint16(30, 12, true);
        ev.setUint32(42, 0xffffffff, true);
        ev.setUint16(46, 1, true);
        ev.setUint16(48, 8, true);
        ev.setBigUint64(50, BigInt(offset), true);
      } else ev.setUint32(42, offset, true);
      parts.push(new Blob([local, filename, /** @type {BlobPart} */ (data)]));
      central.push(entry.subarray(0, 46), filename, entry.subarray(46));
      offset += 30 + filename.length + data.length;
      count++;
    },
    finish() {
      const directorySize = central.reduce((sum, part) => sum + part.length, 0);
      const big = zip64 || count >= 0xffff || offset >= 0xffffffff || directorySize >= 0xffffffff;
      const tail = [];
      if (big) {
        const record = new Uint8Array(56 + 20);
        const rv = new DataView(record.buffer);
        rv.setUint32(0, 0x06064b50, true);
        rv.setBigUint64(4, 44n, true);
        rv.setUint16(12, 45, true);
        rv.setUint16(14, 45, true);
        rv.setBigUint64(24, BigInt(count), true);
        rv.setBigUint64(32, BigInt(count), true);
        rv.setBigUint64(40, BigInt(directorySize), true);
        rv.setBigUint64(48, BigInt(offset), true);
        rv.setUint32(56, 0x07064b50, true);
        rv.setBigUint64(64, BigInt(offset + directorySize), true);
        rv.setUint32(72, 1, true);
        tail.push(record);
      }
      const endRecord = new Uint8Array(22);
      const dv = new DataView(endRecord.buffer);
      dv.setUint32(0, 0x06054b50, true);
      dv.setUint16(8, big ? 0xffff : count, true);
      dv.setUint16(10, big ? 0xffff : count, true);
      dv.setUint32(12, big ? 0xffffffff : directorySize, true);
      dv.setUint32(16, big ? 0xffffffff : offset, true);
      tail.push(endRecord);
      return new Blob([...parts, .../** @type {BlobPart[]} */ (central), ...tail], {type: 'application/zip'});
    },
  };
}
/** Stored (uncompressed) ZIP. @param {[string, Uint8Array][]} entries */
export function zip(entries) {
  const builder = zipBuilder();
  for (const [name, data] of entries) builder.add(name, data);
  return builder.finish();
}
