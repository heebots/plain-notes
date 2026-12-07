// A stand-in for a folder chosen with the browser's folder picker (FileSystemDirectoryHandle),
// in memory, with the methods Plain Notes uses.
export function fakeFolder(name = 'Plain Notes') {
  const make = (dirName) => {
    const children = new Map();
    const dir = {
      kind: 'directory', name: dirName, children,
      async getDirectoryHandle(child, {create = false} = {}) {
        let found = children.get(child);
        if (!found && create) { found = make(child); children.set(child, found); }
        if (!found || found.kind !== 'directory') throw new DOMException('Not found', 'NotFoundError');
        return found;
      },
      async getFileHandle(child, {create = false} = {}) {
        let found = children.get(child);
        if (!found && create) { found = file(child); children.set(child, found); }
        if (!found || found.kind !== 'file') throw new DOMException('Not found', 'NotFoundError');
        return found;
      },
      // Like the real API: a folder that still has files is not removed without {recursive: true}.
      async removeEntry(child, {recursive = false} = {}) {
        const found = children.get(child);
        if (!found) throw new DOMException('Not found', 'NotFoundError');
        if (found.kind === 'directory' && found.children.size && !recursive) throw new DOMException('Not empty', 'InvalidModificationError');
        children.delete(child);
      },
      async isSameEntry(other) { return other === dir; },
      /** The path from this folder to other, if other is inside it; otherwise null. */
      async resolve(other) {
        for (const [child, handle] of children) {
          if (handle === other) return [child];
          if (handle.kind === 'directory') { const inner = await handle.resolve(other); if (inner) return [child, ...inner]; }
        }
        return null;
      },
      async *entries() { yield* [...children]; },
      async queryPermission() { return 'granted'; },
    };
    return dir;
  };
  const file = (fileName) => {
    const handle = {
      kind: 'file', name: fileName, data: new Uint8Array(),
      async createWritable() {
        let next = new Uint8Array();
        return {async write(bytes) { next = new Uint8Array(bytes); }, async close() { handle.data = next; }};
      },
      async getFile() {
        const data = handle.data;
        return {size: data.length, async arrayBuffer() { return data.slice().buffer; }, slice(start, end) { const part = data.slice(start, end); return {async arrayBuffer() { return part.buffer; }}; }};
      },
    };
    return handle;
  };
  const root = make(name);
  /** Readable paths of all files, sorted. */
  root.tree = () => {
    const out = [];
    const walk = (dir, prefix) => { for (const [child, handle] of dir.children) handle.kind === 'directory' ? (out.push(prefix + child + '/'), walk(handle, prefix + child + '/')) : out.push(prefix + child); };
    walk(root, '');
    return out.sort();
  };
  root.text = path => {
    let node = root;
    for (const part of path.split('/')) node = node.children.get(part);
    return new TextDecoder().decode(node.data);
  };
  return root;
}
