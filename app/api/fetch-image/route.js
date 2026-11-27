import { NextResponse } from 'next/server';
import { requireUser } from '../../../lib/server-auth.js';
import { limitCaller } from '../../../lib/api-handler.js';
import { fetchSafe } from '../../../lib/crawler.js';
import { validateUrl } from '../../../lib/validation.js';
import { safeErrorMessage, safeError } from '../../../lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST {url} -> raw image bytes (max 6 MB). Proxy lets the browser hash images without CORS issues. */
export async function POST(request) {
  try {
    const user = await requireUser(request);
    const limited = limitCaller(request, user);
    if (limited) return limited;
    const text = await request.text();
    if (text.length > 5000) throw safeError('Request too large', 413);
    const v = validateUrl(JSON.parse(text || '{}').url);
    if (!v.ok) throw safeError(v.error, 400);
    const res = await fetchSafe(v.url, { maxBytes: 6_000_000, timeoutMs: 12000, accept: 'image/*', imageOnly: true });
    if (res.status !== 200) throw safeError(`Image responded with HTTP ${res.status}`, 502);
    const type = String(res.headers['content-type']).split(';')[0];
    if (type.includes('svg')) throw safeError('SVG images are not supported', 415);
    return new NextResponse(res.body, { status: 200, headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  } catch (err) {
    const status = err?.safe && err.status ? err.status : 500;
    return NextResponse.json({ error: safeErrorMessage(err, 'Request failed') }, { status });
  }
}
