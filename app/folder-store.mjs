// A folder on the user's computer, chosen with the browser's folder picker (File System
// Access API, Chrome and Edge on computers). Paths are relative, with "/" between folders.

/** @param {any} root a FileSystemDirectoryHandle */
export function folderStore(root) {
  const split = rel => {
    const parts = rel.split('/').filter(Boolean);
    return {dirs: parts.slice(0, -1), name: parts.at(-1) || ''};
  };
  /** Folders already opened, by path: writing many files no longer opens each folder again. */
  const opened = new Map();
  async function directory(parts, create) {
    const key = parts.join('/');
    const known = opened.get(key);
    if (known) return known;
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, {create});
    opened.set(key, dir);
    return dir;
  }
  /** A folder was removed: forget it and everything in it. */
  const forget = key => { for (const other of [...opened.keys()]) if (other === key || other.startsWith(key + '/')) opened.delete(other); };
  return {
    get name() { return root.name || ''; },
    handle: root,
    /** 'granted', 'prompt' or 'denied'; ask only from a click. */
    async permission(ask = false) {
      if (typeof root.queryPermission !== 'function') return 'granted';
      const options = {mode: 'readwrite'};
      let state = await root.queryPermission(options);
      if (state !== 'granted' && ask) state = await root.requestPermission(options);
      return state;
    },
    /** @param {string} rel @param {Uint8Array} bytes */
    async write(rel, bytes) {
      const {dirs, name} = split(rel);
      const put = async () => {
        const file = await (await directory(dirs, true)).getFileHandle(name, {create: true});
        const writable = await file.createWritable();
        await writable.write(bytes);
        await writable.close();
      };
      // A folder removed outside Plain Notes since it was opened: open it again, once.
      try { await put(); } catch (error) {
        if (/** @type {any} */ (error)?.name !== 'NotFoundError' || !dirs.length) throw error;
        forget(dirs[0]);
        await put();
      }
    },
    /** @param {string} rel @returns {Promise<Uint8Array | null>} */
    async read(rel) {
      try {
        const {dirs, name} = split(rel);
        const file = await (await (await directory(dirs, false)).getFileHandle(name)).getFile();
        return new Uint8Array(await file.arrayBuffer());
      } catch { return null; }
    },
    /** @param {string} rel */
    async remove(rel) {
      try {
        const {dirs, name} = split(rel);
        await (await directory(dirs, false)).removeEntry(name);
      } catch { /* Already gone. */ }
    },
    /** @param {string} rel */
    async exists(rel) {
      try {
        const {dirs, name} = split(rel);
        await (await directory(dirs, false)).getFileHandle(name);
        return true;
      } catch { return false; }
    },
    /** Remove a folder only if it is empty (files the person added there keep it). @param {string} rel */
    async removeDirectory(rel) {
      try {
        const {dirs, name} = split(rel);
        await (await directory(dirs, false)).removeEntry(name);
        forget([...dirs, name].join('/'));
      } catch { /* Not empty, or already gone. */ }
    },
    /** @param {string} rel */
    async makeDirectory(rel) { await directory(rel.split('/').filter(Boolean), true); },
    /** Every file under the folder: [relative path, file handle]. */
    async *walk(dir = root, prefix = '') {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') yield* this.walk(handle, prefix + name + '/');
        else yield [prefix + name, handle];
      }
    },
    /** Folders directly inside the chosen folder. */
    async topFolders() {
      const names = [];
      for await (const [name, handle] of root.entries()) if (handle.kind === 'directory') names.push(name);
      return names;
    },
  };
}
