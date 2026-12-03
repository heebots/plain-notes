// The Plain Notes file format, shared by the desktop app (Node), the Android app
// (WebView) and the sync engine. Pure JavaScript: no Node or browser APIs.

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const hashPattern = /^[a-f0-9]{64}$/;
export const problem = (status, message) => Object.assign(new Error(message), {status});
export const header = '<!-- plain-notes ';

const encoder = new TextEncoder();
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
/**
 * SHA-256 as lowercase hex. Synchronous so the same revision logic runs everywhere;
 * the desktop app passes Node's native implementation where speed matters.
 * @param {string | Uint8Array} value
 */
export function sha256Hex(value) {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  const length = data.length;
  const blocks = Math.ceil((length + 9) / 64);
  const padded = new Uint8Array(blocks * 64);
  padded.set(data);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(length / 0x20000000));
  view.setUint32(padded.length - 4, (length * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map(word => word.toString(16).padStart(8, '0')).join('');
}

export const safeName = name => (String(name).replaceAll('\\', '/').split('/').pop() || '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 220) || 'attachment';
const now = () => new Date().toISOString();
const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : now();
const link = value => {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};
export function normalize(input, id) {
  input = input && typeof input === 'object' ? input : {};
  return {
    id,
    title: cleanText(input.title, 300),
    body: typeof input.body === 'string' ? input.body.slice(0, 2_000_000) : '',
    folder: cleanText(input.folder, 240),
    tags: Array.isArray(input.tags) ? [...new Set(input.tags.slice(0, 100).map(tag => cleanText(tag, 80)).filter(Boolean))] : [],
    favorite: input.favorite === true,
    created: date(input.created),
    updated: date(input.updated),
    source: link(input.source),
    deleted: input.deleted === true,
    // A note in Trash always carries the time it was deleted; date() falls back to now.
    deletedAt: input.deleted === true ? date(input.deletedAt) : null,
    ...(typeof input.parentRevision === 'string' && hashPattern.test(input.parentRevision) ? {parentRevision:input.parentRevision} : {}),
    attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 250).filter(file => file && hashPattern.test(file.hash)).map(file => ({hash: file.hash, name: safeName(file.name)})) : [],
  };
}
export function encode(note) {
  const {body, ...metadata} = note;
  return header + JSON.stringify(metadata).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e') + ' -->\n' + body;
}
/** @param {string} raw @param {string} id @param {string} fallback @param {(raw: string) => string} [hash] */
export function decode(raw, id, fallback, hash = sha256Hex) {
  const content = raw.replace(/^﻿/, '');
  if (content.startsWith(header)) {
    const end = / -->\r?\n/.exec(content);
    if (end && end.index < 300_000) {
      const note = normalize({...JSON.parse(content.slice(header.length, end.index)), body: content.slice(end.index + end[0].length)}, id);
      return {...note, revision: hash(raw)};
    }
    throw new Error('Invalid Plain Notes metadata');
  }
  return {...normalize({title: content.match(/^#\s+(.+)$/m)?.[1] || fallback, body: content, created: '1970-01-01', updated: '1970-01-01'}, id), revision: hash(raw)};
}
export function folderName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 240 || /[\x00-\x1f\x7f]/.test(value)) {
    throw problem(400, 'Enter a folder name between 1 and 240 characters');
  }
  return value.trim();
}
