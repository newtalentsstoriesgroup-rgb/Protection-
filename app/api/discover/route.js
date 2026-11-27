import { NextResponse } from 'next/server';
import { withAdmin } from '../../../lib/api-handler.js';
import { fetchText, robotsSitemaps } from '../../../lib/crawler.js';
import { findFeedLinks, parseSitemap, parseFeed } from '../../../lib/extractor.js';
import { validateUrl, clampInt } from '../../../lib/validation.js';
import { safeError } from '../../../lib/security.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60; // discovery fetches several files with polite delays

/**
 * POST {url, maxUrls?} -> {sitemaps, feeds, urls:[{loc,lastmod,title?,source}]}
 * Discovery is limited to what the site publishes (robots.txt sitemaps, /sitemap.xml, RSS/Atom).
 */
export const POST = withAdmin(async (body) => {
  const v = validateUrl(body.url);
  if (!v.ok) throw safeError(v.error, 400);
  const origin = new URL(v.url).origin;
  const maxUrls = clampInt(body.maxUrls, 1, 300, 100);
  const found = new Map();
  const sitemapsUsed = [];
  const feedsUsed = [];
  const add = (u, source) => {
    const val = validateUrl(u.loc);
    if (val.ok && new URL(val.url).origin === origin && !found.has(val.url)) found.set(val.url, { loc: val.url, lastmod: u.lastmod || null, title: u.title || '', source });
  };

  const sitemapQueue = new Set([...(body.sitemapUrls || []).slice(0, 5), ...(await robotsSitemaps(origin).catch(() => []))]);
  if (!sitemapQueue.size) { sitemapQueue.add(origin + '/sitemap.xml'); sitemapQueue.add(origin + '/sitemap_index.xml'); }
  let fetched = 0;
  for (const sm of sitemapQueue) {
    if (fetched >= 6 || found.size >= maxUrls * 3) break;
    try {
      fetched++;
      const r = await fetchText(sm, { maxBytes: 3_000_000, timeoutMs: 10000 });
      if (r.status !== 200) continue;
      sitemapsUsed.push(sm);
      const parsed = parseSitemap(r.text);
      parsed.urls.forEach((u) => add(u, 'sitemap'));
      // Follow child sitemaps (newest first), bounded.
      for (const child of parsed.sitemaps.sort((a, b) => String(b.lastmod).localeCompare(String(a.lastmod))).slice(0, 3)) {
        if (fetched >= 6) break;
        const cv = validateUrl(child.loc);
        if (!cv.ok || new URL(cv.url).origin !== origin) continue;
        try {
          fetched++;
          const cr = await fetchText(cv.url, { maxBytes: 3_000_000, timeoutMs: 10000 });
          if (cr.status === 200) { sitemapsUsed.push(cv.url); parseSitemap(cr.text).urls.forEach((u) => add(u, 'sitemap')); }
        } catch { /* skip failing child sitemap */ }
      }
    } catch { /* sitemap not available */ }
  }

  // RSS/Atom: homepage <link rel=alternate> plus common feed paths.
  const feedCandidates = new Set([origin + '/feed', origin + '/rss', origin + '/feed.xml', origin + '/rss.xml']);
  try {
    const home = await fetchText(origin + '/', { maxBytes: 1_500_000, timeoutMs: 10000 });
    if (home.status === 200) findFeedLinks(home.text, origin + '/').forEach((f) => feedCandidates.add(f));
  } catch { /* homepage unavailable */ }
  let feedTries = 0;
  for (const f of feedCandidates) {
    if (feedTries++ >= 5) break;
    const fv = validateUrl(f);
    if (!fv.ok || new URL(fv.url).origin !== origin) continue;
    try {
      const r = await fetchText(fv.url, { maxBytes: 1_500_000, timeoutMs: 8000 });
      if (r.status !== 200) continue;
      const items = parseFeed(r.text);
      if (items.length) { feedsUsed.push(fv.url); items.forEach((u) => add(u, 'feed')); }
    } catch { /* feed not available */ }
  }

  const urls = [...found.values()].sort((a, b) => String(b.lastmod).localeCompare(String(a.lastmod))).slice(0, maxUrls);
  return NextResponse.json({ sitemaps: sitemapsUsed, feeds: feedsUsed, urls, total: found.size });
});
