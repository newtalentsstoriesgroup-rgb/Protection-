// Copyright Detection service: compares candidates against stored New Talents articles and persists
// externalSources, similarityMatches and copyrightReports (+ notifications).
import { getById, listPage, createDoc, patchDoc, writeAdminLog, serverTimestamp, setDoc, doc, db, getDocs, collection, query, limit, orderBy } from '../firebase/firestore.js';
import { apiJson } from './api-client.js';
import { prepareDocument, compareContent } from '../lib/copyright-engine.js';
import { buildCopyrightReport, domainOf } from '../lib/report-builder.js';
import { buildSourceInvestigation } from '../lib/source-detector.js';
import { idFromString, sha256Hex } from '../lib/fingerprint.js';
import { normalizeUrlForId, validateUrl } from '../lib/validation.js';
import { normalizeText } from '../lib/text-normalizer.js';
import { SITE_DOMAIN } from '../lib/constants.js';
import { stripUndefined } from '../lib/schema.js';
import { notify } from './notification-service.js';

/** Load stored articles (bounded) and prepare them once per scan. */
export async function loadPreparedArticles(settings, max = 300) {
  const snap = await getDocs(query(collection(db, 'articles'), orderBy('createdAt', 'desc'), limit(Math.min(max, 500))));
  const out = [];
  for (const d of snap.docs) {
    const a = { id: d.id, ...d.data() };
    if (a.status === 'archived') continue;
    out.push({ article: a, prepared: await prepareDocument({ title: a.title, content: a.content }, { shingleK: settings.shingleSize }) });
  }
  return out;
}

/** Upsert an external page record. Preserves firstDetectedAt. */
export async function upsertExternalSource(page, { websiteId = null, sitemapLastmod = null } = {}) {
  const canonical = page.canonicalUrl || page.url;
  const id = await idFromString(normalizeUrlForId(canonical));
  const existing = await getById('externalSources', id);
  const data = stripUndefined({
    url: page.url, canonicalUrl: canonical, urlHash: id, domain: domainOf(page.url), websiteId, title: page.title || '(untitled)',
    content: page.content.slice(0, 100000), contentHash: await sha256Hex(normalizeText(page.content)), author: page.author || null,
    claimedPublishedAt: page.claimedPublishedAt || null, claimedModifiedAt: page.claimedModifiedAt || null,
    httpLastModified: page.httpLastModified || null, sitemapLastmod, externalReferences: (page.externalReferences || []).slice(0, 50),
    images: (page.images || []).slice(0, 10), lastCheckedAt: serverTimestamp(),
  });
  if (existing) await patchDoc('externalSources', id, data);
  else await createDoc('externalSources', { ...data, firstDetectedAt: serverTimestamp() }, id);
  return { id, ...existing, ...data, isNew: !existing, firstDetectedAt: existing?.firstDetectedAt || new Date().toISOString() };
}

/**
 * Compare one external page with all prepared articles; persist matches >= reportThreshold.
 * Returns the list of stored matches.
 */
export async function checkPageAgainstArticles(page, prepared, settings, { websiteId = null, sitemapLastmod = null } = {}) {
  const host = domainOf(page.url);
  if (host === SITE_DOMAIN) return { source: null, matches: [] }; // never report our own site
  if (page.content.length < settings.minCandidateChars) return { source: null, matches: [], skipped: 'too short' };
  const source = await upsertExternalSource(page, { websiteId, sitemapLastmod });
  const cand = await prepareDocument({ title: page.title, content: page.content }, { shingleK: settings.shingleSize });
  const matches = [];
  for (const { article, prepared: orig } of prepared) {
    // Cheap pre-filter: skip pairs sharing almost no shingles before the full comparison.
    const result = await compareContent(orig, cand, { thresholds: settings.thresholds });
    if (result.textSimilarity < settings.reportThreshold && !result.exactMatch) continue;
    matches.push(await persistMatch({ article, source, result, settings }));
  }
  return { source, matches };
}

async function persistMatch({ article, source, result, settings }) {
  const matchId = `${article.id}_${source.id}`;
  const existing = await getById('similarityMatches', matchId);
  const investigation = buildSourceInvestigation({ original: article, match: source, result });
  const report = buildCopyrightReport({ article, candidate: source, result, investigation });
  const matchDoc = {
    articleId: article.id, articleTitle: article.title, externalSourceId: source.id, matchedUrl: source.url, matchedTitle: source.title, domain: source.domain,
    textSimilarity: result.textSimilarity, titleSimilarity: result.titleSimilarity, paragraphSimilarity: result.paragraphSimilarity, exactMatch: result.exactMatch,
    classification: result.classification, flags: result.flags, passageCount: result.passages.length, detectedAt: serverTimestamp(),
  };
  if (existing) {
    await patchDoc('similarityMatches', matchId, matchDoc);
    const { status, adminNotes, ...refresh } = report; // keep the admin's status and notes
    await patchDoc('copyrightReports', matchId, refresh);
    return { matchId, created: false, textSimilarity: result.textSimilarity };
  }
  await createDoc('similarityMatches', { ...matchDoc, status: 'open', firstDetectedAt: serverTimestamp() }, matchId);
  await createDoc('copyrightReports', { ...report, matchId, firstDetectedAt: serverTimestamp() }, matchId);
  if (result.textSimilarity >= settings.notifyThreshold) {
    await notify({ type: 'high_similarity', title: `High similarity (${result.textSimilarity}%)`, message: `"${article.title}" resembles ${source.url}`, severity: 'critical', link: '/dashboard/reports', relatedId: matchId });
  }
  await notify({ type: 'report_generated', title: 'New investigation report', message: `${source.domain}: ${result.textSimilarity}% similarity with "${article.title}"`, severity: 'warning', link: '/dashboard/reports', relatedId: matchId });
  return { matchId, created: true, textSimilarity: result.textSimilarity };
}

/** Manually compare one external URL. */
export async function scanExternalUrl(url, settings, { user, prepared, websiteId } = {}) {
  const v = validateUrl(url);
  if (!v.ok) throw new Error(v.error);
  const page = await apiJson('/api/fetch-article', { url: v.url, selectors: settings.selectors });
  const arts = prepared || (await loadPreparedArticles(settings));
  const res = await checkPageAgainstArticles(page, arts, settings, { websiteId });
  if (res.source?.isNew) await notify({ type: 'external_article', title: 'New external article discovered', message: res.source.url, link: '/dashboard/sources', relatedId: res.source.id });
  if (user) await writeAdminLog(user, 'scan.url', v.url, { matches: res.matches.length });
  return { page, ...res };
}

/** Re-compare one article against already-stored external sources (bounded). */
export async function scanArticleAgainstSources(articleId, settings, { maxSources = 300 } = {}) {
  const article = await getById('articles', articleId);
  if (!article) throw new Error('Article not found');
  const orig = await prepareDocument({ title: article.title, content: article.content }, { shingleK: settings.shingleSize });
  const snap = await getDocs(query(collection(db, 'externalSources'), orderBy('createdAt', 'desc'), limit(maxSources)));
  let compared = 0; const matches = [];
  for (const d of snap.docs) {
    const source = { id: d.id, ...d.data() };
    if (!source.content) continue;
    compared++;
    const result = await compareContent(orig, { title: source.title, content: source.content }, { thresholds: settings.thresholds });
    if (result.textSimilarity >= settings.reportThreshold || result.exactMatch) matches.push(await persistMatch({ article, source, result, settings }));
  }
  return { compared, matches };
}

export const listMatches = (opts = {}) => listPage('similarityMatches', { order: ['textSimilarity', 'desc'], pageSize: 20, ...opts });
export const listExternalSources = (opts = {}) => listPage('externalSources', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
