'use client';
import { useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore, Modal, fmtDate } from '@/components/shared/ui.js';
import { listReports, updateReport, reportsToCsv, downloadText } from '@/services/report-service.js';
import { REPORT_STATUSES } from '@/lib/constants.js';

export default function ReportsPage() {
  const { user, search } = useAdmin();
  const [status, setStatus] = useState('');
  const list = useList(({ cursor }) => listReports({ cursor, filters: status ? [['status', '==', status]] : [] }), [status]);
  const [sel, setSel] = useState(null);
  const [notes, setNotes] = useState('');
  const act = useAction();
  const q = search.trim().toLowerCase();
  const rows = list.items.filter((r) => !q || `${r.articleTitle} ${r.matchedUrl} ${r.domain} ${r.matchedTitle}`.toLowerCase().includes(q));

  const open = (r) => { setSel(r); setNotes(r.adminNotes || ''); };
  const save = (next) => act.run(() => updateReport(user, sel.id, { status: next, adminNotes: notes }), 'Report updated.').then(() => { setSel(null); list.reload(); });
  const inv = sel?.sourceInvestigation;

  return (
    <>
      <PageHeader title="Copyright Reports" subtitle="Each report is an investigation signal with evidence. It is not legal proof of infringement.">
        <select style={{ width: 170 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter"><option value="">All statuses</option>{REPORT_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
        <button className="btn" disabled={!rows.length} onClick={() => downloadText(`copyright-reports-${new Date().toISOString().slice(0, 10)}.csv`, reportsToCsv(rows))}>Export CSV ({rows.length})</button>
      </PageHeader>
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="No reports match." onRetry={list.reload} />
      {rows.length > 0 && (
        <Table rows={rows} onRowClick={open} columns={[
          { label: 'Original', render: (r) => <span className="clip">{r.articleTitle}</span> },
          { label: 'Website', key: 'domain' },
          { label: 'Similarity', render: (r) => <><b>{r.textSimilarity}%</b> <Badge value={r.classification} /></> },
          { label: 'Status', render: (r) => <Badge value={r.status} /> },
          { label: 'First detected', render: (r) => fmtDate(r.firstDetectedAt) },
        ]} />
      )}
      <LoadMore hasMore={list.hasMore} loading={list.loading} onClick={list.loadMore} />

      {sel && (
        <Modal title="Copyright report" onClose={() => setSel(null)}>
          <div className="stack">
            <div className="two">
              <div><b>Original (New Talents)</b><br />{sel.articleTitle}<br /><a href={sel.articleUrl} target="_blank" rel="noopener noreferrer">{sel.articleUrl}</a><br /><span className="muted">Claimed date: {fmtDate(sel.articlePublishedAt)}</span></div>
              <div><b>Potential match</b><br />{sel.matchedTitle}<br /><a href={sel.matchedUrl} target="_blank" rel="noopener noreferrer">{sel.matchedUrl}</a><br /><span className="muted">Claimed date: {fmtDate(sel.matchedPublishedAt)} · Site: {sel.domain}</span></div>
            </div>
            <div className="row"><Badge value={sel.classification} /><b>Text {sel.textSimilarity}%</b><span>Title {sel.titleSimilarity}%</span><span>Paragraphs {sel.paragraphSimilarity}%</span>{sel.exactMatch && <Badge value="high">Exact match</Badge>}<span className="muted">First detected {fmtDate(sel.firstDetectedAt)}</span></div>
            <div className="row">{Object.entries(sel.flags || {}).filter(([, v]) => v).map(([k]) => <Badge key={k} value="info">{k}</Badge>)}</div>
            <h3>Matching passages</h3>
            {(sel.passages || []).length === 0 && <p className="muted">No paragraph-level passages recorded.</p>}
            {(sel.passages || []).slice(0, 6).map((p, i) => (
              <div key={i}><span className="muted">Paragraph score {Math.round(p.score * 100)}%</span><div className="passage">{p.originalText}</div><div className="passage" style={{ borderColor: 'var(--teal)' }}>{p.candidateText}</div></div>
            ))}
            {inv && (<><h3>Source investigation</h3><ul>{(inv.notes || []).map((n, i) => <li key={i}>{n}</li>)}</ul><p className="muted">{inv.conclusion}</p></>)}
            <div className="mono muted" style={{ wordBreak: 'break-all' }}>Evidence: orig {sel.evidence?.contentHashOriginal?.slice(0, 16)} · match {sel.evidence?.contentHashMatch?.slice(0, 16)}</div>
            <label>Investigation notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} /></label>
            <div className="row">
              <button className="btn sm ghost" disabled={act.busy} onClick={() => save(undefined)}>Save notes</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => save('investigating')}>Investigating</button>
              <button className="btn sm" disabled={act.busy} onClick={() => save('resolved')}>Mark resolved</button>
              <button className="btn sm danger" disabled={act.busy} onClick={() => save('false_positive')}>False positive</button>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>{sel.evidence?.disclaimer}</p>
          </div>
        </Modal>
      )}
    </>
  );
}
