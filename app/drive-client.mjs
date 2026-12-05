// Minimal Google Drive v3 client for Plain Notes sync. Uses only fetch, so it runs
// in Node (desktop app) and in the Android WebView. Works with the drive.file scope:
// the app only sees the folder and files it created.

const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_KEY = 'plainNotesVault';
const SIMPLE_LIMIT = 5 * 1024 * 1024;
export const SUBFOLDERS = ['notes', 'files', 'folders'];

/**
 * @param {{token: (force?: boolean) => Promise<string>, base?: string, fetch?: typeof fetch, timeout?: number}} options
 */
export function driveClient({token, base = 'https://www.googleapis.com', fetch: fetcher = globalThis.fetch.bind(globalThis), timeout = 60_000}) {
  async function call(path, init = {}, retry = true, attempt = 0) {
    // A stalled connection must not hold up sync forever: give each request a deadline,
    // longer for uploads in proportion to their size.
    const bytes = init.body && typeof init.body !== 'string' ? Number(init.body.length || init.body.byteLength || 0) : 0;
    const limit = timeout + Math.ceil(bytes / (256 * 1024)) * 1000;
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(limit) : undefined;
    let response;
    try {
      response = await fetcher(base + path, {...init, ...(signal ? {signal} : {}), headers: {...init.headers, Authorization: 'Bearer ' + await token(false)}});
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw Object.assign(new Error(timedOut ? 'Google Drive did not respond in time. Sync will retry.' : 'Could not reach Google Drive. Sync will retry.'), {retry: true, cause: error});
    }
    if (response.status === 401 && retry) {
      await token(true);
      return call(path, init, false);
    }
    // Rate limits and brief server trouble: wait and try again a few times before giving up.
    const rateLimited = response.status === 403 && /rateLimitExceeded|userRateLimitExceeded/.test(await response.clone().text().catch(() => ''));
    if ((response.status === 429 || response.status >= 500 || rateLimited) && attempt < 4) {
      await response.body?.cancel().catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 2 ** attempt * 1000 * (0.75 + Math.random() / 2)));
      return call(path, init, retry, attempt + 1);
    }
    if (response.status === 429 || response.status >= 500 || rateLimited) {
      const error = new Error('Google Drive is busy (' + response.status + '). Sync will retry.');
      Object.assign(error, {status: response.status, retry: true});
      throw error;
    }
    if (!response.ok && response.status !== 404) {
      const detail = await response.text().catch(() => '');
      throw Object.assign(new Error('Google Drive request failed (' + response.status + ')' + (detail ? ': ' + detail.slice(0, 200) : '')), {status: response.status});
    }
    return response;
  }
  const quote = value => "'" + String(value).replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";
  async function list(q) {
    const files = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({q, pageSize: '1000', spaces: 'drive',
        fields: 'nextPageToken,files(id,name,md5Checksum,size,mimeType,appProperties)'});
      if (pageToken) params.set('pageToken', pageToken);
      const page = await (await call('/drive/v3/files?' + params)).json();
      files.push(...(page.files || []));
      pageToken = page.nextPageToken || '';
    } while (pageToken);
    return files;
  }
  async function createFolder(name, parent, appProperties = {}) {
    const response = await call('/drive/v3/files?fields=id', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name, mimeType: FOLDER, ...(parent ? {parents: [parent]} : {}), appProperties}),
    });
    return (await response.json()).id;
  }
  function multipart(metadata, bytes) {
    const boundary = 'plain-notes-' + Math.random().toString(36).slice(2);
    const head = new TextEncoder().encode('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n');
    const tail = new TextEncoder().encode('\r\n--' + boundary + '--');
    const body = new Uint8Array(head.length + bytes.length + tail.length);
    body.set(head); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
    return {body, type: 'multipart/related; boundary=' + boundary};
  }

  return {
    /** Find (or create) the app's vault folder and its subfolders. */
    async open() {
      const roots = await list("appProperties has { key='" + ROOT_KEY + "' and value='1' } and mimeType='" + FOLDER + "' and trashed=false");
      const root = roots[0]?.id || await createFolder('Plain Notes', '', {[ROOT_KEY]: '1'});
      const children = await list(quote(root) + " in parents and mimeType='" + FOLDER + "' and trashed=false");
      /** @type {Record<string, string>} */
      const folders = {};
      for (const name of SUBFOLDERS) folders[name] = children.find(file => file.name === name)?.id || await createFolder(name, root);
      return {root, folders};
    },
    /** All synced files, keyed by vault path such as notes/<id>.md. */
    async files(folders) {
      /** @type {Map<string, {id: string, md5: string, size: number}>} */
      const result = new Map();
      for (const name of SUBFOLDERS) {
        for (const file of await list(quote(folders[name]) + ' in parents and trashed=false')) {
          if (file.mimeType === FOLDER) continue;
          const path = name + '/' + file.name;
          // Two uploads of the same path from different devices: keep one, remove the duplicate.
          if (result.has(path)) { await this.remove(file.id); continue; }
          result.set(path, {id: file.id, md5: file.md5Checksum || '', size: Number(file.size || 0)});
        }
      }
      return result;
    },
    async download(id) {
      const response = await call('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media');
      if (response.status === 404) return null;
      return new Uint8Array(await response.arrayBuffer());
    },
    /**
     * Create or replace a file. Returns its id and MD5 as Drive reports them.
     * @param {{parent: string, name: string, bytes: Uint8Array, id?: string}} file
     */
    async upload({parent, name, bytes, id}) {
      const metadata = id ? {} : {name, parents: [parent]};
      const target = id ? '/upload/drive/v3/files/' + encodeURIComponent(id) : '/upload/drive/v3/files';
      const method = id ? 'PATCH' : 'POST';
      let response;
      if (bytes.length <= SIMPLE_LIMIT) {
        const {body, type} = multipart(metadata, bytes);
        response = await call(target + '?uploadType=multipart&fields=id,md5Checksum', {method, headers: {'Content-Type': type}, body});
      } else {
        const session = await call(target + '?uploadType=resumable&fields=id,md5Checksum', {
          method, headers: {'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(bytes.length)},
          body: JSON.stringify(metadata),
        });
        const location = session.headers.get('Location');
        if (!location) throw new Error('Google Drive did not start the upload');
        const url = new URL(location);
        response = await call(url.pathname + url.search, {method: 'PUT', headers: {'Content-Type': 'application/octet-stream'}, body: bytes});
      }
      if (response.status === 404) return null;
      const file = await response.json();
      return {id: file.id, md5: file.md5Checksum || ''};
    },
    /** Permanently delete (not move to Drive's trash). */
    async remove(id) {
      await call('/drive/v3/files/' + encodeURIComponent(id), {method: 'DELETE'});
    },
    /** Permanently delete the whole vault folder from Drive. */
    async removeVault() {
      const roots = await list("appProperties has { key='" + ROOT_KEY + "' and value='1' } and mimeType='" + FOLDER + "' and trashed=false");
      for (const root of roots) await this.remove(root.id);
      return roots.length;
    },
  };
}
