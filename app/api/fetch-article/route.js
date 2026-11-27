import { NextResponse } from 'next/server';
import { withAdmin } from '../../../lib/api-handler.js';
import { fetchText } from '../../../lib/crawler.js';
import { extractArticle } from '../../../lib/extractor.js';
import { validateUrl, validateSelector } from '../../../lib/validation.js';
import { safeError } from '../../../lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST {url, selectors?} -> extracted article + HTTP evidence. */
export const POST = withAdmin(async (body) => {
  const v = validateUrl(body.url);
  if (!v.ok) throw safeError(v.error, 400);
  const selectors = {};
  for (const k of ['content', 'title']) {
    if (body.selectors?.[k]) {
      if (!validateSelector(body.selectors[k])) throw safeError(`Invalid ${k} selector`, 400);
      selectors[k] = body.selectors[k];
    }
  }
  const res = await fetchText(v.url, { maxBytes: 2_500_000, timeoutMs: 12000 });
  if (res.status !== 200) throw safeError(`The page responded with HTTP ${res.status}`, 502);
  const article = extractArticle(res.text, res.finalUrl, selectors);
  return NextResponse.json({
    ...article,
    url: res.finalUrl,
    requestedUrl: v.url,
    httpStatus: res.status,
    httpLastModified: res.headers['last-modified'] ? new Date(res.headers['last-modified']).toISOString() : null,
    fetchedAt: new Date().toISOString(),
  });
});
