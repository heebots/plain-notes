import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWrite, problem } from './vault.mjs';

// Remote access lets the user's other devices (a phone app, another computer) use
// this computer's vault. The app never listens on the network itself: a reverse
// proxy the user controls (Tailscale Serve, Caddy, Cloudflare Tunnel) terminates
// HTTPS and forwards to a separate loopback port on which every request must
// carry a paired device cookie.

export const REMOTE_PORT_OFFSET = 2;
export const deviceCookie = 'plain_notes_device';
const pairingLifetime = 10 * 60 * 1000;
const pairingAttempts = 5;
const deviceLimit = 50;
// No 0/O, 1/I/L: codes are typed by hand on a phone.
const codeAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const forwardingHeaders = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip',
  'cf-connecting-ip', 'true-client-ip', 'tailscale-user-login', 'tailscale-user-name'];

/** True when a reverse proxy added its own headers to the request. */
export const isForwarded = req => forwardingHeaders.some(name => req.headers[name] !== undefined);
const hash = value => createHash('sha256').update(value).digest();
const cleanName = value => typeof value === 'string' && value.trim() ? value.trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 60) : 'Device';

/** Validate the public HTTPS address of the reverse proxy. */
export function remoteOrigin(value) {
  let url;
  try { url = new URL(String(value)); } catch { throw problem(400, 'Enter the full https:// address of your reverse proxy'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw problem(400, 'Use an https:// address without a path, for example https://my-pc.tailnet.ts.net');
  }
  return url.origin;
}

function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

/** @param {string} dataDirectory */
export function remoteAccess(dataDirectory) {
  const file = join(dataDirectory, 'remote.json');
  let state = load();
  /** @type {{code: string, expires: number, failures: number} | null} */
  let pairing = null;
  let lastSave = 0;

  function load() {
    const empty = {enabled: false, origin: '', secret: randomBytes(32).toString('hex'), devices: []};
    if (!existsSync(file)) return empty;
    try {
      const stored = JSON.parse(readFileSync(file, 'utf8'));
      return {
        enabled: stored.enabled === true,
        origin: typeof stored.origin === 'string' ? stored.origin : '',
        secret: /^[a-f0-9]{64}$/.test(stored.secret) ? stored.secret : empty.secret,
        devices: Array.isArray(stored.devices) ? stored.devices.filter(device => device && typeof device.id === 'string' &&
          /^[a-f0-9]{64}$/.test(device.hash)).slice(0, deviceLimit) : [],
      };
    } catch { return empty; }
  }
  function save() {
    mkdirSync(dataDirectory, {recursive: true});
    atomicWrite(file, JSON.stringify(state));
    lastSave = Date.now();
  }
  const publicDevice = ({id, name, created, lastSeen}) => ({id, name, created, lastSeen});

  return {
    get enabled() { return state.enabled && Boolean(state.origin); },
    get origin() { return state.origin; },
    summary() {
      return {enabled: state.enabled, origin: state.origin, devices: state.devices.map(publicDevice),
        pairing: pairing && pairing.expires > Date.now() ? {expires: new Date(pairing.expires).toISOString()} : null};
    },
    /** @param {{enabled?: unknown, origin?: unknown}} input */
    configure(input) {
      if (!input || typeof input !== 'object') throw problem(400, 'Expected remote access settings');
      const origin = input.origin === undefined ? state.origin : input.origin === '' ? '' : remoteOrigin(input.origin);
      const enabled = input.enabled === undefined ? state.enabled : input.enabled === true;
      if (enabled && !origin) throw problem(400, 'Enter the https:// address of your reverse proxy first');
      if (origin !== state.origin) pairing = null;
      state = {...state, enabled, origin};
      if (!enabled) pairing = null;
      save();
      return this.summary();
    },
    createPairingCode() {
      if (!this.enabled) throw problem(409, 'Turn on access from other devices first');
      if (state.devices.length >= deviceLimit) throw problem(409, 'Remove a device before pairing another');
      let code = '';
      for (let index = 0; index < 8; index++) code += codeAlphabet[randomInt(codeAlphabet.length)];
      pairing = {code, expires: Date.now() + pairingLifetime, failures: 0};
      return {code: code.slice(0, 4) + '-' + code.slice(4), expires: new Date(pairing.expires).toISOString()};
    },
    /** Exchange a pairing code for a device credential. Returns the cookie value. */
    pair(code, name) {
      if (!this.enabled || !pairing || pairing.expires <= Date.now()) {
        pairing = null;
        throw problem(410, 'No pairing code is active. Create a new code on the computer running Plain Notes.');
      }
      const entered = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!timingSafeEqual(hash(entered), hash(pairing.code))) {
        if (++pairing.failures >= pairingAttempts) pairing = null;
        throw problem(401, 'That code is not correct. After five wrong attempts, create a new code.');
      }
      pairing = null;
      const secret = randomBytes(32).toString('base64url');
      const now = new Date().toISOString();
      const device = {id: randomUUID(), name: cleanName(name), hash: hash(secret).toString('hex'), created: now, lastSeen: now};
      state = {...state, devices: [...state.devices, device]};
      save();
      return {device: publicDevice(device), cookie: device.id + '.' + secret};
    },
    /** @param {import('node:http').IncomingMessage} req */
    authenticate(req) {
      const value = readCookie(req.headers.cookie, deviceCookie);
      const [id, secret] = value.split('.');
      if (!id || !secret || secret.length > 100) return null;
      const device = state.devices.find(item => item.id === id);
      if (!device || !timingSafeEqual(hash(secret), Buffer.from(device.hash, 'hex'))) return null;
      // Record activity at most every ten minutes to avoid a write per request.
      if (Date.now() - lastSave > 10 * 60 * 1000) {
        device.lastSeen = new Date().toISOString();
        try { save(); } catch { /* Activity time is informational. */ }
      }
      return device;
    },
    /** The per-device value the app page sends back in its API header. */
    sessionToken(device) {
      return createHmac('sha256', state.secret).update('session:' + device.id).digest('hex');
    },
    revoke(id) {
      const before = state.devices.length;
      state = {...state, devices: state.devices.filter(device => device.id !== id)};
      if (state.devices.length === before) throw problem(404, 'Device not found');
      save();
      return this.summary();
    },
    cookieHeader(value, maxAge = 400 * 24 * 60 * 60) {
      return deviceCookie + '=' + value + '; Path=/; Max-Age=' + maxAge + '; HttpOnly; Secure; SameSite=Strict';
    },
  };
}
