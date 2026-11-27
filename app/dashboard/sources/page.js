'use client';
import { useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Badge, Table, ListState, LoadMore, fmtDate } from '@/components/shared/ui.js';
import { listReports } from '@/services/report-service.js';
import { listExternalSources } from '@/services/copyright-service.js';

function DateRow({ label, s }) {
  return (
    <tr><td><b>{label}</b></td><td>{s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.domain || s.url}</a> : '-'}</td>
      <td>{fmtDate(s.claimedPublishedAt)}</td><td>{s.verifiedPublishedAt ? <Badge value="ok">{fmtDate(s.verifiedPublishedAt)}</Badge> : <Badge value="warning">not corroborated</Badge>}</td>
      <td>{fmtDate(s.firstDetectedAt)}</td><td>{s.author || '-'}</td></tr>
  );
}

export default function SourcesPage() {
  const { search } = useAdmin();
  const reports = useList(({ cursor }) => listReports({ cursor }), []);
  const sources = useList(({ cursor }) => listExternalSources({ cursor }), []);
  const [sel, setSel] = useState(null);
  const q = search.trim().toLowerCase();
  const rrows = reports.items.filter((r) => !q || `${r.articleTitle} ${r.domain}`.toLowerCase().includes(q));
  const inv = sel?.sourceInvestigation;

  return (
    <>
      <PageHeader title="Source Investigation" subtitle="Claimed dates, corroborated dates and first-detection times are kept separate. The earliest site is never assumed to be the original author." />
      <div className="two">
        <div>
          <h2 style={{ marginBottom: 8 }}>Pick a report</h2>
          <ListState loading={reports.loading} error={reports.error} empty={!rrows.length} count={rrows.length} emptyText="No reports yet." onRetry={reports.reload} />
          {rrows.length > 0 && <Table rows={rrows} onRowClick={setSel} columns={[{ label: 'Article', render: (r) => <span className="clip">{r.articleTitle}</span> }, { label: 'Site', key: 'domain' }, { label: '%', render: (r) => r.textSimilarity }]} />}
          <LoadMore hasMore={reports.hasMore} loading={reports.loading} onClick={reports.loadMore} />
        </div>
        <div className="card">
          <h2>Investigation report</h2>
          {!inv ? <p className="muted">Select a report to see its source evidence.</p> : (
            <div className="stack">
              <div className="table-wrap"><table><thead><tr><th /><th>Site</th><th>Claimed date</th><th>Verified date</th><th>First detected</th><th>Author</th></tr></thead>
                <tbody><DateRow label="New Talents" s={inv.original} /><DateRow label="Matching page" s={inv.match} /></tbody></table></div>
              <div><b>Claimed chronology: </b><Badge value="info">{inv.claimedOrder.replace(/_/g, ' ')}</Badge></div>
              <div className="mono muted">Hashes: {inv.original.contentHash?.slice(0, 16) || '-'} vs {inv.match.contentHash?.slice(0, 16) || '-'}</div>
              {inv.match.canonicalUrl && <div className="muted">Canonical URL of match: {inv.match.canonicalUrl}</div>}
              <ul>{inv.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              {(inv.match.externalReferences || []).length > 0 && <details><summary>External references on the matching page ({inv.match.externalReferences.length})</summary><div className="mono" style={{ wordBreak: 'break-all' }}>{inv.match.externalReferences.slice(0, 20).join('\n')}</div></details>}
              <p className="muted">{inv.conclusion}</p>
              <p className="muted" style={{ fontSize: 12 }}>Generated {fmtDate(inv.generatedAt)}</p>
            </div>
          )}
        </div>
      </div>
      <h2 style={{ margin: '24px 0 8px' }}>Tracked external pages</h2>
      <ListState loading={sources.loading} error={sources.error} empty={!sources.items.length} count={sources.items.length} emptyText="No external pages tracked yet." onRetry={sources.reload} />
      {sources.items.length > 0 && <Table rows={sources.items} columns={[
        { label: 'Title', render: (s) => <span className="clip">{s.title}</span> },
        { label: 'URL', render: (s) => <a className="clip" style={{ display: 'block' }} href={s.url} target="_blank" rel="noopener noreferrer">{s.url}</a> },
        { label: 'Claimed date', render: (s) => fmtDate(s.claimedPublishedAt) },
        { label: 'First detected', render: (s) => fmtDate(s.firstDetectedAt) },
        { label: 'Last checked', render: (s) => fmtDate(s.lastCheckedAt) },
      ]} />}
      <LoadMore hasMore={sources.hasMore} loading={sources.loading} onClick={sources.loadMore} />
    </>
  );
}
