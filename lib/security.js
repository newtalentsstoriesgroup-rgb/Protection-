// Security helpers that are safe to import in both browser and server bundles (no Node-only imports).

function parseIPv4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.every((n) => n <= 255) ? p : null;
}

function parseIPv6(ip) {
  let s = ip.toLowerCase().split('%')[0];
  if (s.includes('.')) {
    const i = s.lastIndexOf(':');
    const v4 = parseIPv4(s.slice(i + 1));
    if (!v4) return null;
    s = s.slice(0, i + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = parts.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (parts.length === 1 && head.length !== 8)) return null;
  const all = [...head, ...Array(fill).fill('0'), ...tail].map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN));
  return all.length === 8 && all.every((n) => n >= 0 && n <= 0xffff) ? all : null;
}

function isPrivateV4(p) {
  const [a, b, c] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
  );
}

/** True for loopback, private, link-local, multicast, reserved and unparseable addresses. */
export function isPrivateIp(ip) {
  if (typeof ip !== 'string') return true;
  const v4 = parseIPv4(ip);
  if (v4) return isPrivateV4(v4);
  const w = parseIPv6(ip);
  if (!w) return true; // fail closed
  const embedded = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
  if (w.every((x) => x === 0)) return true;
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true;
  if ((w[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((w[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((w[0] & 0xff00) === 0xff00) return true; // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return true;
  if (w.slice(0, 5).every((x) => x === 0) && (w[5] === 0xffff || w[5] === 0)) return isPrivateV4(embedded(w[6], w[7]));
  if (w[0] === 0x64 && w[1] === 0xff9b) return isPrivateV4(embedded(w[6], w[7])); // NAT64
  if (w[0] === 0x2002) return isPrivateV4(embedded(w[1], w[2])); // 6to4
  return false;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet'];

/** Hostname-level checks before any DNS lookup. */
export function isBlockedHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => h.endsWith(s))) return true;
  if (!h.includes('.') && !h.includes(':')) return true; // single-label names resolve internally
  if (/^[\d.]+$/.test(h) || h.includes(':')) return isPrivateIp(h);
  return false;
}

/** In-memory fixed-window rate limiter (per server instance). */
export function createRateLimiter({ windowMs = 60000, max = 60 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    const b = buckets.get(key);
    if (!b || now - b.start >= windowMs) {
      buckets.set(key, { start: now, count: 1 });
      if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
      return { ok: true, remaining: max - 1, retryAfterMs: 0 };
    }
    b.count++;
    return { ok: b.count <= max, remaining: Math.max(0, max - b.count), retryAfterMs: windowMs - (now - b.start) };
  };
}

/** Never leak internals: map an error to a short safe message. */
export function safeErrorMessage(err, fallback = 'Request failed') {
  if (err && err.safe && typeof err.message === 'string') return err.message.slice(0, 200);
  return fallback;
}

/** Create an Error whose message is safe to show to the client. */
export function safeError(message, status = 400) {
  const e = new Error(message);
  e.safe = true;
  e.status = status;
  return e;
}
