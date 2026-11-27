// Shared wrapper for API Route Handlers: Firebase session check, per-user AND per-IP rate limiting,
// body size limit, safe errors.
import { NextResponse } from 'next/server';
import { requireUser } from './server-auth.js';
import { createRateLimiter, safeErrorMessage } from './security.js';

const userLimiter = createRateLimiter({ windowMs: 60_000, max: 40 });
const ipLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
const MAX_BODY = 20_000;

export const clientIp = (request) => (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';

/** Returns a 429 response when the caller exceeded a limit, otherwise null. */
export function limitCaller(request, user) {
  const a = userLimiter(user.uid);
  const b = ipLimiter(clientIp(request));
  if (a.ok && b.ok) return null;
  const wait = Math.ceil(Math.max(a.retryAfterMs, b.retryAfterMs) / 1000);
  return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'retry-after': String(wait) } });
}

export function withAdmin(handler) {
  return async function POST(request) {
    try {
      const user = await requireUser(request);
      const limited = limitCaller(request, user);
      if (limited) return limited;
      const len = Number(request.headers.get('content-length') || 0);
      if (len > MAX_BODY) return NextResponse.json({ error: 'Request too large' }, { status: 413 });
      const text = await request.text();
      if (text.length > MAX_BODY) return NextResponse.json({ error: 'Request too large' }, { status: 413 });
      let body = {};
      if (text) { try { body = JSON.parse(text); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); } }
      return await handler(body, user, request);
    } catch (err) {
      const status = err?.safe && err.status ? err.status : 500;
      return NextResponse.json({ error: safeErrorMessage(err, 'Request failed') }, { status });
    }
  };
}
