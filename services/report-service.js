import { listPage, getById, patchDoc, writeAdminLog } from '../firebase/firestore.js';
import { toCsv, REPORT_COLUMNS } from '../lib/csv.js';
import { REPORT_STATUSES } from '../lib/constants.js';

export const listReports = (opts = {}) => listPage('copyrightReports', { order: ['createdAt', 'desc'], pageSize: 20, ...opts });
export const getReport = (id) => getById('copyrightReports', id);

/** Update status and notes on the report and its match (keeps both in sync). */
export async function updateReport(user, id, { status, adminNotes }) {
  if (status && !REPORT_STATUSES.includes(status)) throw new Error('Invalid status');
  const patch = {};
  if (status) patch.status = status;
  if (typeof adminNotes === 'string') patch.adminNotes = adminNotes.slice(0, 5000);
  patch.reviewedBy = user.email || user.uid;
  await patchDoc('copyrightReports', id, patch);
  if (status) await patchDoc('similarityMatches', id, { status }).catch(() => {});
  await writeAdminLog(user, 'report.update', id, { status });
}

const fmt = (v) => (v?.toDate ? v.toDate().toISOString() : v || '');

/** Build a CSV string for the given report rows (formula-injection safe). */
export function reportsToCsv(rows) {
  return toCsv(rows.map((r) => ({ ...r, firstDetectedAt: fmt(r.firstDetectedAt) })), REPORT_COLUMNS);
}

export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
