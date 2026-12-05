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
      async removeEntry(child) { if (!children.delete(child)) throw new DOMException('Not found', 'NotFoundError'); },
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
