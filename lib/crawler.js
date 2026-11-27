// SSRF-safe HTTP fetcher (SERVER ONLY). Features:
//  - http/https on ports 80/443 only
//  - DNS resolution is validated at connect time (blocks private/loopback/link-local, defeats DNS rebinding)
//  - every redirect hop is re-validated; max redirect count
//  - request timeout and response size limits; gzip/deflate supported with the size limit applied after decoding
//  - robots.txt respected, with crawl-delay between requests to the same host
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { isPrivateIp } from './security.js';
import { validateUrl } from './validation.js';
import { safeError } from './security.js';
import { BOT_NAME, USER_AGENT } from './constants.js';

function guardedLookup(hostname, options, cb) {
  if (typeof options === 'function') { cb = options; options = {}; }
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return cb(new Error('Blocked address'));
    if (options && options.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}

function requestOnce(url, { timeoutMs, maxBytes, accept }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    let settled = false;
    const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
    const req = lib.request(
      u,
      { method: 'GET', lookup: guardedLookup, headers: { 'user-agent': USER_AGENT, accept, 'accept-encoding': 'gzip, deflate', connection: 'close' } },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return done(resolve, { status, headers: res.headers, redirect: res.headers.location });
        }
        let stream = res;
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        const chunks = [];
        let size = 0;
        stream.on('data', (c) => {
          size += c.length;
          if (size > maxBytes) { req.destroy(); done(reject, safeError('Response too large', 413)); return; }
          chunks.push(c);
        });
        stream.on('end', () => done(resolve, { status, headers: res.headers, body: Buffer.concat(chunks) }));
        stream.on('error', () => done(reject, safeError('Failed to read response', 502)));
      },
    );
    const timer = setTimeout(() => { req.destroy(); done(reject, safeError('Request timed out', 504)); }, timeoutMs);
    req.on('error', (e) => done(reject, safeError(e.message === 'Blocked address' ? 'Destination is not allowed' : 'Could not reach the website', 502)));
    req.end();
  });
}

// ---- robots.txt
const robotsCache = new Map(); // origin -> {at, rules}
const lastHit = new Map(); // host -> ts

/** Parse robots.txt for our bot (falls back to "*"). Exported for tests. */
export function parseRobots(text, botName = BOT_NAME) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*(#.*)?$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2];
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], allow: [], disallow: [], delay: 0 }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (k === 'allow') cur.allow.push(v);
    else if (k === 'disallow') cur.disallow.push(v);
    else if (k === 'crawl-delay') cur.delay = Math.min(30, Number(v) || 0);
  }
  const mine = groups.find((g) => g.agents.some((a) => a !== '*' && botName.toLowerCase().includes(a))) || groups.find((g) => g.agents.includes('*'));
  const sitemaps = [...String(text).matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  return { group: mine || { allow: [], disallow: [], delay: 0 }, sitemaps };
}

function pathMatches(rule, path) {
  if (!rule) return false;
  const re = new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
  return re.test(path);
}

/** Longest-match wins; allow beats disallow on ties. */
export function robotsAllows(parsed, path) {
  let best = { len: -1, allow: true };
  for (const r of parsed.group.disallow) if (r && pathMatches(r, path) && r.length > best.len) best = { len: r.length, allow: false };
  for (const r of parsed.group.allow) if (r && pathMatches(r, path) && r.length >= best.len) best = { len: r.length, allow: true };
  return best.allow;
}

async function getRobots(origin) {
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < 3600_000) return hit.parsed;
  let parsed = parseRobots('');
  try {
    const res = await fetchSafe(origin + '/robots.txt', { robots: false, maxBytes: 300_000, timeoutMs: 6000, accept: 'text/plain,*/*' });
    if (res.status === 200) parsed = parseRobots(res.body.toString('utf8'));
    else if (res.status === 401 || res.status === 403) parsed = parseRobots('User-agent: *\nDisallow: /');
  } catch { /* unreachable robots.txt: treat as no restrictions (RFC 9309 for 4xx; best effort otherwise) */ }
  robotsCache.set(origin, { at: Date.now(), parsed });
  return parsed;
}

/** Sitemap URLs advertised in robots.txt. */
export async function robotsSitemaps(origin) {
  return (await getRobots(origin)).sitemaps;
}

async function politeDelay(host, delaySec) {
  const wait = Math.max(1000, delaySec * 1000) - (Date.now() - (lastHit.get(host) || 0));
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 10000)));
  lastHit.set(host, Date.now());
}

/**
 * Fetch a URL safely. Returns {status, headers, body: Buffer, finalUrl}.
 * Throws errors with `.safe = true` whose messages are safe to show to the client.
 */
export async function fetchSafe(url, { maxBytes = 2_000_000, timeoutMs = 10000, maxRedirects = 4, accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5', robots = true, imageOnly = false } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const v = validateUrl(current);
    if (!v.ok) throw safeError(v.error, 400);
    const u = new URL(v.url);
    if (robots) {
      const parsed = await getRobots(u.origin);
      if (!robotsAllows(parsed, u.pathname + u.search)) throw safeError('Blocked by robots.txt of the target website', 403);
      await politeDelay(u.host, parsed.group.delay);
    }
    const res = await requestOnce(v.url, { timeoutMs, maxBytes, accept });
    if (res.redirect) { current = new URL(res.redirect, v.url).toString(); continue; }
    if (imageOnly && !/^image\//i.test(String(res.headers['content-type'] || ''))) throw safeError('URL is not an image', 415);
    return { status: res.status, headers: res.headers, body: res.body, finalUrl: v.url };
  }
  throw safeError('Too many redirects', 502);
}

/** Fetch an HTML/XML page as text. Rejects non-text content types. */
export async function fetchText(url, opts = {}) {
  const res = await fetchSafe(url, opts);
  const ct = String(res.headers['content-type'] || '').toLowerCase();
  if (ct && !/(text\/|xml|html|json)/.test(ct)) throw safeError('Unsupported content type', 415);
  return { ...res, text: res.body.toString('utf8') };
}
