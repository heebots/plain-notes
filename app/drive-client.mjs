// Minimal Google Drive v3 client for Plain Notes sync. Uses only fetch (browser or Node,
// for tests). Works with the drive.file scope: the app only sees the folder and files it
// created.
//
// Layout in the user's Drive, readable in drive.google.com or Google Drive for desktop:
//   Plain Notes/
//     <Title>.md                 notes without a folder
//     <Folder>/<Title>.md        notes in a folder
//     Trash/<Title>.md           notes in Plain Notes' Trash
//     Attachments/<name>         attachments under their own names
//     .plain-notes/              folder markers (keep empty folders)
// Each file carries its vault path (notes/<id>.md, files/<sha256>, folders/<sha256>.json)
// in appProperties, so names can change freely. Versions before 0.5.0-alpha.2 kept
// notes/, files/ and folders/ subfolders named by vault path; those files are still read
// and are moved into the readable layout by the sync engine.

const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_KEY = 'plainNotesVault';
const IN_KEY = 'plainNotesIn';
const PATH_KEY = 'plainNotesPath';
const ROLE_KEY = 'plainNotesRole';
const NAME_KEY = 'plainNotesFolder';
const SIMPLE_LIMIT = 5 * 1024 * 1024;
const LEGACY = ['notes', 'files', 'folders'];
const PLACES = /** @type {const} */ ([['attachments', 'Attachments'], ['trash', 'Trash'], ['data', '.plain-notes']]);

/**
 * @typedef {{id: string, md5: string, size: number, name: string, parent: string, legacy: boolean}} RemoteFile
 * @typedef {{root: string, places: Record<'attachments' | 'trash' | 'data', string>, folders: Map<string, string>, legacy: Record<string, string>}} Layout
 */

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
    // A sign-in problem is reported as one, not as being offline.
    const authorization = 'Bearer ' + await token(false);
    try {
      response = await fetcher(base + path, {...init, ...(signal ? {signal} : {}), headers: {...init.headers, Authorization: authorization}});
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      // No network at all (not a slow answer): reported as offline rather than as a problem.
      throw Object.assign(new Error(timedOut ? 'Google Drive did not respond in time. Sync will retry.' : 'Could not reach Google Drive. Sync will retry.'), {retry: true, cause: error, offline: !timedOut});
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
  const has = (key, value) => 'appProperties has { key=' + quote(key) + ' and value=' + quote(value) + ' }';
  /** Every file matching q, oldest first, so all devices pick the same one of any duplicates. */
  async function list(q) {
    const files = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({q, pageSize: '1000', spaces: 'drive', orderBy: 'createdTime',
        fields: 'nextPageToken,files(id,name,md5Checksum,size,mimeType,parents,appProperties)'});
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
  const findRoots = () => list(has(ROOT_KEY, '1') + " and mimeType='" + FOLDER + "' and trashed=false");

  return {
    /**
     * Find (or create) the Plain Notes folder and its system folders.
     * @param {{create?: boolean}} [options] create: false returns null when there is no folder
     * @returns {Promise<Layout | null>}
     */
    async open({create = true} = {}) {
      const roots = await findRoots();
      if (!roots.length && !create) return null;
      const root = roots[0]?.id || await createFolder('Plain Notes', '', {[ROOT_KEY]: '1'});
      const children = await list(quote(root) + " in parents and mimeType='" + FOLDER + "' and trashed=false");
      const places = /** @type {Layout['places']} */ ({});
      for (const [role, name] of PLACES) {
        places[role] = children.find(file => file.appProperties?.[ROLE_KEY] === role)?.id || await createFolder(name, root, {[ROLE_KEY]: role});
      }
      /** @type {Map<string, string>} */
      const folders = new Map();
      /** @type {Record<string, string>} */
      const legacy = {};
      for (const file of children) {
        const props = file.appProperties || {};
        if (props[ROLE_KEY] === 'folder' && typeof props[NAME_KEY] === 'string' && !folders.has(props[NAME_KEY])) folders.set(props[NAME_KEY], file.id);
        else if (!props[ROLE_KEY] && LEGACY.includes(file.name) && !legacy[file.name]) legacy[file.name] = file.id;
      }
      return {root, places, folders, legacy};
    },
    /**
     * All synced files, keyed by vault path such as notes/<id>.md.
     * @param {Layout} layout
     * @param {(path: string) => boolean} accept which paths may be used at all
     */
    async files(layout, accept) {
      /** @type {Map<string, RemoteFile>} */
      const result = new Map();
      const entry = (file, legacy) => ({id: file.id, md5: file.md5Checksum || '', size: Number(file.size || 0), name: file.name || '', parent: file.parents?.[0] || '', legacy});
      for (const file of await list(has(IN_KEY, layout.root) + ' and trashed=false')) {
        const path = file.appProperties?.[PATH_KEY];
        if (file.mimeType === FOLDER || typeof path !== 'string' || !accept(path)) continue;
        // Two uploads of the same path from different devices: keep one, move the other to the trash.
        if (result.has(path)) { await this.trash(file.id); continue; }
        result.set(path, entry(file, false));
      }
      for (const [name, id] of Object.entries(layout.legacy)) {
        for (const file of await list(quote(id) + ' in parents and trashed=false')) {
          const path = name + '/' + file.name;
          // A path already in the readable layout wins; an old copy is left untouched.
          if (file.mimeType === FOLDER || result.has(path) || !accept(path)) continue;
          result.set(path, entry(file, true));
        }
      }
      return result;
    },
    /** Where the change log stands now; changes after it are read with changes(). */
    async startPageToken() {
      const response = await call('/drive/v3/changes/startPageToken?fields=startPageToken');
      return (await response.json()).startPageToken;
    },
    /**
     * What changed in Drive since a page token: only files Plain Notes can see.
     * @param {string} pageToken
     * @returns {Promise<{changes: {fileId: string, removed: boolean, file?: any}[], token: string}>}
     */
    async changes(pageToken) {
      const changes = [];
      let next = pageToken;
      for (;;) {
        const params = new URLSearchParams({pageToken: next, pageSize: '1000', spaces: 'drive', includeRemoved: 'true',
          fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,md5Checksum,size,mimeType,parents,trashed,appProperties))'});
        const response = await call('/drive/v3/changes?' + params);
        if (response.status === 404) throw Object.assign(new Error('Drive change log expired'), {status: 404, restart: true});
        const page = await response.json();
        changes.push(...(page.changes || []));
        if (page.newStartPageToken) return {changes, token: page.newStartPageToken};
        if (!page.nextPageToken) return {changes, token: next};
        next = page.nextPageToken;
      }
    },
    /** Read a Drive change into the shape files() returns, or null if it is not a synced file of this vault. */
    synced(file, root, accept) {
      const path = file?.appProperties?.[PATH_KEY];
      if (!file || file.trashed || file.mimeType === FOLDER || file.appProperties?.[IN_KEY] !== root || typeof path !== 'string' || !accept(path)) return null;
      return {path, entry: {id: file.id, md5: file.md5Checksum || '', size: Number(file.size || 0), name: file.name || '', parent: file.parents?.[0] || '', legacy: false}};
    },
    /** A Plain Notes folder (Work, Ideas, …) another device created, from a Drive change. */
    folderOf(file, root) {
      const props = file?.appProperties || {};
      return file && !file.trashed && file.mimeType === FOLDER && file.parents?.[0] === root && props[ROLE_KEY] === 'folder' && typeof props[NAME_KEY] === 'string'
        ? props[NAME_KEY] : null;
    },
    async download(id) {
      const response = await call('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media');
      if (response.status === 404) return null;
      return new Uint8Array(await response.arrayBuffer());
    },
    /**
     * Create a file at its place, or replace the contents of an existing one. Returns its id
     * and MD5 as Drive reports them, or null if the file to replace is gone.
     * @param {{bytes: Uint8Array, id?: string, root?: string, path?: string, name?: string, parent?: string}} file
     */
    async upload({bytes, id, root, path, name, parent}) {
      const metadata = id ? {} : {name, parents: [parent], appProperties: {[IN_KEY]: root, [PATH_KEY]: path}};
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
    /**
     * Rename or move a file without touching its contents; also labels a file from the old
     * layout with its vault path.
     * @param {string} id @param {{name: string, parent: string, from?: string, root: string, path: string}} place
     */
    async place(id, {name, parent, from, root, path}) {
      const params = new URLSearchParams({fields: 'id'});
      if (from !== parent) { params.set('addParents', parent); if (from) params.set('removeParents', from); }
      const response = await call('/drive/v3/files/' + encodeURIComponent(id) + '?' + params, {
        method: 'PATCH', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name, appProperties: {[IN_KEY]: root, [PATH_KEY]: path}}),
      });
      return response.status !== 404;
    },
    /** The Drive folder for a Plain Notes folder, created when first needed. @param {Layout} layout @param {string} name */
    async folder(layout, name) {
      const known = layout.folders.get(name);
      if (known) return known;
      const id = await createFolder(name, layout.root, {[ROLE_KEY]: 'folder', [NAME_KEY]: name});
      layout.folders.set(name, id);
      return id;
    },
    /** Move a folder that is no longer used to Drive's trash (recoverable there). */
    async retire(id) {
      await call('/drive/v3/files/' + encodeURIComponent(id) + '?fields=id', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({trashed: true})});
    },
    /** Move a file to Drive's trash: Google keeps it there for 30 days, so it can be restored. */
    async trash(id) {
      const response = await call('/drive/v3/files/' + encodeURIComponent(id) + '?fields=id', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({trashed: true})});
      return response.status !== 404;
    },
    /** Permanently delete (not move to Drive's trash). Already gone counts as done. */
    async remove(id) {
      try { await call('/drive/v3/files/' + encodeURIComponent(id), {method: 'DELETE'}); }
      catch (error) { if (error.status !== 404) throw error; }
    },
    /**
     * Permanently delete the Plain Notes folder from Drive. Plain Notes may only touch files it
     * created, and Drive refuses to delete a folder at once if it holds any other file (one the
     * person put there, or one made by an older version of the app). So each folder is first
     * deleted in one request, contents and all; only a folder Drive refuses is opened, its own
     * files deleted (a few at a time) and its subfolders handled the same way. A folder that
     * still holds other files stays, with those files.
     * @param {(done: number, total: number) => void} [progress]
     * @returns {Promise<{removed: number, kept: number}>} removed: Plain Notes folders deleted;
     * kept: Plain Notes folders left because they hold files Plain Notes cannot see
     */
    async removeVault(progress = () => {}) {
      let done = 0, total = 0;
      const tick = () => progress(++done, total);
      const tryRemove = async id => {
        try { await this.remove(id); return true; } catch (error) { if (error.status === 403) return false; throw error; }
      };
      /** @returns {Promise<boolean>} whether the folder is gone */
      const removeTree = async id => {
        if (await tryRemove(id)) return true;
        const children = await list("'" + id + "' in parents");
        total += children.length;
        const files = children.filter(child => child.mimeType !== FOLDER);
        let next = 0;
        await Promise.all(Array.from({length: Math.min(8, files.length)}, async () => {
          while (next < files.length) { await tryRemove(files[next++].id); tick(); }
        }));
        for (const child of children) if (child.mimeType === FOLDER) { await removeTree(child.id); tick(); }
        return tryRemove(id);
      };
      let removed = 0, kept = 0;
      for (const root of await findRoots()) { if (await removeTree(root.id)) removed++; else kept++; }
      return {removed, kept};
    },
  };
}
