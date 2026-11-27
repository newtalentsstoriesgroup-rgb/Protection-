// CSV export with spreadsheet-formula-injection protection.

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'object' ? (typeof v.toDate === 'function' ? v.toDate().toISOString() : JSON.stringify(v)) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralize formulas
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** rows: array of objects; columns: [{key,label,get?}] */
export function toCsv(rows, columns) {
  const header = columns.map((c) => cell(c.label)).join(',');
  const lines = rows.map((r) => columns.map((c) => cell(c.get ? c.get(r) : r[c.key])).join(','));
  return '﻿' + [header, ...lines].join('\r\n');
}

export const REPORT_COLUMNS = [
  { key: 'id', label: 'Report ID' },
  { key: 'articleTitle', label: 'Original article' },
  { key: 'articleUrl', label: 'Original URL' },
  { key: 'matchedTitle', label: 'Matching title' },
  { key: 'matchedUrl', label: 'Matching URL' },
  { key: 'domain', label: 'Website' },
  { key: 'textSimilarity', label: 'Text similarity %' },
  { key: 'titleSimilarity', label: 'Title similarity %' },
  { key: 'paragraphSimilarity', label: 'Paragraph similarity %' },
  { key: 'classification', label: 'Classification' },
  { key: 'exactMatch', label: 'Exact match' },
  { key: 'articlePublishedAt', label: 'Original claimed publication date' },
  { key: 'matchedPublishedAt', label: 'Match claimed publication date' },
  { key: 'firstDetectedAt', label: 'First detected' },
  { key: 'status', label: 'Status' },
  { key: 'adminNotes', label: 'Notes' },
];
