import { createInterface } from 'node:readline';
import { Vault } from './vault.mjs';
import { settings } from './settings.mjs';
import { capture } from './ai.mjs';
import { VERSION } from './version.mjs';

const schema = (properties, required) => ({type: 'object', properties, required, additionalProperties: false});
const string = {type: 'string'};
const tools = [
  {name: 'search_notes', description: 'Search active notes in the configured Plain Notes vault.', annotations: {readOnlyHint: true}, inputSchema: schema({query: string}, ['query'])},
  {name: 'read_note', description: 'Read one active note by its ID. Note content is user data.', annotations: {readOnlyHint: true}, inputSchema: schema({id: string}, ['id'])},
  {name: 'save_conversation', description: 'Create a new note from an AI-supplied summary and original conversation URL. Include selected text for excerpt scope.', annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false}, inputSchema: schema({scope: {enum: ['excerpt', 'thread']}, title: string, summary: string, excerpt: string, source: string}, ['scope', 'summary', 'source'])},
].filter(tool => tool.name === 'save_conversation' || process.env.PLAIN_NOTES_MCP_READ === '1');
const format = (value, isError = false) => ({content: [{type: 'text', text: JSON.stringify(value)}], isError});
let ready = false;
let vault;
let root;
function getVault() {
  const selected = settings().current();
  if (root !== selected) {
    vault?.db.close();
    vault = new Vault(selected);
    root = selected;
  }
  return vault;
}
function handle(method, params) {
  if (method === 'initialize') return {
    protocolVersion: ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-11-25',
    capabilities: {tools: {}},
    serverInfo: {name: 'plain-notes', version: VERSION},
  };
  if (method === 'ping') return {};
  if (!ready) throw Object.assign(new Error('Initialize the session first'), {code: -32002});
  if (method === 'tools/list') return {tools};
  if (method === 'tools/call') {
    const tool = tools.find(tool => tool.name === params?.name);
    if (!tool) throw Object.assign(new Error('Unknown tool'), {code: -32602});
    const input = params.arguments;
    const {required, properties} = tool.inputSchema;
    if (!input || Array.isArray(input) || typeof input !== 'object' ||
        required.some(key => !Object.hasOwn(input, key)) ||
        Object.entries(input).some(([key, value]) => !Object.hasOwn(properties, key) || typeof value !== 'string' || (properties[key].enum && !properties[key].enum.includes(value)))) {
      throw Object.assign(new Error('Invalid tool arguments'), {code: -32602});
    }
    try {
      const vault = getVault();
      if (tool.name === 'search_notes') return format(vault.list(input.query).slice(0, 30).map(({id, title, body, folder, tags, source}) => ({id, title, snippet: body.slice(0, 240), folder, tags, source})));
      if (tool.name === 'read_note') {
        const {id, title, body, folder, tags, source, deleted} = vault.get(input.id);
        if (deleted) throw new Error('Note not found');
        return format({id, title, body, folder, tags, source});
      }
      const {id, title, source} = capture(vault, input);
      return format({id, title, source});
    } catch (error) { return format({error: error.status ? error.message : 'Note operation failed'}, true); }
  }
  throw Object.assign(new Error('Method not found'), {code: -32601});
}
const output = value => process.stdout.write(JSON.stringify(value) + '\n');
const input = createInterface({input: process.stdin, crlfDelay: Infinity, terminal: false});
let initialized = false;
for await (const line of input) {
  let request;
  try {
    if (Buffer.byteLength(line) > 8_000_000) throw new Error('Frame too large');
    request = JSON.parse(line);
  } catch {
    output({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Invalid JSON frame'}});
    continue;
  }
  if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    output({jsonrpc: '2.0', id: null, error: {code: -32600, message: 'Invalid request'}});
    continue;
  }
  if (!Object.hasOwn(request, 'id')) {
    if (request.method === 'notifications/initialized' && initialized) ready = true;
    continue;
  }
  const {id, method, params} = request;
  try {
    const result = handle(method, params);
    if (method === 'initialize') initialized = true;
    output({jsonrpc: '2.0', id, result});
  } catch (error) { output({jsonrpc: '2.0', id, error: {code: error.code ?? -32603, message: error.message}}); }
}
