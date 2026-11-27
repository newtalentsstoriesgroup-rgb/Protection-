// Input validation shared by client and server.
import { isBlockedHostname } from './security.js';

/** Validate and normalize an http(s) URL. Returns {ok, url, error}. */
export function validateUrl(input, { maxLength = 2048 } = {}) {
  if (typeof input !== 'string') return { ok: false, error: 'URL must be a string' };
  const raw = input.trim();
  if (!raw || raw.length > maxLength) return { ok: false, error: 'URL is empty or too long' };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: 'Invalid URL' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only http and https URLs are allowed' };
  if (u.username || u.password) return { ok: false, error: 'URLs with credentials are not allowed' };
  if (u.port && !['80', '443'].includes(u.port)) return { ok: false, error: 'Only ports 80 and 443 are allowed' };
  if (isBlockedHostname(u.hostname)) return { ok: false, error: 'This host is not allowed (private, local or internal)' };
  u.hash = '';
  return { ok: true, url: u.toString() };
}

/** Canonical key for de-duplication: lowercase host, no hash, no trailing slash, no tracking params. */
export function normalizeUrlForId(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'].forEach((p) => u.searchParams.delete(p));
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    let s = u.toString();
    if (s.endsWith('/')) s = s.slice(0, -1);
    return s;
  } catch {
    return String(url);
  }
}

export function sanitizeText(value, max = 500) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '';
}

/** Allow only a safe subset of CSS selectors (tag, #id, .class, [attr=value], descendant, commas). */
export function validateSelector(sel) {
  return typeof sel === 'string' && sel.length <= 200 && /^[\w\s.#\-,\[\]="':>*]*$/.test(sel) && !sel.includes('>');
}

export function isEmail(v) {
  return typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/** Escape text for HTML contexts outside React (React already escapes JSX output). */
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function clampInt(v, min, max, fallback) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
