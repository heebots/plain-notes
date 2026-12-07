import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

// A small in-memory stand-in for the parts of Google Drive v3 and Google OAuth that
// Plain Notes uses, so sync can be tested end to end without the network.
export async function fakeDrive({pageSize = 3} = {}) {
  const files = new Map();
  const sessions = new Map();
  const tokens = new Set();
  const stats = {requests: 0, uploads: 0, deletes: 0, resumable: 0, unauthorized: 0};
  let next = 1;
  const md5 = data => createHash('md5').update(data).digest('hex');
  const issue = () => { const value = 'access-' + randomBytes(8).toString('hex'); tokens.add(value); return value; };
  const children = id => [...files.values()].filter(file => file.parents.includes(id));
  // Drive's change log: every change to a file appends its id; page tokens are positions.
  const changeLog = [];
  const logChange = id => changeLog.push(id);
  function remove(id) {
    for (const child of children(id)) remove(child.id);
    files.delete(id);
    logChange(id);
  }
  function matches(file, q) {
    // Files another app created (or the person added) are invisible with the drive.file scope.
    if (file.foreign) return false;
    for (const [, key, value] of q.matchAll(/appProperties has \{ key='([^']+)' and value='([^']+)' \}/g)) {
      if (file.appProperties?.[key] !== value) return false;
    }
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    if (parent && !file.parents.includes(parent)) return false;
    const mime = q.match(/mimeType='([^']+)'/)?.[1];
    if (mime && file.mimeType !== mime) return false;
    if (q.includes('trashed=false') && file.trashed) return false;
    return true;
  }
  const view = file => ({id: file.id, name: file.name, mimeType: file.mimeType, appProperties: file.appProperties, parents: file.parents,
    ...(file.data ? {md5Checksum: md5(file.data), size: String(file.data.length)} : {})});
  function parseMultipart(body, type) {
    const boundary = type.match(/boundary=(.+)$/)[1];
    const text = body.toString('latin1');
    const parts = text.split('--' + boundary).slice(1, -1);
    const meta = JSON.parse(Buffer.from(parts[0].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1').toString('utf8'));
    const media = parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4).replace(/\r\n$/, '');
    return {meta, data: Buffer.from(media, 'latin1')};
  }
  const server = createServer(async (req, res) => {
    stats.requests++;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://drive.test');
    // Like Google's APIs, allow calls from a web page (the Plain Notes web app).
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Location');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE', 'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Upload-Content-Length'});
      return res.end();
    }
    const send = (status, value, headers = {}) => {
      res.writeHead(status, {'Content-Type': 'application/json', ...headers});
      res.end(value === undefined ? '' : JSON.stringify(value));
    };
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body.toString());
      if (form.get('grant_type') === 'authorization_code' && form.get('code') === 'good-code' && form.get('code_verifier')) {
        return send(200, {access_token: issue(), refresh_token: 'refresh-1', expires_in: 3600, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/drive.file'});
      }
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'refresh-1') return send(200, {access_token: issue(), expires_in: 3600});
      return send(400, {error: 'invalid_grant'});
    }
    if (url.pathname === '/revoke') return send(200, {});
    if (url.pathname.startsWith('/upload/session/')) {
      const session = sessions.get(url.pathname.split('/').pop());
      if (!session) return send(404, {});
      sessions.delete(url.pathname.split('/').pop());
      stats.uploads++;
      const file = session.id ? files.get(session.id) : {created: next, id: 'f' + next++, name: session.meta.name, parents: session.meta.parents || [], mimeType: 'application/octet-stream', appProperties: session.meta.appProperties || {}};
      file.data = body;
      files.set(file.id, file);
      logChange(file.id);
      return send(200, view(file));
    }
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!tokens.has(auth)) { stats.unauthorized++; return send(401, {error: 'unauthorized'}); }
    const id = url.pathname.match(/\/files\/([^/]+)$/)?.[1];
    if (url.pathname === '/drive/v3/changes/startPageToken') return send(200, {startPageToken: String(changeLog.length)});
    if (url.pathname === '/drive/v3/changes' && req.method === 'GET') {
      stats.changeLists = (stats.changeLists || 0) + 1;
      const start = Number(url.searchParams.get('pageToken'));
      if (!Number.isInteger(start) || start > changeLog.length) return send(404, {error: 'invalid page token'});
      const ids = changeLog.slice(start, start + pageSize);
      const end = start + ids.length;
      const changes = ids.map(fileId => files.has(fileId) ? {fileId, removed: false, file: {...view(files.get(fileId)), trashed: Boolean(files.get(fileId).trashed)}} : {fileId, removed: true});
      return send(200, {changes, ...(end < changeLog.length ? {nextPageToken: String(end)} : {newStartPageToken: String(end)})});
    }
    if (url.pathname === '/drive/v3/files' && req.method === 'GET') {
      stats.lists = (stats.lists || 0) + 1;
      const q = url.searchParams.get('q') || '';
      const all = [...files.values()].filter(file => matches(file, q))
        .sort((a, b) => url.searchParams.get('orderBy') === 'createdTime' ? (a.created ?? 0) - (b.created ?? 0) || a.id.localeCompare(b.id) : a.id.localeCompare(b.id));
      const start = Number(url.searchParams.get('pageToken') || 0);
      const page = all.slice(start, start + pageSize);
      return send(200, {files: page.map(view), ...(start + pageSize < all.length ? {nextPageToken: String(start + pageSize)} : {})});
    }
    if (url.pathname === '/drive/v3/files' && req.method === 'POST') {
      const meta = JSON.parse(body.toString());
      const file = {created: next, id: 'f' + next++, name: meta.name, mimeType: meta.mimeType, parents: meta.parents || [], appProperties: meta.appProperties || {}};
      files.set(file.id, file);
      logChange(file.id);
      return send(200, view(file));
    }
    if (url.pathname.startsWith('/upload/drive/v3/files')) {
      const type = url.searchParams.get('uploadType');
      if (id && !files.has(id)) return send(404, {});
      if (type === 'resumable') {
        stats.resumable++;
        const sid = randomBytes(6).toString('hex');
        sessions.set(sid, {id, meta: body.length ? JSON.parse(body.toString()) : {}});
        return send(200, undefined, {Location: 'http://' + req.headers.host + '/upload/session/' + sid});
      }
      const {meta, data} = parseMultipart(body, req.headers['content-type']);
      stats.uploads++;
      const file = id ? files.get(id) : {created: next, id: 'f' + next++, name: meta.name, parents: meta.parents || [], mimeType: 'application/octet-stream', appProperties: meta.appProperties || {}};
      file.data = data;
      files.set(file.id, file);
      logChange(file.id);
      return send(200, view(file));
    }
    if (id && req.method === 'GET' && url.searchParams.get('alt') === 'media') {
      const file = files.get(id);
      if (!file) return send(404, {});
      res.writeHead(200, {'Content-Type': 'application/octet-stream'});
      return res.end(file.data);
    }
    if (id && req.method === 'PATCH' && url.pathname.startsWith('/drive/v3/files/')) {
      const file = files.get(id);
      if (!file) return send(404, {});
      stats.patches = (stats.patches || 0) + 1;
      const meta = body.length ? JSON.parse(body.toString()) : {};
      if (typeof meta.name === 'string') file.name = meta.name;
      if (meta.appProperties) file.appProperties = {...file.appProperties, ...meta.appProperties};
      if (meta.trashed === true) file.trashed = true;
      const remove = url.searchParams.get('removeParents');
      const add = url.searchParams.get('addParents');
      if (remove) file.parents = file.parents.filter(parent => parent !== remove);
      if (add && !file.parents.includes(add)) file.parents.push(add);
      logChange(file.id);
      return send(200, view(file));
    }
    if (id && req.method === 'DELETE') {
      if (!files.has(id)) return send(404, {});
      // Like Drive with the drive.file scope: no deleting files this app did not create, nor a
      // folder that holds any.
      const foreignInside = node => node.foreign || [...files.values()].some(child => child.parents.includes(node.id) && foreignInside(child));
      if (foreignInside(files.get(id))) return send(403, {error: {code: 403, message: 'The user may not have granted the app write access to all of the children of file ' + id + '.'}});
      stats.deletes++;
      remove(id);
      res.writeHead(204).end();
      return;
    }
    send(400, {error: 'unsupported ' + req.method + ' ' + url.pathname});
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base, server, files, stats,
    urls: {authorization: base + '/auth', token: base + '/token', revoke: base + '/revoke'},
    token: async () => [...tokens][0] || issue(),
    expireTokens: () => tokens.clear(),
    issue,
    /** Record a change made directly in the files map, as Drive's change log would. */
    logChange,
    byName: name => [...files.values()].filter(file => file.name === name && !file.trashed),
    /** Readable path of a file in the stand-in Drive, such as "Plain Notes/Work/Plan.md". */
    pathOf(file) {
      const parts = [file.name];
      for (let parent = files.get(file.parents[0]); parent; parent = files.get(parent.parents[0])) parts.unshift(parent.name);
      return parts.join('/');
    },
    /** Readable paths of all files with contents, sorted. */
    tree() { return [...files.values()].filter(file => file.data && !file.trashed).map(file => this.pathOf(file)).sort(); },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}
