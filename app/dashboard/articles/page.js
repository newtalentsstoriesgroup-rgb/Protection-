'use client';
import { useState } from 'react';
import { useArticles } from '@/hooks/useArticles.js';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore, Modal, ConfirmDialog, Field, fmtDate } from '@/components/shared/ui.js';
import { registerArticleByUrl, importArticleManually, syncFromSite, setArticleStatus } from '@/services/article-service.js';
import { scanNow } from '@/services/scan-service.js';
import { screenArticle } from '@/services/moderation-service.js';
import { SITE_URL } from '@/lib/constants.js';

export default function ArticlesPage() {
  const { user, settings, search } = useAdmin();
  const [mod, setMod] = useState('');
  const list = useArticles({ moderationStatus: mod });
  const act = useAction();
  const [url, setUrl] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [confirmSync, setConfirmSync] = useState(false);
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState({ url: '', title: '', content: '', author: '', publishedAt: '', category: '' });

  const q = search.trim().toLowerCase();
  const rows = list.items.filter((a) => !q || `${a.title} ${a.url} ${a.author || ''} ${a.category || ''}`.toLowerCase().includes(q));

  const register = (e) => {
    e.preventDefault();
    act.run(() => registerArticleByUrl(url, { selectors: settings.selectors, user }), (r) => (r.created ? 'Article registered.' : r.changed ? 'Article updated (new version stored).' : 'Already registered, no changes.')).then(() => { setUrl(''); list.reload(); });
  };

  return (
    <>
      <PageHeader title="Articles" subtitle={`Articles published on ${SITE_URL}. Content is versioned and fingerprinted (SHA-256 + MinHash).`}>
        <button className="btn ghost" onClick={() => setShowImport(true)}>Manual import</button>
        <button className="btn" disabled={act.busy} onClick={() => setConfirmSync(true)}>Sync from sitemap / RSS</button>
      </PageHeader>
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      {act.log.length > 0 && <div className="log">{act.log.join('\n')}</div>}
      <form className="card row" onSubmit={register}>
        <input style={{ flex: 1, minWidth: 220 }} placeholder={`${SITE_URL}/article-url`} value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Article URL" required />
        <button className="btn" disabled={act.busy}>{act.busy ? 'Working…' : 'Register article'}</button>
        <select style={{ width: 190 }} value={mod} onChange={(e) => setMod(e.target.value)} aria-label="Moderation filter">
          <option value="">All moderation states</option><option value="flagged">Flagged</option><option value="clear">Clear</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="unscreened">Unscreened</option>
        </select>
      </form>
      <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="No articles yet. Register a URL or sync from the sitemap." onRetry={list.reload} />
      {rows.length > 0 && (
        <Table rows={rows} onRowClick={setDetail} columns={[
          { label: 'Title', render: (a) => <span className="clip" style={{ maxWidth: 380, display: 'block' }}>{a.title}</span> },
          { label: 'Published (claimed)', render: (a) => fmtDate(a.claimedPublishedAt) },
          { label: 'Versions', key: 'versionCount' },
          { label: 'Moderation', render: (a) => <Badge value={a.moderationStatus} /> },
          { label: 'Last synced', render: (a) => fmtDate(a.lastSyncedAt) },
        ]} />
      )}
      <LoadMore hasMore={list.hasMore} loading={list.loading} onClick={list.loadMore} />

      {detail && (
        <Modal title={detail.title} onClose={() => setDetail(null)}>
          <div className="stack">
            <a href={detail.url} target="_blank" rel="noopener noreferrer" className="clip">{detail.url}</a>
            <div className="mono">Content SHA-256: {detail.contentHash}</div>
            <div className="muted">Author: {detail.author || 'unknown'} · Category: {detail.category || '-'} · First seen: {fmtDate(detail.firstSeenAt)} · Last changed: {fmtDate(detail.lastChangedAt)} · Version {detail.versionCount}</div>
            <div className="passage" style={{ maxHeight: 160, overflow: 'auto' }}>{detail.content.slice(0, 1200)}…</div>
            <div className="row">
              <button className="btn sm" disabled={act.busy} onClick={() => act.run(() => scanNow({ type: 'article', targetId: detail.id, targetLabel: detail.title, user }), (r) => (r.duplicate ? 'A scan is already queued or running.' : `Compared with stored sources: ${r.matchesFound ?? 0} match(es).`))}>Scan against known sources</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => act.run(() => scanNow({ type: 'images', targetId: detail.id, targetLabel: detail.title, user }), (r) => `Image scan finished: ${r.matchesFound ?? 0} match(es).`)}>Scan images</button>
              <button className="btn sm ghost" disabled={act.busy} onClick={() => act.run(() => screenArticle(detail), (r) => (r.flagged ? `Flagged for review (risk ${r.riskScore}).` : 'No moderation concerns found.'))}>Re-screen content</button>
              <button className="btn sm danger" onClick={() => act.run(() => setArticleStatus(detail.id, detail.status === 'archived' ? 'active' : 'archived'), 'Status changed.').then(() => { setDetail(null); list.reload(); })}>{detail.status === 'archived' ? 'Unarchive' : 'Archive'}</button>
            </div>
          </div>
        </Modal>
      )}

      {showImport && (
        <Modal title="Manual article import" onClose={() => setShowImport(false)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); act.run(() => importArticleManually(form, user), 'Article imported.').then(() => { setShowImport(false); list.reload(); }); }}>
            <p className="muted">Use this when automatic extraction fails for a page.</p>
            <Field label="Article URL"><input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} required /></Field>
            <Field label="Title"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
            <Field label="Content (one paragraph per line)"><textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} required /></Field>
            <div className="two"><Field label="Author"><input value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })} /></Field><Field label="Published date"><input type="date" value={form.publishedAt} onChange={(e) => setForm({ ...form, publishedAt: e.target.value })} /></Field></div>
            <button className="btn" disabled={act.busy}>Import</button>
          </form>
        </Modal>
      )}
      <ConfirmDialog open={confirmSync} title="Synchronize articles" message={`Discover articles from ${SITE_URL} (sitemap/RSS, robots.txt respected) and register up to 20 new ones?`} onCancel={() => setConfirmSync(false)}
        onConfirm={() => { setConfirmSync(false); act.run((p) => syncFromSite({ max: 20, selectors: settings.selectors, user, onProgress: p }), (s) => `Discovered ${s.discovered}: ${s.created} new, ${s.changed} changed, ${s.failed} failed.`).then(list.reload); }} />
    </>
  );
}
