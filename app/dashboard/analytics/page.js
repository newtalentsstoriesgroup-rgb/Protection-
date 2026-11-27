'use client';
import { useEffect, useState } from 'react';
import { countWhere, listPage } from '@/firebase/firestore.js';
import { PageHeader, Notice } from '@/components/shared/ui.js';
import { REPORT_STATUSES, MODERATION_STATUSES } from '@/lib/constants.js';

// All figures are Firestore aggregation counts, except "top domains", which aggregates the latest 100 matches.
const GROUPS = [
  { title: 'Copyright reports by status', col: 'copyrightReports', field: 'status', values: REPORT_STATUSES },
  { title: 'Matches by classification', col: 'similarityMatches', field: 'classification', values: ['very_high', 'high', 'moderate', 'low'] },
  { title: 'Moderation by status', col: 'moderationReports', field: 'status', values: MODERATION_STATUSES },
  { title: 'Scan jobs by status', col: 'scanJobs', field: 'status', values: ['pending', 'running', 'completed', 'failed'] },
  { title: 'Image matches by type', col: 'imageMatches', field: 'classification', values: ['exact_duplicate', 'visually_identical', 'resized_or_compressed', 'similar'] },
];

function Bars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.n || 0));
  return data.map((d) => (
    <div className="meter" key={d.label}><span>{d.label.replace(/_/g, ' ')}</span><div className="bar"><i style={{ width: `${((d.n || 0) / max) * 100}%` }} /></div><b>{d.n ?? '–'}</b></div>
  ));
}

export default function AnalyticsPage() {
  const [data, setData] = useState({});
  const [domains, setDomains] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      const out = {};
      for (const g of GROUPS) {
        out[g.title] = await Promise.all(g.values.map(async (v) => { try { return { label: v, n: await countWhere(g.col, [[g.field, '==', v]]) }; } catch { setErr('Some counts failed to load (check rules/indexes).'); return { label: v, n: null }; } }));
      }
      setData(out);
      try {
        const { items } = await listPage('similarityMatches', { pageSize: 100 });
        const m = new Map();
        items.forEach((i) => m.set(i.domain, (m.get(i.domain) || 0) + 1));
        setDomains([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })));
      } catch { /* leave empty */ }
    })();
  }, []);

  return (
    <>
      <PageHeader title="Analytics" subtitle="Computed from real Firestore records." />
      <Notice kind="err">{err}</Notice>
      <div className="two">
        {GROUPS.map((g) => <div className="card" key={g.title}><h2>{g.title}</h2>{data[g.title] ? <Bars data={data[g.title]} /> : <p className="muted">Loading…</p>}</div>)}
        <div className="card"><h2>Top domains (latest 100 matches)</h2>{domains.length ? <Bars data={domains} /> : <p className="muted">No matches yet.</p>}</div>
      </div>
    </>
  );
}
