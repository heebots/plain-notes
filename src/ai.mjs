import { problem } from './vault.mjs';

export function capture(vault, input) {
  if (!input || typeof input !== 'object') throw problem(400, 'Capture fields required');
  const {title, summary, excerpt, source, scope} = input;
  if (!['excerpt', 'thread'].includes(scope) || typeof summary !== 'string' || !summary.trim() || (scope === 'excerpt' && (typeof excerpt !== 'string' || !excerpt.trim()))) {
    throw problem(400, 'Provide a summary and, for excerpt capture, the selected text');
  }
  if (summary.length > 40_000 || (typeof excerpt === 'string' && excerpt.length > 1_800_000)) throw problem(413, 'Capture exceeds size limit');
  let url;
  try { url = new URL(source); } catch { throw problem(400, 'Provide the original conversation URL'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw problem(400, 'Provide a valid conversation URL');
  return vault.create({
    title: typeof title === 'string' && title.trim() ? title : summary.trim().slice(0, 70),
    tags: ['AI', scope],
    folder: 'AI',
    body: summary.trim() + (scope === 'excerpt' ? '\n\n---\n\n' + excerpt : ''),
    source: url.href,
  });
}

