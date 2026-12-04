import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.mjs';
import { settings } from './settings.mjs';
import { VERSION } from './version.mjs';

const port = Number(process.env.PLAIN_NOTES_PORT || 43147);
// --background starts the app without opening a window, for example at sign-in so
// paired devices can reach it.
const background = process.argv.includes('--background');
const open = (process.argv.includes('--open') || background) && process.platform === 'win32';
const supervised = Boolean(process.env.PLAIN_NOTES_STOP_ON_STDIN);

async function openBrowser(origin) {
  if (!open || background || process.env.PLAIN_NOTES_NO_OPEN) return;
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)) throw new Error('Invalid browser address.');
  const browserRoots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const appBrowser = process.argv.includes('--app-window') && browserRoots.flatMap(root => [
    join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]).find(existsSync);
  const executable = appBrowser || join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
  const args = appBrowser ? ['--app=' + origin + '/'] : [origin + '/'];
  // windowsHide would also hide the browser's first window (Edge and Chrome honour the
  // show-window flag Windows passes them), so it is set only for Explorer.
  const browser = spawn(executable, args, {
    windowsHide: !appBrowser, stdio: 'ignore',
  });
  await new Promise((resolve, reject) => {
    browser.once('spawn', () => { browser.unref(); resolve(undefined); });
    browser.once('error', () => reject(new Error('Windows could not open the browser. Paste ' + origin + '/ into Chrome or Edge.')));
  });
}
function runInBackground(selectedPort) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {...process.env, PLAIN_NOTES_PORT: String(selectedPort)},
  });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('The startup check timed out.'));
    }, 12000);
    child.once('message', message => {
      clearTimeout(timeout);
      if (child.connected) child.disconnect();
      child.unref();
      if (message && typeof message === 'object' && 'origin' in message && typeof message.origin === 'string') {
        resolve(message.origin);
      } else {
        const detail = message && typeof message === 'object' && 'error' in message ? String(message.error) : 'The app did not report a startup address.';
        const code = message && typeof message === 'object' && 'code' in message ? message.code : undefined;
        reject(Object.assign(new Error(detail), {code}));
      }
    });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', () => { clearTimeout(timeout); reject(new Error('The local app closed during startup.')); });
  });
}

try {
  if (open && !supervised) {
    let origin = '';
    const candidates = port === 43147 ? [port, 43148, 0] : [port];
    for (const candidate of candidates) {
      try {
        origin = await runInBackground(candidate);
        break;
      } catch (error) {
        if (error.code !== 'EADDRINUSE' || !candidate) throw error;
        const address = 'http://127.0.0.1:' + candidate;
        const existing = await fetch(address + '/', {signal: AbortSignal.timeout(2000)}).catch(() => null);
        const version = existing?.headers.get('X-Plain-Notes-Version');
        await existing?.body?.cancel();
        if (!version) {
          if (candidates.length === 1) throw new Error('Port ' + candidate + ' is already in use by another application.');
          continue;
        }
        if (version !== VERSION) {
          console.log('Plain Notes ' + version + ' is still running at ' + address + '/');
          await openBrowser(address);
          throw new Error('In the open app, select Quit Plain Notes, then run this launcher again.');
        }
        origin = address;
        break;
      }
    }
    if (!origin) throw new Error('No available local address was found.');
    console.log('Plain Notes: ' + origin + '/');
    await openBrowser(origin);
  } else {
    // When started in the background for an app window, stop once no window has checked in for a while.
    const {server, origin} = await startServer(settings(), port, {idleShutdown: process.send ? 15 * 60_000 : 0});
    if (process.send) process.send({origin});
    else {
      console.log('Plain Notes: ' + origin + '/');
      await openBrowser(origin);
    }
    if (supervised) {
      process.stdin.once('end', () => server.close());
      process.stdin.resume();
    }
  }
} catch (error) {
  if (process.send) {
    process.send({error: error.message, code: error.code}, undefined, undefined, () => { if (process.connected) process.disconnect(); });
  } else {
    console.error('Unable to start Plain Notes:', error.message);
    if (open) {
      try {
        const data = settings().data;
        mkdirSync(data, {recursive: true});
        writeFileSync(join(data, 'startup-error.log'), new Date().toISOString() + ' ' + error.message + '\n');
      } catch { /* The console already contains the startup error. */ }
    }
  }
  process.exitCode = 1;
}

