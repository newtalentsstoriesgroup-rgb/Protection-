'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { countWhere, listPage } from '@/firebase/firestore.js';
import { PageHeader, Notice, Badge, Table, fmtDate } from '@/components/shared/ui.js';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { runDueScans } from '@/services/scan-service.js';

// Every number is a live Firestore count; nothing is hard-coded.
const STATS = [
  ['Articles monitored', 'articles', [], ''],
  ['Open copyright reports', 'copyrightReports', [['status', '==', 'open']], 'warn'],
  ['High-similarity matches (70%+)', 'similarityMatches', [['textSimilarity', '>=', 70]], 'warn'],
  ['Moderation queue', 'moderationReports', [['status', '==', 'needs_review']], 'warn'],
  ['Monitored websites', 'monitoredWebsites', [], 'good'],
  ['External pages tracked', 'externalSources', [], ''],
  ['Image matches', 'imageMatches', [], ''],
  ['Unread notifications', 'notifications', [['read', '==', false]], ''],
  ['Failed scan jobs', 'scanJobs', [['status', '==', 'failed']], 'warn'],
];

export default function Overview() {
  const { user } = useAdmin();
  const [counts, setCounts] = useState({});
  const [errors, setErrors] = useState('');
  const [recent, setRecent] = useState([]);
  const act = useAction();

  async function load() {
    const out = {};
    await Promise.all(STATS.map(async ([, col, f]) => { try { out[col + JSON.stringify(f)] = await countWhere(col, f); } catch { out[col + JSON.stringify(f)] = null; setErrors('Some counts could not be loaded (check Firestore rules and indexes).'); } }));
    setCounts(out);
    try { setRecent((await listPage('copyrightReports', { pageSize: 6 })).items); } catch { /* shown as empty */ }
  }
  useEffect(() => { load(); }, []);

  return (
    <>
      <PageHeader title="Overview" subtitle="Live status of content protection for newtalentsg.co.rw. Scores are investigation signals, not legal proof.">
        <button className="btn" disabled={act.busy} onClick={() => act.run(() => runDueScans({ user }), (r) => `${r.length} scan(s) executed.`).then(load)}>{act.busy ? 'Running…' : 'Run due scans'}</button>
      </PageHeader>
      <Notice kind="err">{errors || act.error}</Notice>
      <Notice kind="ok">{act.ok}</Notice>
      <div className="grid">
        {STATS.map(([label, col, f, cls]) => {
          const v = counts[col + JSON.stringify(f)];
          return <div key={label} className={`stat ${cls}`}><b>{v === undefined ? '…' : v === null ? '–' : v}</b><span>{label}</span></div>;
        })}
      </div>
      <div className="card">
        <h2>Latest copyright reports</h2>
        {recent.length === 0 ? <p className="muted">No reports yet. Register articles, add websites, then run a scan.</p> : (
          <Table rows={recent} columns={[
            { label: 'Original article', render: (r) => <span className="clip">{r.articleTitle}</span> },
            { label: 'Website', key: 'domain' },
            { label: 'Similarity', render: (r) => <><b>{r.textSimilarity}%</b> <Badge value={r.classification} /></> },
            { label: 'Status', render: (r) => <Badge value={r.status} /> },
            { label: 'Detected', render: (r) => fmtDate(r.firstDetectedAt) },
          ]} />
        )}
        <p><Link href="/dashboard/reports">View all reports →</Link></p>
      </div>
      <div className="card">
        <h2>Getting started</h2>
        <ol>
          <li><Link href="/dashboard/settings">Settings</Link>: review thresholds and extraction selectors.</li>
          <li><Link href="/dashboard/articles">Articles</Link>: sync from the sitemap/RSS or register URLs.</li>
          <li><Link href="/dashboard/websites">External Websites</Link>: register sites to monitor. Detection covers registered sites and submitted URLs only, not the whole internet.</li>
        </ol>
      </div>
    </>
  );
}
