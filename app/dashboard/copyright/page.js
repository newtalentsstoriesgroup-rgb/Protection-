'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore, fmtDate } from '@/components/shared/ui.js';
import { listMatches } from '@/services/copyright-service.js';
import { scanNow, scanAllWebsites, runDueScans } from '@/services/scan-service.js';

export default function CopyrightPage() {
  const { user, search } = useAdmin();
  const [cls, setCls] = useState('');
  const [url, setUrl] = useState('');
  const list = useList(({ cursor }) => listMatches({ cursor, filters: cls ? [['classification', '==', cls]] : [] }), [cls]);
  const act = useAction();
  const q = search.trim().toLowerCase();
  const rows = list.items.filter((m) => !q || `${m.articleTitle} ${m.matchedUrl} ${m.domain}`.toLowerCase().includes(q));
  const done = () => list.reload();

  return (
    <>
      <PageHeader title="Copyright Monitoring" subtitle="Compare New Talents articles with registered websites and submitted URLs. Similarity is an investigation signal, not legal proof." />
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      {act.log.length > 0 && <div className="log">{act.log.join('\n')}</div>}
      <div className="card stack">
        <h2>Manual scan</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(() => scanNow({ type: 'url', targetId: url, targetLabel: url, user }), (r) => (r.duplicate ? 'A scan for this URL is already queued/running.' : r.ok ? `Done: ${r.matchesFound} match(es) at or above the report threshold.` : `Failed: ${r.error}`)).then(done); }}>
          <input style={{ flex: 1, minWidth: 220 }} placeholder="https://other-site.com/suspicious-article" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="External URL" required />
          <button className="btn" disabled={act.busy}>Compare URL</button>
        </form>
        <div className="row">
          <button className="btn ghost" disabled={act.busy} onClick={() => act.run((p) => scanAllWebsites({ user, onProgress: p }), (r) => `Scanned ${r.length} website(s).`).then(done)}>Scan all registered websites</button>
          <button className="btn ghost" disabled={act.busy} onClick={() => act.run((p) => runDueScans({ user, onProgress: p }), (r) => `${r.length} due scan(s) executed.`).then(done)}>Run due scans</button>
          <span className="muted">Single websites and single articles are scanned from their own pages. Detection is limited to registered sites, submitted URLs, and their sitemaps/RSS feeds.</span>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <select style={{ width: 220 }} value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classification filter">
          <option value="">All classifications</option><option value="very_high">Very high (90-100%)</option><option value="high">High (70-89%)</option><option value="moderate">Moderate (40-69%)</option><option value="low">Low (20-39%)</option>
        </select>
        <Link href="/dashboard/reports" className="btn ghost">Open reports</Link>
      </div>
      <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="No matches recorded yet." onRetry={list.reload} />
      {rows.length > 0 && (
        <Table rows={rows} columns={[
          { label: 'Original article', render: (m) => <span className="clip">{m.articleTitle}</span> },
          { label: 'Matching page', render: (m) => <a href={m.matchedUrl} target="_blank" rel="noopener noreferrer" className="clip" style={{ display: 'block' }}>{m.matchedUrl}</a> },
          { label: 'Text', render: (m) => <b>{m.textSimilarity}%</b> },
          { label: 'Title', render: (m) => `${m.titleSimilarity ?? '-'}%` },
          { label: 'Paragraphs', render: (m) => `${m.paragraphSimilarity ?? '-'}%` },
          { label: 'Class', render: (m) => <Badge value={m.classification} /> },
          { label: 'Status', render: (m) => <Badge value={m.status} /> },
          { label: 'Detected', render: (m) => fmtDate(m.detectedAt) },
        ]} />
      )}
      <LoadMore hasMore={list.hasMore} loading={list.loading} onClick={list.loadMore} />
    </>
  );
}
