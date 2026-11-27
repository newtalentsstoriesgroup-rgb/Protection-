// Image Copyright Detection (browser side): fetch bytes via our SSRF-safe proxy, decode with canvas,
// compute aHash/dHash + SHA-256, store fingerprints and compare. Reliable for exact/resized/
// recompressed/slightly edited images; not for heavy crops or edits.
import { getById, createDoc, patchDoc, listPage, getDocs, collection, db, query, where, limit, orderBy } from '../firebase/firestore.js';
import { apiBlob, apiJson } from './api-client.js';
import { averageHash, differenceHash, compareImageFingerprints, MATCH_CLASSES } from '../lib/image-engine.js';
import { sha256Bytes, idFromString } from '../lib/fingerprint.js';
import { validateUrl, normalizeUrlForId } from '../lib/validation.js';
import { notify } from './notification-service.js';

async function decodeToRgba(blob, size = 64) {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bmp, 0, 0, size, size);
  const out = { width: bmp.width, height: bmp.height, data: ctx.getImageData(0, 0, size, size).data, size };
  bmp.close?.();
  return out;
}

/** Fetch, hash and store one image. owner: 'newtalents' | 'external'. */
export async function registerImage(url, { owner, articleId = null, sourceId = null } = {}) {
  const v = validateUrl(url);
  if (!v.ok) throw new Error(v.error);
  const id = await idFromString(normalizeUrlForId(v.url));
  const existing = await getById('imageFingerprints', id);
  if (existing) return existing;
  const blob = await apiBlob('/api/fetch-image', { url: v.url });
  const bytes = await blob.arrayBuffer();
  const px = await decodeToRgba(blob);
  const doc = {
    url: v.url, urlHash: id, owner, articleId, sourceId, byteSha256: await sha256Bytes(bytes),
    aHash: averageHash(px.data, px.size, px.size), dHash: differenceHash(px.data, px.size, px.size),
    width: px.width, height: px.height, bytes: bytes.byteLength, contentType: blob.type, firstSeenAt: new Date().toISOString(),
  };
  await createDoc('imageFingerprints', doc, id);
  return { id, ...doc };
}

/** Compare an image with stored fingerprints of the opposite owner and persist matches. */
export async function compareImage(img, { maxCompare = 500 } = {}) {
  const other = img.owner === 'newtalents' ? 'external' : 'newtalents';
  const snap = await getDocs(query(collection(db, 'imageFingerprints'), where('owner', '==', other), orderBy('createdAt', 'desc'), limit(maxCompare)));
  const found = [];
  for (const d of snap.docs) {
    const o = { id: d.id, ...d.data() };
    const r = compareImageFingerprints(img, o);
    if (!MATCH_CLASSES.includes(r.classification)) continue;
    const nt = img.owner === 'newtalents' ? img : o;
    const ext = img.owner === 'newtalents' ? o : img;
    const matchId = `${nt.id}_${ext.id}`;
    if (!(await getById('imageMatches', matchId))) {
      await createDoc('imageMatches', { imageId: nt.id, otherImageId: ext.id, imageUrl: nt.url, otherUrl: ext.url, articleId: nt.articleId || null, ...r, status: 'open' }, matchId);
      if (r.classification !== 'similar') await notify({ type: 'image_match', title: `Image match: ${r.classification.replace(/_/g, ' ')}`, message: ext.url, severity: 'warning', link: '/dashboard/images', relatedId: matchId });
    }
    found.push({ matchId, ...r, url: ext.url, ntUrl: nt.url });
  }
  return found;
}

/** Register all images of an external page (manually submitted URL) and compare with New Talents images. */
export async function scanPageImages(pageUrl, selectors) {
  const page = await apiJson('/api/fetch-article', { url: pageUrl, selectors });
  const results = [];
  for (const u of (page.images || []).slice(0, 8)) {
    try { const img = await registerImage(u, { owner: 'external' }); results.push({ url: u, matches: await compareImage(img) }); }
    catch (e) { results.push({ url: u, error: e.message, matches: [] }); }
  }
  return results;
}

/** Register images of a New Talents article, then compare each with external fingerprints. */
export async function scanArticleImages(article) {
  const urls = [...new Set([article.featuredImage, ...(article.images || [])].filter(Boolean))].slice(0, 8);
  const results = [];
  for (const u of urls) {
    try { const img = await registerImage(u, { owner: 'newtalents', articleId: article.id }); results.push({ url: u, matches: await compareImage(img) }); }
    catch (e) { results.push({ url: u, error: e.message, matches: [] }); }
  }
  return results;
}

export const listImageMatches = (opts = {}) => listPage('imageMatches', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
export const listImages = (opts = {}) => listPage('imageFingerprints', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
export const setImageMatchStatus = (id, status) => patchDoc('imageMatches', id, { status });
