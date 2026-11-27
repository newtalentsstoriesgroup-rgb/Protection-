'use client';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore, fmtDate } from '@/components/shared/ui.js';
import { listHistory, listJobs, runJob } from '@/services/scan-service.js';

export default function HistoryPage() {
  const { search } = useAdmin();
  const hist = useList(({ cursor }) => listHistory({ cursor }), []);
  const jobs = useList(({ cursor }) => listJobs({ cursor, pageSize: 10 }), []);
  const act = useAction();
  const q = search.trim().toLowerCase();
  const rows = hist.items.filter((h) => !q || `${h.targetLabel} ${h.type} ${h.status}`.toLowerCase().includes(q));

  return (
    <>
      <PageHeader title="Scan History" subtitle="Job queue and completed scans. Firestore stores job state; jobs are executed by this dashboard (manual, 'run due scans', or the optional auto-run setting)." />
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      <h2 style={{ marginBottom: 8 }}>Jobs</h2>
      <ListState loading={jobs.loading} error={jobs.error} empty={!jobs.items.length} count={jobs.items.length} emptyText="No jobs yet." onRetry={jobs.reload} />
      {jobs.items.length > 0 && <Table rows={jobs.items} columns={[
        { label: 'Type', key: 'type' }, { label: 'Target', render: (j) => <span className="clip">{j.targetLabel || j.targetId}</span> },
        { label: 'Status', render: (j) => <Badge value={j.status} /> }, { label: 'Retries', render: (j) => `${j.retryCount}/${j.maxRetries}` },
        { label: 'Error', render: (j) => <span className="clip" style={{ color: '#8e1f0e' }}>{j.error || ''}</span> },
        { label: 'Started', render: (j) => fmtDate(j.startedAt) }, { label: 'Finished', render: (j) => fmtDate(j.finishedAt) },
        { label: '', render: (j) => (j.status === 'failed' && j.retryCount < j.maxRetries ? <button className="btn sm" disabled={act.busy} onClick={() => act.run(() => runJob(j.id), 'Retry finished.').then(() => { jobs.reload(); hist.reload(); })}>Retry</button> : null) },
      ]} />}
      <h2 style={{ margin: '24px 0 8px' }}>History</h2>
      <ListState loading={hist.loading} error={hist.error} empty={!rows.length} count={rows.length} emptyText="No scans recorded." onRetry={hist.reload} />
      {rows.length > 0 && <Table rows={rows} columns={[
        { label: 'When', render: (h) => fmtDate(h.createdAt) }, { label: 'Type', key: 'type' }, { label: 'Target', render: (h) => <span className="clip">{h.targetLabel}</span> },
        { label: 'Status', render: (h) => <Badge value={h.status} /> }, { label: 'Pages', key: 'pagesScanned' }, { label: 'Matches', key: 'matchesFound' },
        { label: 'Duration', render: (h) => `${Math.round((h.durationMs || 0) / 1000)}s` },
        { label: 'Errors', render: (h) => <span className="clip" style={{ maxWidth: 260 }}>{(h.errors || []).join(' | ')}</span> },
      ]} />}
      <LoadMore hasMore={hist.hasMore} loading={hist.loading} onClick={hist.loadMore} />
    </>
  );
}
