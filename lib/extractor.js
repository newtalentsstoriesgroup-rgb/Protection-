// Dependency-free HTML extraction: a small tolerant HTML parser, a limited selector engine,
// metadata extraction (JSON-LD, Open Graph, <time>) and sitemap / RSS / Atom parsing.
// The target site's CMS is unknown, so extraction is selector-driven with generic fallbacks.
import { cleanDisplayText } from './text-normalizer.js';
import { DEFAULT_SELECTORS } from './constants.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'li', 'ul', 'ol', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr', 'table', 'figure', 'figcaption', 'hr']);
const SKIP = new Set(['script', 'style', 'noscript', 'nav', 'header', 'footer', 'aside', 'form', 'button', 'svg', 'iframe', 'select', 'template']);
const JUNK_CLASS = /(^|[\s_-])(comment|comments|sidebar|share|sharing|social|related|advert|ads|promo|menu|breadcrumb|newsletter|cookie|popup|subscribe|widget|author-box|tags)([\s_-]|$)/i;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function parseAttrs(str) {
  const attrs = {};
  const re = /([^\s=\/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(str))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

/** Parse HTML into a lightweight tree. Scripts/styles/comments are removed (JSON-LD is read separately). */
export function parseHtml(html) {
  const cleaned = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  let cur = root;
  const re = /<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+|<)/g;
  let m;
  while ((m = re.exec(cleaned))) {
    if (m[1]) {
      const tag = m[1].toLowerCase();
      let n = cur;
      while (n && n.tag !== tag) n = n.parent;
      if (n && n.parent) cur = n.parent;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      if ((tag === 'p' && cur.tag === 'p') || (tag === 'li' && cur.tag === 'li')) cur = cur.parent || root;
      const node = { tag, attrs: parseAttrs(m[3]), children: [], parent: cur };
      cur.children.push(node);
      if (!VOID.has(tag) && !m[4]) cur = node;
    } else if (m[5] && cur) {
      cur.children.push({ text: decodeEntities(m[5]) });
    }
  }
  return root;
}

// ---- Selector engine: "tag#id.class[attr=value]" chains separated by spaces; comma-separated lists.
function parseSimple(s) {
  const out = { tag: null, id: null, classes: [], attrs: [] };
  const re = /^([\w-]+|\*)|#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:=["']?([^\]"']*)["']?)?\]/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) out.tag = m[1] === '*' ? null : m[1].toLowerCase();
    else if (m[2]) out.id = m[2];
    else if (m[3]) out.classes.push(m[3]);
    else if (m[4]) out.attrs.push([m[4].toLowerCase(), m[5]]);
  }
  return out;
}
function matchSimple(node, sel) {
  if (!node.tag) return false;
  if (sel.tag && node.tag !== sel.tag) return false;
  if (sel.id && node.attrs.id !== sel.id) return false;
  if (sel.classes.length) {
    const cls = (node.attrs.class || '').split(/\s+/);
    if (!sel.classes.every((c) => cls.includes(c))) return false;
  }
  return sel.attrs.every(([k, v]) => k in node.attrs && (v === undefined || node.attrs[k] === v));
}
function* walk(node) {
  for (const c of node.children || []) {
    if (c.tag) { yield c; yield* walk(c); }
  }
}
/** All nodes matching a selector list, in document order, per selector group. */
export function querySelectorAll(root, selector) {
  const results = [];
  for (const group of String(selector).split(',').map((s) => s.trim()).filter(Boolean)) {
    const chain = group.split(/\s+/).map(parseSimple);
    for (const node of walk(root)) {
      if (!matchSimple(node, chain[chain.length - 1])) continue;
      let ci = chain.length - 2;
      let a = node.parent;
      while (ci >= 0 && a) { if (matchSimple(a, chain[ci])) ci--; a = a.parent; }
      if (ci < 0 && !results.includes(node)) results.push(node);
    }
  }
  return results;
}

/** Extract readable block text from a node (one block per line), skipping boilerplate. */
export function blockText(node) {
  let out = '';
  (function visit(n) {
    if (n.text !== undefined) { out += n.text; return; }
    if (SKIP.has(n.tag)) return;
    if (n.tag !== '#root' && JUNK_CLASS.test(`${n.attrs?.class || ''} ${n.attrs?.id || ''}`)) return;
    const block = BLOCK.has(n.tag);
    if (block) out += '\n';
    n.children.forEach(visit);
    if (block) out += '\n';
  })(node);
  return out.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

const textOf = (node) => blockText(node).replace(/\n/g, ' ').trim();
const meta = (root, key) => {
  const m = querySelectorAll(root, `meta[property=${key}]`)[0] || querySelectorAll(root, `meta[name=${key}]`)[0];
  return m?.attrs.content?.trim() || null;
};
const abs = (u, base) => { try { return u ? new URL(u, base).toString() : null; } catch { return null; } };
const isoOrNull = (d) => { if (!d) return null; const t = Date.parse(d); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

function jsonLdArticle(html) {
  const found = [];
  for (const m of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const stack = Array.isArray(data) ? [...data] : [data];
      while (stack.length) {
        const x = stack.pop();
        if (!x || typeof x !== 'object') continue;
        if (x['@graph']) stack.push(...x['@graph']);
        const t = [].concat(x['@type'] || []).join(' ');
        if (/Article|NewsArticle|BlogPosting|Report/i.test(t)) found.push(x);
      }
    } catch { /* ignore malformed JSON-LD */ }
  }
  return found[0] || null;
}

/**
 * Extract article data from HTML.
 * @param {string} html
 * @param {string} pageUrl final URL of the page
 * @param {{content?:string,title?:string}} selectors configurable selector lists
 */
export function extractArticle(html, pageUrl, selectors = {}) {
  const sel = { ...DEFAULT_SELECTORS, ...selectors };
  const root = parseHtml(html);
  const ld = jsonLdArticle(html);
  const warnings = [];

  // Content node: configured selectors first, then generic fallbacks.
  const candidates = [sel.content, 'article', '[itemprop=articleBody]', '.entry-content,.post-content,.article-content,.post-body', '#content', 'main'];
  let contentText = '';
  let usedSelector = null;
  for (const s of candidates.filter(Boolean)) {
    for (const node of querySelectorAll(root, s)) {
      const t = blockText(node);
      if (t.length > contentText.length) { contentText = t; usedSelector = s; }
    }
    if (contentText.length >= 300) break;
  }
  if (contentText.length < 300) {
    const body = querySelectorAll(root, 'body')[0] || root;
    contentText = blockText(body);
    usedSelector = 'body (fallback)';
    warnings.push('No content selector matched; using whole body. Configure selectors for better accuracy.');
  }

  const titleNode = sel.title ? querySelectorAll(root, sel.title)[0] : null;
  const title = decodeEntities(
    (titleNode && textOf(titleNode)) || ld?.headline || meta(root, 'og:title') || textOf(querySelectorAll(root, 'title')[0] || { children: [] }) || '',
  ).trim();

  const authorLd = ld?.author ? (Array.isArray(ld.author) ? ld.author[0] : ld.author) : null;
  const author = (typeof authorLd === 'string' ? authorLd : authorLd?.name) || meta(root, 'author') || meta(root, 'article:author') ||
    (querySelectorAll(root, '[rel=author],.author-name,.byline')[0] ? textOf(querySelectorAll(root, '[rel=author],.author-name,.byline')[0]).slice(0, 100) : null);

  const timeEl = querySelectorAll(root, 'time[datetime]')[0];
  const publishedAt = isoOrNull(ld?.datePublished || meta(root, 'article:published_time') || meta(root, 'datePublished') || timeEl?.attrs.datetime);
  const modifiedAt = isoOrNull(ld?.dateModified || meta(root, 'article:modified_time') || meta(root, 'og:updated_time'));
  const canonicalNode = querySelectorAll(root, 'link[rel=canonical]')[0];
  const canonicalUrl = abs(canonicalNode?.attrs.href || meta(root, 'og:url'), pageUrl);
  const img = ld?.image ? (Array.isArray(ld.image) ? ld.image[0] : ld.image) : null;
  const featuredImage = abs((typeof img === 'string' ? img : img?.url) || meta(root, 'og:image'), pageUrl);
  const category = ld?.articleSection ? [].concat(ld.articleSection)[0] : meta(root, 'article:section');

  const images = [];
  for (const node of walk(root)) {
    if (node.tag === 'img') {
      const u = abs(node.attrs['data-src'] || node.attrs.src, pageUrl);
      if (u && /^https?:/.test(u) && !images.includes(u)) images.push(u);
    }
  }
  if (featuredImage && !images.includes(featuredImage)) images.unshift(featuredImage);

  const links = [];
  for (const node of walk(root)) {
    if (node.tag === 'a' && node.attrs.href) { const u = abs(node.attrs.href, pageUrl); if (u && /^https?:/.test(u)) links.push(u); }
  }

  const content = cleanDisplayText(contentText, 150000);
  if (!title) warnings.push('Title not found');
  if (!publishedAt) warnings.push('Publication date not found');
  const confidence = Math.max(0, Math.min(100, (content.length > 600 ? 50 : content.length > 300 ? 30 : 10) + (title ? 15 : 0) + (publishedAt ? 15 : 0) + (author ? 10 : 0) + (canonicalUrl ? 10 : 0)));

  return {
    title, content, author: author || null, claimedPublishedAt: publishedAt, claimedModifiedAt: modifiedAt,
    canonicalUrl, featuredImage, category: category || null, images: images.slice(0, 15),
    externalReferences: [...new Set(links)].slice(0, 100), language: root.children.find((c) => c.tag === 'html')?.attrs.lang || null,
    usedSelector, extractionConfidence: confidence, warnings,
  };
}

/** <link rel="alternate" type="application/rss+xml|atom+xml"> feed URLs. */
export function findFeedLinks(html, baseUrl) {
  const root = parseHtml(html);
  return querySelectorAll(root, 'link[rel=alternate]')
    .filter((n) => /(rss|atom)\+xml/i.test(n.attrs.type || ''))
    .map((n) => abs(n.attrs.href, baseUrl)).filter(Boolean);
}

/** Parse sitemap or sitemap-index XML. */
export function parseSitemap(xml) {
  const urls = [];
  const sitemaps = [];
  for (const m of String(xml).matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(m[1])?.[1];
    const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(m[1])?.[1];
    if (loc) urls.push({ loc: decodeEntities(loc), lastmod: isoOrNull(lastmod) });
  }
  for (const m of String(xml).matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)) {
    const loc = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(m[1])?.[1];
    const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(m[1])?.[1];
    if (loc) sitemaps.push({ loc: decodeEntities(loc), lastmod: isoOrNull(lastmod) });
  }
  return { urls, sitemaps };
}

/** Parse RSS 2.0 or Atom feeds into {loc,title,lastmod}. */
export function parseFeed(xml) {
  const items = [];
  for (const m of String(xml).matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const body = m[2];
    const link = /<link>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/link>/i.exec(body)?.[1] || /<link[^>]+href=["']([^"']+)["']/i.exec(body)?.[1];
    const title = /<title[^>]*>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/title>/i.exec(body)?.[1];
    const date = /<(?:pubDate|published|updated)>\s*([^<]+?)\s*</i.exec(body)?.[1];
    if (link) items.push({ loc: decodeEntities(link), title: title ? decodeEntities(title.trim()) : '', lastmod: isoOrNull(date) });
  }
  return items;
}
