// External Website Monitoring Engine: registered websites only (no claim of searching the whole internet).
import { listPage, getById, createDoc, patchDoc, removeDoc, writeAdminLog, serverTimestamp } from '../firebase/firestore.js';
import { apiJson } from './api-client.js';
import { validateUrl, sanitizeText, clampInt } from '../lib/validation.js';
import { domainOf } from '../lib/report-builder.js';
import { loadPreparedArticles, checkPageAgainstArticles } from './copyright-service.js';
import { notify } from './notification-service.js';

export const listWebsites = (opts = {}) => listPage('monitoredWebsites', { order: ['createdAt', 'desc'], pageSize: 50, ...opts });
export const getWebsite = (id) => getById('monitoredWebsites', id);

export async function addWebsite(user, { name, baseUrl, crawlIntervalMinutes = 1440, maxPages = 20, selectors = {} }) {
  const v = validateUrl(baseUrl);
  if (!v.ok) throw new Error(v.error);
  const u = new URL(v.url);
  const id = await createDoc('monitoredWebsites', {
    name: sanitizeText(name, 100) || u.hostname, baseUrl: u.origin, domain: domainOf(u.origin), enabled: true,
    crawlIntervalMinutes: clampInt(crawlIntervalMinutes, 15, 10080, 1440), maxPages: clampInt(maxPages, 1, 100, 20),
    status: 'unknown', selectors, lastScanAt: null, lastStatusCode: null, sitemapUrls: [], feedUrls: [],
  });
  await writeAdminLog(user, 'website.add', id, { baseUrl: u.origin });
  return id;
}

export const updateWebsite = async (user, id, patch) => { await patchDoc('monitoredWebsites', id, patch); await writeAdminLog(user, 'website.update', id, patch); };
export const deleteWebsite = async (user, id) => { await removeDoc('monitoredWebsites', id); await writeAdminLog(user, 'website.delete', id); };

/** Availability probe; notifies when a site becomes unavailable. */
export async function checkWebsiteStatus(website) {
  const r = await apiJson('/api/check-site', { url: website.baseUrl });
  const status = r.available ? 'ok' : 'unavailable';
  await patchDoc('monitoredWebsites', website.id, { status, lastStatusCode: r.status, lastCheckedAt: serverTimestamp() });
  if (!r.available && website.status !== 'unavailable') {
    await notify({ type: 'website_unavailable', title: 'Monitored website unavailable', message: `${website.name} (${website.baseUrl})`, severity: 'warning', link: '/dashboard/websites', relatedId: website.id });
  }
  return r;
}

/**
 * Crawl a registered website through its sitemaps/feeds and compare each page with New Talents articles.
 * Returns {pagesScanned, matchesFound, errors}. The server enforces robots.txt, delays and SSRF rules.
 */
export async function scanWebsite(website, settings, { onProgress, prepared } = {}) {
  const status = await checkWebsiteStatus(website);
  if (!status.available) throw new Error(`${website.name} is unavailable (HTTP ${status.status || 'no response'})`);
  onProgress?.('Discovering URLs');
  const disc = await apiJson('/api/discover', { url: website.baseUrl, sitemapUrls: website.sitemapUrls || [], maxUrls: Math.max(website.maxPages * 2, 20) });
  await patchDoc('monitoredWebsites', website.id, { sitemapUrls: disc.sitemaps.slice(0, 10), feedUrls: disc.feeds.slice(0, 10) });
  const arts = prepared || (await loadPreparedArticles(settings));
  const result = { discovered: disc.total, pagesScanned: 0, matchesFound: 0, newSources: 0, errors: [] };
  for (const u of disc.urls.slice(0, website.maxPages)) {
    try {
      onProgress?.(`Scanning ${u.loc}`);
      const page = await apiJson('/api/fetch-article', { url: u.loc, selectors: { ...settings.selectors, ...(website.selectors || {}) } });
      const r = await checkPageAgainstArticles(page, arts, settings, { websiteId: website.id, sitemapLastmod: u.lastmod });
      result.pagesScanned++;
      result.matchesFound += r.matches.length;
      if (r.source?.isNew) {
        result.newSources++;
        await notify({ type: 'external_article', title: 'New external article discovered', message: `${website.name}: ${r.source.title}`, link: '/dashboard/sources', relatedId: r.source.id });
      }
    } catch (e) {
      if (result.errors.length < 10) result.errors.push(`${u.loc}: ${e.message}`);
    }
  }
  await patchDoc('monitoredWebsites', website.id, { lastScanAt: serverTimestamp(), status: 'ok' });
  return result;
}
