// Content Moderation Engine service: rule storage, screening, human review workflow.
import { listPage, getById, patchDoc, createDoc, removeDoc, getDocs, collection, db, query, limit, commitBatch, writeAdminLog, setDoc, doc, serverTimestamp } from '../firebase/firestore.js';
import { screenText, DEFAULT_RULES, validateRule } from '../lib/moderation-engine.js';
import { stripUndefined } from '../lib/schema.js';
import { notify } from './notification-service.js';

/** Load rules from Firestore; falls back to defaults if none stored. */
export async function loadRules() {
  const snap = await getDocs(query(collection(db, 'moderationRules'), limit(200)));
  const rules = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  return rules.length ? rules : DEFAULT_RULES;
}

export async function seedDefaultRules(user) {
  await commitBatch(DEFAULT_RULES.map((r) => ({ type: 'set', col: 'moderationRules', id: r.id, data: { ...r, combo: JSON.stringify(r.combo || []) } })));
  await writeAdminLog(user, 'moderation.seedRules');
}

/** Firestore cannot store nested arrays, so `combo` is stored as a JSON string. */
export function hydrateRule(r) {
  let combo = r.combo;
  if (typeof combo === 'string') { try { combo = JSON.parse(combo); } catch { combo = []; } }
  return { ...r, combo: combo || [] };
}

export async function saveRule(user, rule) {
  const errors = validateRule(rule);
  if (errors.length) throw new Error(errors.join('; '));
  await setDoc(doc(db, 'moderationRules', rule.id), stripUndefined({ ...rule, combo: JSON.stringify(rule.combo || []), createdAt: rule.createdAt || serverTimestamp(), updatedAt: serverTimestamp() }));
  await writeAdminLog(user, 'moderation.saveRule', rule.id);
}
export const deleteRule = async (user, id) => { await removeDoc('moderationRules', id); await writeAdminLog(user, 'moderation.deleteRule', id); };

/**
 * Screen an article with the local rules. Flagged content is queued for HUMAN review;
 * nothing is deleted or blocked automatically. Reviewed items are not overwritten by re-screening.
 */
export async function screenArticle(article, { rules } = {}) {
  const active = (rules || (await loadRules())).map(hydrateRule);
  const result = screenText(article.content, { title: article.title, rules: active });
  const id = `article_${article.id}`;
  const existing = await getById('moderationReports', id);
  const base = { moderationStatus: result.flagged ? 'flagged' : 'clear' };
  await patchDoc('articles', article.id, base);
  if (!result.flagged) return { ...result, reportId: null };
  if (existing && existing.status !== 'needs_review') return { ...result, reportId: id, kept: true };
  const data = {
    targetType: 'article', targetId: article.id, title: article.title || '', url: article.url || '', riskScore: result.riskScore, severity: result.severity,
    categories: Object.entries(result.categories).map(([name, v]) => ({ name, score: v.score, severity: v.severity, hits: v.hits })),
    hits: result.hits.slice(0, 20), contextNotes: result.contextNotes, method: result.method, status: 'needs_review', editorNotes: existing?.editorNotes || '',
  };
  if (existing) await patchDoc('moderationReports', id, data); else await createDoc('moderationReports', data, id);
  if (!existing && result.riskScore >= 40) await notify({ type: 'content_flagged', title: 'Content flagged for review', message: `${article.title} (risk ${result.riskScore})`, severity: result.severity === 'high' ? 'critical' : 'warning', link: '/dashboard/moderation', relatedId: id });
  return { ...result, reportId: id };
}

export const listModerationReports = (opts = {}) => listPage('moderationReports', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });

export async function reviewReport(user, id, { status, editorNotes }) {
  await patchDoc('moderationReports', id, stripUndefined({ status, editorNotes, reviewedBy: user.email, reviewedAt: serverTimestamp() }));
  const r = await getById('moderationReports', id);
  if (r?.targetType === 'article') await patchDoc('articles', r.targetId, { moderationStatus: status === 'approved' || status === 'false_positive' ? 'approved' : status === 'rejected' ? 'rejected' : 'flagged' });
  await writeAdminLog(user, 'moderation.review', id, { status });
}
