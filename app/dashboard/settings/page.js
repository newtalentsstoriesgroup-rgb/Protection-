'use client';
import { useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { PageHeader, Notice, Field } from '@/components/shared/ui.js';
import { saveSettings } from '@/services/settings-service.js';
import { validateSelector } from '@/lib/validation.js';

export default function SettingsPage() {
  const { user, settings, setSettings } = useAdmin();
  const [s, setS] = useState(() => JSON.parse(JSON.stringify(settings)));
  const act = useAction();
  const num = (path) => (e) => setS((cur) => { const n = JSON.parse(JSON.stringify(cur)); const parts = path.split('.'); let o = n; parts.slice(0, -1).forEach((p) => { o = o[p]; }); o[parts.at(-1)] = Number(e.target.value); return n; });

  const submit = (e) => {
    e.preventDefault();
    act.run(async () => {
      for (const k of ['content', 'title']) if (s.selectors[k] && !validateSelector(s.selectors[k])) throw new Error(`Invalid ${k} selector. Use tag, #id, .class, [attr=value], spaces and commas.`);
      const clean = { ...s, minCandidateChars: Number(s.minCandidateChars), maxPagesPerScan: Number(s.maxPagesPerScan) };
      await saveSettings(user, clean);
      setSettings(clean);
    }, 'Settings saved.');
  };

  return (
    <>
      <PageHeader title="System Settings" subtitle="Thresholds, extraction selectors and scanning behaviour." />
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      <form className="stack" onSubmit={submit}>
        <div className="card stack">
          <h2>Similarity thresholds (%)</h2>
          <div className="grid" style={{ marginBottom: 0 }}>
            <Field label="Very high ≥"><input type="number" value={s.thresholds.veryHigh} onChange={num('thresholds.veryHigh')} /></Field>
            <Field label="High ≥"><input type="number" value={s.thresholds.high} onChange={num('thresholds.high')} /></Field>
            <Field label="Moderate ≥"><input type="number" value={s.thresholds.moderate} onChange={num('thresholds.moderate')} /></Field>
            <Field label="Low ≥"><input type="number" value={s.thresholds.low} onChange={num('thresholds.low')} /></Field>
          </div>
          <div className="grid" style={{ marginBottom: 0 }}>
            <Field label="Create report at ≥ (%)"><input type="number" value={s.reportThreshold} onChange={num('reportThreshold')} /></Field>
            <Field label="Notify at ≥ (%)"><input type="number" value={s.notifyThreshold} onChange={num('notifyThreshold')} /></Field>
            <Field label="Shingle size (words)"><input type="number" min="2" max="10" value={s.shingleSize} onChange={num('shingleSize')} /></Field>
            <Field label="Ignore pages shorter than (chars)"><input type="number" value={s.minCandidateChars} onChange={(e) => setS({ ...s, minCandidateChars: e.target.value })} /></Field>
          </div>
          <p className="muted">Percentages are investigation signals, not legal proof.</p>
        </div>
        <div className="card stack">
          <h2>Extraction selectors</h2>
          <p className="muted" style={{ margin: 0 }}>The target site's HTML is unknown, so selectors are configurable. Inspect an article page and enter the content container, e.g. <span className="mono">.entry-content</span>. Fallbacks apply when nothing matches.</p>
          <Field label="Content selector(s)"><input value={s.selectors.content} onChange={(e) => setS({ ...s, selectors: { ...s.selectors, content: e.target.value } })} /></Field>
          <Field label="Title selector"><input value={s.selectors.title} onChange={(e) => setS({ ...s, selectors: { ...s.selectors, title: e.target.value } })} /></Field>
        </div>
        <div className="card stack">
          <h2>Scanning</h2>
          <Field label="Max pages per website scan (default cap)"><input type="number" min="1" max="100" value={s.maxPagesPerScan} onChange={(e) => setS({ ...s, maxPagesPerScan: e.target.value })} /></Field>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" style={{ width: 'auto' }} checked={!!s.autoRunWhileOpen} onChange={(e) => setS({ ...s, autoRunWhileOpen: e.target.checked })} />Run due scans automatically every 15 minutes while this dashboard is open</label>
          <p className="muted" style={{ margin: 0 }}>Firestore cannot run jobs by itself. See the README for scheduling options.</p>
        </div>
        <div><button className="btn accent" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save settings'}</button></div>
      </form>
    </>
  );
}
