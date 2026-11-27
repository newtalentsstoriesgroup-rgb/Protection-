'use client';
import { useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, ConfirmDialog, fmtDate } from '@/components/shared/ui.js';
import { listWebsites, addWebsite, updateWebsite, deleteWebsite, checkWebsiteStatus } from '@/services/website-service.js';
import { scanNow } from '@/services/scan-service.js';

export default function WebsitesPage() {
  const { user, search } = useAdmin();
  const list = useList(({ cursor }) => listWebsites({ cursor }), []);
  const act = useAction();
  const [form, setForm] = useState({ name: '', baseUrl: '', crawlIntervalMinutes: 1440, maxPages: 20 });
  const [del, setDel] = useState(null);
  const q = search.trim().toLowerCase();
  const rows = list.items.filter((w) => !q || `${w.name} ${w.domain}`.toLowerCase().includes(q));

  return (
    <>
      <PageHeader title="External Websites" subtitle="Websites you register are crawled through their sitemaps and RSS feeds. robots.txt and crawl delays are respected. Only registered sites are monitored." />
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      {act.log.length > 0 && <div className="log">{act.log.join('\n')}</div>}
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(() => addWebsite(user, form), 'Website registered.').then(() => { setForm({ ...form, name: '', baseUrl: '' }); list.reload(); }); }}>
        <h2>Register a website</h2>
        <div className="two">
          <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Example News" /></label>
          <label>Base URL<input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://example.com" required /></label>
          <label>Crawl interval (minutes)<input type="number" min="15" max="10080" value={form.crawlIntervalMinutes} onChange={(e) => setForm({ ...form, crawlIntervalMinutes: e.target.value })} /></label>
          <label>Max pages per scan<input type="number" min="1" max="100" value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: e.target.value })} /></label>
        </div>
        <div><button className="btn" disabled={act.busy}>Add website</button></div>
      </form>
      <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="No websites registered yet." onRetry={list.reload} />
      {rows.length > 0 && (
        <Table rows={rows} columns={[
          { label: 'Website', render: (w) => <><b>{w.name}</b><br /><span className="muted">{w.baseUrl}</span></> },
          { label: 'Status', render: (w) => <Badge value={w.status} /> },
          { label: 'Interval', render: (w) => `${w.crawlIntervalMinutes} min` },
          { label: 'Discovery', render: (w) => <span className="muted">{(w.sitemapUrls || []).length} sitemap(s), {(w.feedUrls || []).length} feed(s)</span> },
          { label: 'Last scan', render: (w) => fmtDate(w.lastScanAt) },
          { label: 'Actions', render: (w) => (
            <div className="row">
              <button className="btn sm" disabled={act.busy} onClick={() => act.run((p) => scanNow({ type: 'website', targetId: w.id, targetLabel: w.name, user }, { onProgress: p }), (r) => (r.duplicate ? 'Already queued/running.' : r.ok ? `Scanned ${r.pagesScanned} page(s), ${r.matchesFound} match(es), ${r.newSources} new.` : `Failed: ${r.error}`)).then(list.reload)}>Scan</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => act.run(() => checkWebsiteStatus(w), (r) => (r.available ? `Available (HTTP ${r.status}, ${r.ms} ms)` : 'Unavailable')).then(list.reload)}>Check</button>
              <button className="btn sm ghost" onClick={() => act.run(() => updateWebsite(user, w.id, { enabled: !w.enabled }), '').then(list.reload)}>{w.enabled ? 'Disable' : 'Enable'}</button>
              <button className="btn sm danger" onClick={() => setDel(w)}>Delete</button>
            </div>) },
        ]} />
      )}
      <ConfirmDialog open={!!del} danger title="Delete website" message={`Remove ${del?.name} from monitoring? Existing reports are kept.`} confirmText="Delete" onCancel={() => setDel(null)} onConfirm={() => { const w = del; setDel(null); act.run(() => deleteWebsite(user, w.id), 'Website deleted.').then(list.reload); }} />
    </>
  );
}
