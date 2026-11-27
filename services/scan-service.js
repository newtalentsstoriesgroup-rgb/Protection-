// Firestore-based job tracking. Firestore does NOT run jobs: the dashboard (or a scheduled caller)
// claims and executes them. Duplicate prevention uses a deterministic job id + transaction.
import { db, doc, runTransaction, serverTimestamp, listPage, getById, patchDoc, createDoc, writeAdminLog } from '../firebase/firestore.js';
import { idFromString } from '../lib/fingerprint.js';
import { loadSettings } from './settings-service.js';
import { loadPreparedArticles, scanExternalUrl, scanArticleAgainstSources } from './copyright-service.js';
import { scanWebsite, listWebsites, getWebsite } from './website-service.js';
import { scanArticleImages } from './image-service.js';
import { notify } from './notification-service.js';

const STALE_MS = 30 * 60 * 1000; // a "running" job older than this is considered abandoned

/**
 * Queue a job. At most one pending/running job per (type,target): returns {duplicate:true} otherwise.
 * type: article | website | url | images
 */
export async function enqueueJob({ type, targetId, targetLabel = '', user }) {
  const dedupeKey = `${type}:${targetId}`;
  const jobId = 'job_' + (await idFromString(dedupeKey));
  const ref = doc(db, 'scanJobs', jobId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) {
      const j = snap.data();
      const started = j.startedAt?.toMillis?.() || j.createdAt?.toMillis?.() || 0;
      if ((j.status === 'pending' || j.status === 'running') && Date.now() - started < STALE_MS) return { jobId, duplicate: true };
    }
    tx.set(ref, {
      type, targetId, targetLabel, dedupeKey, status: 'pending', retryCount: 0, maxRetries: 2, error: null, createdBy: user?.email || '',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), startedAt: null, finishedAt: null,
    });
    return { jobId, duplicate: false };
  });
  if (user && !result.duplicate) await writeAdminLog(user, 'scan.enqueue', jobId, { type, targetLabel });
  return result;
}

/** Claim (pending/failed-with-retries-left -> running) atomically so two tabs cannot run the same job. */
async function claim(jobId) {
  const ref = doc(db, 'scanJobs', jobId);
  return runTransaction(db, async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists()) return null;
    const j = s.data();
    const retryable = j.status === 'failed' && j.retryCount < j.maxRetries;
    if (j.status !== 'pending' && !retryable) return null;
    tx.update(ref, { status: 'running', startedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return { id: jobId, ...j };
  });
}

async function execute(job, settings, onProgress) {
  switch (job.type) {
    case 'website': {
      const w = await getWebsite(job.targetId);
      if (!w) throw new Error('Website no longer exists');
      return scanWebsite(w, settings, { onProgress });
    }
    case 'article': {
      const r = await scanArticleAgainstSources(job.targetId, settings);
      return { pagesScanned: r.compared, matchesFound: r.matches.length, errors: [] };
    }
    case 'url': {
      const r = await scanExternalUrl(job.targetId, settings);
      return { pagesScanned: 1, matchesFound: r.matches.length, errors: [] };
    }
    case 'images': {
      const a = await getById('articles', job.targetId);
      if (!a) throw new Error('Article not found');
      const r = await scanArticleImages(a);
      return { pagesScanned: r.length, matchesFound: r.reduce((s, x) => s + x.matches.length, 0), errors: r.filter((x) => x.error).map((x) => `${x.url}: ${x.error}`) };
    }
    default: throw new Error('Unknown job type');
  }
}

/** Run one job to completion; records scanHistory and notifications. */
export async function runJob(jobId, { onProgress } = {}) {
  const job = await claim(jobId);
  if (!job) return { skipped: true };
  const t0 = Date.now();
  const settings = await loadSettings();
  try {
    const r = await execute(job, settings, onProgress);
    await patchDoc('scanJobs', jobId, { status: 'completed', finishedAt: serverTimestamp(), error: null, result: { pagesScanned: r.pagesScanned || 0, matchesFound: r.matchesFound || 0 } });
    await createDoc('scanHistory', {
      jobId, type: job.type, targetLabel: job.targetLabel || job.targetId, status: 'completed', pagesScanned: r.pagesScanned || 0, matchesFound: r.matchesFound || 0,
      durationMs: Date.now() - t0, errors: (r.errors || []).slice(0, 10), startedAt: new Date(t0).toISOString(),
    });
    return { ok: true, ...r };
  } catch (e) {
    const retryCount = (job.retryCount || 0) + 1;
    await patchDoc('scanJobs', jobId, { status: 'failed', retryCount, error: String(e.message).slice(0, 300), finishedAt: serverTimestamp() });
    await createDoc('scanHistory', {
      jobId, type: job.type, targetLabel: job.targetLabel || job.targetId, status: 'failed', pagesScanned: 0, matchesFound: 0,
      durationMs: Date.now() - t0, errors: [String(e.message).slice(0, 300)], startedAt: new Date(t0).toISOString(),
    });
    await notify({ type: 'scan_failed', title: 'Scan failed', message: `${job.targetLabel || job.targetId}: ${e.message}`.slice(0, 300), severity: 'warning', link: '/dashboard/history', relatedId: jobId });
    return { ok: false, error: e.message };
  }
}

/** Enqueue + run immediately (manual scanning). */
export async function scanNow(args, opts) {
  const q = await enqueueJob(args);
  if (q.duplicate) return { duplicate: true, jobId: q.jobId };
  return { jobId: q.jobId, ...(await runJob(q.jobId, opts)) };
}

/** Manual scan of every enabled website (sequential). */
export async function scanAllWebsites({ user, onProgress } = {}) {
  const { items } = await listWebsites({ filters: [['enabled', '==', true]], pageSize: 50 });
  const out = [];
  for (const w of items) out.push({ website: w.name, ...(await scanNow({ type: 'website', targetId: w.id, targetLabel: w.name, user }, { onProgress })) });
  return out;
}

/** Scheduled-scan entry point: run websites whose crawl interval elapsed, then retry failed jobs. */
export async function runDueScans({ user, onProgress } = {}) {
  const { items } = await listWebsites({ filters: [['enabled', '==', true]], pageSize: 50 });
  const ran = [];
  for (const w of items) {
    const last = w.lastScanAt?.toMillis?.() || 0;
    if (Date.now() - last >= (w.crawlIntervalMinutes || 1440) * 60000) ran.push({ website: w.name, ...(await scanNow({ type: 'website', targetId: w.id, targetLabel: w.name, user }, { onProgress })) });
  }
  const { items: failed } = await listPage('scanJobs', { filters: [['status', '==', 'failed']], order: ['createdAt', 'desc'], pageSize: 10 });
  for (const j of failed) if (j.retryCount < j.maxRetries) ran.push({ retry: j.targetLabel, ...(await runJob(j.id, { onProgress })) });
  return ran;
}

export const listJobs = (opts = {}) => listPage('scanJobs', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
export const listHistory = (opts = {}) => listPage('scanHistory', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
