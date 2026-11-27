// Article Management Engine: registration, de-duplication, version tracking, sync.
import { db, doc, runTransaction, serverTimestamp, listPage, getById, patchDoc, writeAdminLog } from '../firebase/firestore.js';
import { apiJson } from './api-client.js';
import { validateUrl, normalizeUrlForId } from '../lib/validation.js';
import { idFromString, buildContentFingerprint, sha256Hex } from '../lib/fingerprint.js';
import { normalizeText, cleanDisplayText } from '../lib/text-normalizer.js';
import { validateDocument, stripUndefined } from '../lib/schema.js';
import { SITE_URL, SITE_DOMAIN } from '../lib/constants.js';
import { screenArticle } from './moderation-service.js';
import { notify } from './notification-service.js';

const MAX_CONTENT = 150000;

export const listArticles = (opts = {}) => listPage('articles', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
export const getArticle = (id) => getById('articles', id);

/** Fetch + extract a page on the server, then save it. */
export async function registerArticleByUrl(url, { selectors, source = 'manual', user, moderate = true } = {}) {
  const v = validateUrl(url);
  if (!v.ok) throw new Error(v.error);
  const host = new URL(v.url).hostname.replace(/^www\./, '');
  if (host !== SITE_DOMAIN) throw new Error(`Only ${SITE_DOMAIN} articles can be registered as New Talents articles.`);
  const extracted = await apiJson('/api/fetch-article', { url: v.url, selectors });
  if (extracted.content.length < 200) throw new Error('Very little text was extracted. Adjust the selectors in Settings or use manual import.');
  const res = await saveArticle({ ...extracted, source }, { moderate });
  if (user) await writeAdminLog(user, 'article.register', res.articleId, { url: v.url, created: res.created, changed: res.changed });
  return res;
}

/** Manual import fallback when extraction fails. */
export async function importArticleManually({ url, title, content, author, publishedAt, category }, user) {
  const v = validateUrl(url);
  if (!v.ok) throw new Error(v.error);
  if (!title?.trim() || (content || '').trim().length < 100) throw new Error('Title and at least 100 characters of content are required.');
  const iso = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt).toISOString() : null;
  const res = await saveArticle({ url: v.url, canonicalUrl: v.url, title: title.trim(), content, author: author || null, claimedPublishedAt: iso, category: category || null, source: 'import', images: [] });
  if (user) await writeAdminLog(user, 'article.import', res.articleId, { url: v.url });
  return res;
}

/**
 * Upsert an extracted article in a transaction. Duplicate prevention: the document id is a hash of
 * the normalized canonical URL. A changed title/content creates a new articleVersions record.
 */
export async function saveArticle(ex, { moderate = true } = {}) {
  const canonicalUrl = ex.canonicalUrl || ex.url;
  const articleId = await idFromString(normalizeUrlForId(canonicalUrl));
  const content = cleanDisplayText(ex.content, MAX_CONTENT);
  const fp = await buildContentFingerprint(content);
  const titleHash = await sha256Hex(normalizeText(ex.title || ''));
  const aRef = doc(db, 'articles', articleId);
  const fRef = doc(db, 'articleFingerprints', articleId);

  const outcome = await runTransaction(db, async (tx) => {
    const snap = await tx.get(aRef);
    const base = {
      url: ex.url, canonicalUrl, title: ex.title || '(untitled)', content, contentHash: fp.sha256, titleHash,
      author: ex.author || null, claimedPublishedAt: ex.claimedPublishedAt || null, claimedModifiedAt: ex.claimedModifiedAt || null,
      featuredImage: ex.featuredImage || null, images: (ex.images || []).slice(0, 10), category: ex.category || null,
      externalReferences: (ex.externalReferences || []).slice(0, 50), extractionConfidence: ex.extractionConfidence ?? null,
    };
    const fpDoc = { articleId, sha256: fp.sha256, titleSha256: titleHash, tokenCount: fp.tokenCount, shingleK: fp.shingleK, minhash: fp.minhash };
    if (!snap.exists()) {
      const data = stripUndefined({
        ...base, urlHash: articleId, versionCount: 1, status: 'active', source: ex.source || 'manual', moderationStatus: 'unscreened',
        firstSeenAt: serverTimestamp(), lastSyncedAt: serverTimestamp(), lastChangedAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      const errs = validateDocument('articles', data);
      if (errs.length) throw new Error(errs.join('; '));
      tx.set(aRef, data);
      tx.set(doc(db, 'articleVersions', `${articleId}_1`), { articleId, version: 1, title: base.title, contentHash: fp.sha256, content, createdAt: serverTimestamp() });
      tx.set(fRef, { ...fpDoc, createdAt: serverTimestamp() });
      return { articleId, created: true, changed: false };
    }
    const cur = snap.data();
    if (cur.contentHash === fp.sha256 && cur.title === base.title) {
      tx.update(aRef, { lastSyncedAt: serverTimestamp(), claimedModifiedAt: base.claimedModifiedAt, updatedAt: serverTimestamp() });
      return { articleId, created: false, changed: false };
    }
    const version = (cur.versionCount || 1) + 1;
    tx.update(aRef, stripUndefined({ ...base, versionCount: version, lastSyncedAt: serverTimestamp(), lastChangedAt: serverTimestamp(), updatedAt: serverTimestamp(), moderationStatus: 'unscreened' }));
    tx.set(doc(db, 'articleVersions', `${articleId}_${version}`), { articleId, version, title: base.title, contentHash: fp.sha256, content, createdAt: serverTimestamp() });
    tx.set(fRef, { ...fpDoc, createdAt: serverTimestamp() });
    return { articleId, created: false, changed: true, version };
  });

  if (moderate && (outcome.created || outcome.changed)) {
    try { await screenArticle({ id: articleId, title: ex.title, content, url: ex.url }); } catch { /* screening is best-effort */ }
  }
  return outcome;
}

/** Discover article URLs via sitemap/RSS and register those not yet stored. */
export async function syncFromSite({ max = 20, selectors, user, onProgress } = {}) {
  const disc = await apiJson('/api/discover', { url: SITE_URL, maxUrls: 200 });
  const summary = { discovered: disc.total, created: 0, changed: 0, unchanged: 0, failed: 0, errors: [], sitemaps: disc.sitemaps, feeds: disc.feeds };
  const candidates = disc.urls.filter((u) => /\/[^/]+\/[^/]+|-/.test(new URL(u.loc).pathname) && new URL(u.loc).pathname.length > 8);
  for (const u of candidates.slice(0, max)) {
    try {
      onProgress?.(`Syncing ${u.loc}`);
      const r = await registerArticleByUrl(u.loc, { selectors, source: 'sync' });
      if (r.created) summary.created++; else if (r.changed) summary.changed++; else summary.unchanged++;
    } catch (e) { summary.failed++; if (summary.errors.length < 5) summary.errors.push(`${u.loc}: ${e.message}`); }
  }
  if (user) await writeAdminLog(user, 'article.sync', SITE_URL, { created: summary.created, changed: summary.changed });
  if (summary.created) await notify({ type: 'article_sync', title: 'New articles synchronized', message: `${summary.created} new article(s) added from ${SITE_DOMAIN}.`, link: '/dashboard/articles' });
  return summary;
}

export const setArticleStatus = (id, status) => patchDoc('articles', id, { status });
