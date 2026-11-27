// Firebase Storage helper (optional). Used for evidence snapshots (HTML/text) attached to reports.
// Storage rules must restrict access to administrators (see README).
import { getStorage, ref, uploadString, getDownloadURL } from 'firebase/storage';
import { app } from './config.js';

export const storage = getStorage(app);

/** Upload a small text evidence snapshot (max 500 KB) and return its download URL. */
export async function saveEvidenceSnapshot(reportId, name, text) {
  if (typeof text !== 'string' || text.length > 500_000) throw new Error('Evidence snapshot too large');
  const safe = name.replace(/[^\w.-]/g, '_').slice(0, 80);
  const r = ref(storage, `evidence/${reportId}/${Date.now()}-${safe}`);
  await uploadString(r, text, 'raw', { contentType: 'text/plain; charset=utf-8' });
  return getDownloadURL(r);
}
