'use client';
import { useEffect, useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore, Modal, ConfirmDialog, Field, fmtDate } from '@/components/shared/ui.js';
import { listModerationReports, reviewReport, loadRules, hydrateRule, saveRule, deleteRule, seedDefaultRules } from '@/services/moderation-service.js';
import { screenText, CATEGORIES } from '@/lib/moderation-engine.js';
import { MODERATION_STATUSES } from '@/lib/constants.js';

const blankRule = { id: '', category: 'spam', severity: 'low', weight: 0.2, minHits: 1, enabled: true, terms: [], phrases: [], combo: [] };

export default function ModerationPage() {
  const { user, search } = useAdmin();
  const [tab, setTab] = useState('queue');
  const [status, setStatus] = useState('needs_review');
  const list = useList(({ cursor }) => listModerationReports({ cursor, filters: status ? [['status', '==', status]] : [] }), [status]);
  const [sel, setSel] = useState(null);
  const [notes, setNotes] = useState('');
  const act = useAction();
  const [rules, setRules] = useState([]);
  const [edit, setEdit] = useState(null);
  const [delRule, setDelRule] = useState(null);
  const [testText, setTestText] = useState('');
  const [testRes, setTestRes] = useState(null);
  const q = search.trim().toLowerCase();
  const rows = list.items.filter((r) => !q || `${r.title} ${r.url}`.toLowerCase().includes(q));

  const refreshRules = () => loadRules().then((r) => setRules(r.map(hydrateRule))).catch(() => setRules([]));
  useEffect(() => { refreshRules(); }, []);

  const review = (s) => act.run(() => reviewReport(user, sel.id, { status: s, editorNotes: notes }), 'Review saved.').then(() => { setSel(null); list.reload(); });
  const submitRule = (e) => {
    e.preventDefault();
    const r = { ...edit, weight: Number(edit.weight), minHits: Number(edit.minHits) };
    act.run(() => saveRule(user, r), 'Rule saved.').then(() => { setEdit(null); refreshRules(); });
  };
  const csvField = (key) => (e) => setEdit({ ...edit, [key]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) });

  return (
    <>
      <PageHeader title="Content Moderation" subtitle="Rule-based screening, not a trained AI classifier. Flags go to human review; nothing is deleted or blocked automatically, and isolated keywords are ignored.">
        <button className={`btn ${tab === 'queue' ? '' : 'ghost'}`} onClick={() => setTab('queue')}>Review queue</button>
        <button className={`btn ${tab === 'rules' ? '' : 'ghost'}`} onClick={() => setTab('rules')}>Rules</button>
        <button className={`btn ${tab === 'test' ? '' : 'ghost'}`} onClick={() => setTab('test')}>Test text</button>
      </PageHeader>
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>

      {tab === 'queue' && (<>
        <div className="row" style={{ marginBottom: 12 }}>
          <select style={{ width: 200 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter"><option value="">All</option>{MODERATION_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
        </div>
        <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="The queue is empty." onRetry={list.reload} />
        {rows.length > 0 && <Table rows={rows} onRowClick={(r) => { setSel(r); setNotes(r.editorNotes || ''); }} columns={[
          { label: 'Content', render: (r) => <span className="clip">{r.title}</span> },
          { label: 'Risk', render: (r) => <b>{r.riskScore}</b> },
          { label: 'Severity', render: (r) => <Badge value={r.severity} /> },
          { label: 'Categories', render: (r) => (r.categories || []).map((c) => c.name.replace(/_/g, ' ')).join(', ') },
          { label: 'Status', render: (r) => <Badge value={r.status} /> },
          { label: 'Flagged', render: (r) => fmtDate(r.createdAt) },
        ]} />}
        <LoadMore hasMore={list.hasMore} loading={list.loading} onClick={list.loadMore} />
      </>)}

      {tab === 'rules' && (<>
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn" onClick={() => setEdit({ ...blankRule })}>Add rule</button>
          <button className="btn ghost" disabled={act.busy} onClick={() => act.run(() => seedDefaultRules(user), 'Default rules stored in Firestore.').then(refreshRules)}>Store default rules in Firestore</button>
          <span className="muted">Until rules are stored, built-in defaults are used. Edits apply to future screenings.</span>
        </div>
        <Table rows={rules} columns={[
          { label: 'Rule', render: (r) => <span className="mono">{r.id}</span> },
          { label: 'Category', render: (r) => r.category.replace(/_/g, ' ') },
          { label: 'Severity', render: (r) => <Badge value={r.severity} /> },
          { label: 'Weight / min hits', render: (r) => `${r.weight} / ${r.minHits || 1}` },
          { label: 'Terms', render: (r) => <span className="clip" style={{ display: 'block' }}>{[...(r.terms || []), ...(r.phrases || [])].join(', ') || '(combination)'}</span> },
          { label: 'Actions', render: (r) => <div className="row"><button className="btn sm ghost" onClick={() => setEdit(r)}>Edit</button><button className="btn sm danger" onClick={() => setDelRule(r)}>Delete</button></div> },
        ]} />
      </>)}

      {tab === 'test' && (
        <div className="card stack">
          <Field label="Paste text to screen with the current rules"><textarea value={testText} onChange={(e) => setTestText(e.target.value)} /></Field>
          <div><button className="btn" onClick={() => setTestRes(screenText(testText, { rules }))}>Screen</button></div>
          {testRes && <div className="stack"><div className="row"><Badge value={testRes.severity}>Severity: {testRes.severity}</Badge><b>Risk {testRes.riskScore}/100</b><Badge value={testRes.recommendedStatus} /></div><div className="muted">{testRes.contextNotes}</div>{testRes.hits.map((h, i) => <div key={i} className="passage"><b>{h.ruleId}</b> · {h.term}<br />…{h.snippet}…</div>)}</div>}
        </div>
      )}

      {sel && (
        <Modal title="Review flagged content" onClose={() => setSel(null)}>
          <div className="stack">
            <b>{sel.title}</b>{sel.url && <a href={sel.url} target="_blank" rel="noopener noreferrer">{sel.url}</a>}
            <div className="row"><Badge value={sel.severity} /><b>Risk {sel.riskScore}</b><Badge value={sel.status} /></div>
            <div className="muted">{sel.contextNotes}</div>
            {(sel.categories || []).map((c) => <div key={c.name} className="meter"><span>{c.name.replace(/_/g, ' ')}</span><div className="bar"><i style={{ width: `${c.score}%` }} /></div><span>{c.score}</span></div>)}
            {(sel.hits || []).slice(0, 8).map((h, i) => <div key={i} className="passage"><b>{h.term}</b> ({h.ruleId})<br />…{h.snippet}…</div>)}
            <label>Editorial notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={3000} /></label>
            <div className="row">
              <button className="btn sm" disabled={act.busy} onClick={() => review('approved')}>Approve</button>
              <button className="btn sm danger" disabled={act.busy} onClick={() => review('rejected')}>Reject</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => review('false_positive')}>False positive</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => review('needs_review')}>Keep in queue</button>
            </div>
          </div>
        </Modal>
      )}

      {edit && (
        <Modal title={edit.createdAt ? 'Edit rule' : 'Add rule'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={submitRule}>
            <div className="two">
              <Field label="Rule id (a-z, 0-9, dash)"><input value={edit.id} onChange={(e) => setEdit({ ...edit, id: e.target.value })} required /></Field>
              <Field label="Category"><select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}</select></Field>
              <Field label="Severity"><select value={edit.severity} onChange={(e) => setEdit({ ...edit, severity: e.target.value })}><option>low</option><option>medium</option><option>high</option></select></Field>
              <Field label="Weight (0-0.9)"><input type="number" step="0.05" min="0.05" max="0.9" value={edit.weight} onChange={(e) => setEdit({ ...edit, weight: e.target.value })} /></Field>
              <Field label="Minimum hits"><input type="number" min="1" max="20" value={edit.minHits} onChange={(e) => setEdit({ ...edit, minHits: e.target.value })} /></Field>
              <Field label="Enabled"><select value={String(edit.enabled)} onChange={(e) => setEdit({ ...edit, enabled: e.target.value === 'true' })}><option value="true">Yes</option><option value="false">No</option></select></Field>
            </div>
            <Field label="Terms (comma separated)"><input defaultValue={(edit.terms || []).join(', ')} onChange={csvField('terms')} /></Field>
            <Field label="Phrases (comma separated)"><input defaultValue={(edit.phrases || []).join(', ')} onChange={csvField('phrases')} /></Field>
            <button className="btn" disabled={act.busy}>Save rule</button>
          </form>
        </Modal>
      )}
      <ConfirmDialog open={!!delRule} danger title="Delete rule" message={`Delete rule ${delRule?.id}?`} confirmText="Delete" onCancel={() => setDelRule(null)} onConfirm={() => { const r = delRule; setDelRule(null); act.run(() => deleteRule(user, r.id), 'Rule deleted.').then(refreshRules); }} />
    </>
  );
}
