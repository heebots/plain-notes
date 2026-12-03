// Markdown HTML blocks are restricted to this small, portable editor schema.
export const richPrefix = '<!-- plain-notes-rich -->';
const tags = new Set('p div span strong b em i u s strike del mark br hr h1 h2 h3 h4 h5 h6 blockquote pre code a ul ol li table thead tbody tfoot tr th td figure figcaption img input'.split(' '));
const voidTags = new Set(['br', 'hr', 'img', 'input']);
const attachment = /^attachment:([a-f0-9]{64})$/;
const fonts = ['sans-serif', 'serif', 'monospace', 'Arial', 'Georgia', 'Verdana'];
export const escapeHtml = value => value.replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
export function decodeHtml(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi, token => {
    if (token[1] !== '#') return ({amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' '})[token.slice(1, -1).toLowerCase()] || token;
    const hex = token[2].toLowerCase() === 'x';
    const code = Number.parseInt(token.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '�';
  });
}
export function webLink(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function cleanStyles(value) {
  const safe = [];
  for (const declaration of value.split(';')) {
    const [property, raw] = declaration.split(':', 2).map(part => part.trim().toLowerCase());
    if (!raw) continue;
    let result = '';
    switch (property) {
      case 'text-align': if (/^(left|right|center|justify|start|end)$/.test(raw)) result = raw; break;
      case 'color': case 'background-color':
        if (/^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]{1,20})$/.test(raw)) result = raw;
        break;
      case 'font-family': {
        const family = raw.replace(/['"]/g, '').split(',')[0].trim();
        result = fonts.find(font => font.toLowerCase() === family) || '';
        break;
      }
      case 'font-size': {
        const points = /^(\d+(?:\.\d+)?)pt$/.exec(raw)?.[1];
        const pixels = /^(\d+(?:\.\d+)?)px$/.exec(raw)?.[1];
        const size = points ? Number(points) * 4 / 3 : Number(pixels);
        if (size >= 8 && size <= 96) result = Math.round(size) + 'px';
        break;
      }
      case 'width': if (/^(?:[1-9]\d?|100)%$|^[1-9]\d{0,2}px$/.test(raw)) result = raw; break;
      case 'margin-inline-start': if (/^(?:0|2|4|6|8|10|12)rem$/.test(raw)) result = raw; break;
      case 'font-weight': if (/^(bold|normal|[1-9]00)$/.test(raw)) result = raw; break;
      case 'font-style': if (/^(normal|italic)$/.test(raw)) result = raw; break;
      case 'text-decoration': if (/^(underline|line-through|underline line-through)$/.test(raw)) result = raw; break;
    }
    if (result) safe.push(property + ':' + result);
  }
  return safe.join(';');
}

// Reconstruct every tag and attribute. This also protects stand-alone HTML exports.
export function cleanRichMarkup(markup, mapAttachment = (hash, _src) => hash ? 'attachment:' + hash : '') {
  return markup.replace(/<!--[\s\S]*?-->|<\/?[a-z][a-z0-9-]*(?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?\s*\/?>|[^<]+|</gi, token => {
    if (!token.startsWith('<')) return escapeHtml(decodeHtml(token));
    if (token === '<') return '&lt;';
    const head = /^<(\/?)(\w+)\b/i.exec(token);
    if (!head) return '';
    const originalTag = head[2].toLowerCase();
    const tag = originalTag === 'font' ? 'span' : originalTag;
    if (!tags.has(tag) || /^<\/?[a-z\d]+-/i.test(token)) return '';
    if (head[1]) return voidTags.has(tag) ? '' : '</' + tag + '>';
    const input = new Map();
    for (const attr of token.slice(head[0].length, -1).matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      input.set(attr[1].toLowerCase(), decodeHtml(attr[2] ?? attr[3] ?? attr[4] ?? ''));
    }
    const attrs = [];
    const set = (key, value) => attrs.push(' ' + key + '="' + escapeHtml(value) + '"');
    const style = cleanStyles([
      input.has('align') && 'text-align:' + input.get('align'),
      input.has('bgcolor') && 'background-color:' + input.get('bgcolor'),
      originalTag === 'font' && input.has('color') && 'color:' + input.get('color'),
      originalTag === 'font' && input.has('face') && 'font-family:' + input.get('face'),
      input.get('style'),
    ].filter(Boolean).join(';'));
    if (style) set('style', style);
    if (tag === 'a') {
      const href = webLink(input.get('href'));
      if (href) { set('href', href); set('target', '_blank'); set('rel', 'noopener noreferrer'); }
    }
    if (tag === 'img') {
      const hash = (input.get('data-attachment') || input.get('src')?.match(attachment)?.[1] || '').toLowerCase();
      const src = mapAttachment(/^[a-f0-9]{64}$/.test(hash) ? hash : '', input.get('src') || '');
      if (!src) return escapeHtml(input.get('alt') || '');
      if (/^attachment:[a-f0-9]{64}$/.test(src)) set('data-attachment', src.slice(11));
      else set('src', src);
      if (input.has('alt')) set('alt', input.get('alt'));
    }
    if (tag === 'input') {
      if (input.get('type')?.toLowerCase() !== 'checkbox') return '';
      set('type', 'checkbox');
      if (input.has('checked')) set('checked', '');
    }
    for (const key of tag === 'ol' ? ['start'] : /^(td|th)$/.test(tag) ? ['colspan', 'rowspan'] : []) {
      const value = input.get(key) || '';
      if (/^[1-9]\d{0,2}$/.test(value)) set(key, value);
    }
    return '<' + tag + attrs.join('') + '>';
  });
}

export function richPlainText(markup) {
  return decodeHtml(markup.replace(/<input\b[^>]*>/gi, tag => tag.includes(' checked=') ? '☑ ' : '☐ ')
    .replace(/<img\b[^>]*\balt="([^"]*)"[^>]*>/gi, '$1')
    .replace(/<\/(?:p|div|li|tr|figcaption|h[1-6])>|<br>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t').replace(/<[^>]*>/g, '')).trimEnd();
}
