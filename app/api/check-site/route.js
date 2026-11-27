import { NextResponse } from 'next/server';
import { withAdmin } from '../../../lib/api-handler.js';
import { fetchSafe } from '../../../lib/crawler.js';
import { validateUrl } from '../../../lib/validation.js';
import { safeError } from '../../../lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST {url} -> availability probe: {available, status, ms}. Never throws for unreachable sites. */
export const POST = withAdmin(async (body) => {
  const v = validateUrl(body.url);
  if (!v.ok) throw safeError(v.error, 400);
  const t0 = Date.now();
  try {
    const r = await fetchSafe(v.url, { maxBytes: 1_500_000, timeoutMs: 8000, robots: false });
    return NextResponse.json({ available: r.status < 500, status: r.status, ms: Date.now() - t0 });
  } catch (e) {
    return NextResponse.json({ available: false, status: 0, ms: Date.now() - t0, error: e?.safe ? e.message : 'unreachable' });
  }
});
