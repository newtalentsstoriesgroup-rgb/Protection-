'use client';
import { useState } from 'react';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, Table, ListState, LoadMore } from '@/components/shared/ui.js';
import { registerImage, compareImage, scanPageImages, listImageMatches, listImages, setImageMatchStatus } from '@/services/image-service.js';
import { validateUrl } from '@/lib/validation.js';

export default function ImagesPage() {
  const { settings } = useAdmin();
  const matches = useList(({ cursor }) => listImageMatches({ cursor }), []);
  const images = useList(({ cursor }) => listImages({ cursor }), []);
  const act = useAction();
  const [imgUrl, setImgUrl] = useState('');
  const [owner, setOwner] = useState('external');
  const [pageUrl, setPageUrl] = useState('');
  const [result, setResult] = useState(null);

  const refresh = () => { matches.reload(); images.reload(); };

  return (
    <>
      <PageHeader title="Image Monitoring" subtitle="Average-hash and difference-hash fingerprints detect exact copies, resizes, recompression and slight edits. Heavily cropped or edited images are not reliably detected." />
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      <div className="two">
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { const v = validateUrl(imgUrl); if (!v.ok) throw new Error(v.error); const img = await registerImage(v.url, { owner }); const found = await compareImage(img); setResult(found); return found; }, (f) => `Fingerprint stored. ${f.length} potential match(es).`).then(refresh); }}>
          <h2>Register one image</h2>
          <input placeholder="https://…/photo.jpg" value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} required aria-label="Image URL" />
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Image owner"><option value="external">External image (suspected copy)</option><option value="newtalents">New Talents image (original)</option></select>
          <div><button className="btn" disabled={act.busy}>Fingerprint &amp; compare</button></div>
        </form>
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { const r = await scanPageImages(pageUrl, settings.selectors); setResult(r.flatMap((x) => x.matches)); return r; }, (r) => `Processed ${r.length} image(s); ${r.filter((x) => x.error).length} failed.`).then(refresh); }}>
          <h2>Scan images on an external page</h2>
          <input placeholder="https://other-site.com/article" value={pageUrl} onChange={(e) => setPageUrl(e.target.value)} required aria-label="External page URL" />
          <p className="muted" style={{ margin: 0 }}>Up to 8 images are fingerprinted and compared with stored New Talents image fingerprints (register those from the Articles page → Scan images).</p>
          <div><button className="btn" disabled={act.busy}>Scan page images</button></div>
        </form>
      </div>
      {result && <div className="card"><h2>Latest comparison</h2>{result.length === 0 ? <p className="muted">No similar New Talents images found.</p> : result.map((m) => <div key={m.matchId} className="passage"><Badge value={m.classification} /> similarity {m.similarity}% (aHash d={m.aDistance}, dHash d={m.dDistance})<br />{m.url}</div>)}</div>}
      <h2 style={{ margin: '16px 0 8px' }}>Image matches</h2>
      <ListState loading={matches.loading} error={matches.error} empty={!matches.items.length} count={matches.items.length} emptyText="No image matches yet." onRetry={matches.reload} />
      {matches.items.length > 0 && <Table rows={matches.items} columns={[
        { label: 'New Talents image', render: (m) => <a className="clip" style={{ display: 'block' }} href={m.imageUrl} target="_blank" rel="noopener noreferrer">{m.imageUrl}</a> },
        { label: 'Matching image', render: (m) => <a className="clip" style={{ display: 'block' }} href={m.otherUrl} target="_blank" rel="noopener noreferrer">{m.otherUrl}</a> },
        { label: 'Similarity', render: (m) => `${m.similarity}%` },
        { label: 'Type', render: (m) => <Badge value={m.classification} /> },
        { label: 'Status', render: (m) => <Badge value={m.status} /> },
        { label: '', render: (m) => <div className="row"><button className="btn sm ghost" onClick={() => setImageMatchStatus(m.id, 'resolved').then(matches.reload)}>Resolve</button><button className="btn sm ghost" onClick={() => setImageMatchStatus(m.id, 'false_positive').then(matches.reload)}>False +</button></div> },
      ]} />}
      <LoadMore hasMore={matches.hasMore} loading={matches.loading} onClick={matches.loadMore} />
      <h2 style={{ margin: '24px 0 8px' }}>Stored fingerprints</h2>
      <ListState loading={images.loading} error={images.error} empty={!images.items.length} count={images.items.length} emptyText="No fingerprints stored." onRetry={images.reload} />
      {images.items.length > 0 && <Table rows={images.items} columns={[
        { label: 'URL', render: (i) => <span className="clip" style={{ display: 'block' }}>{i.url}</span> },
        { label: 'Owner', render: (i) => <Badge value={i.owner === 'newtalents' ? 'ok' : 'info'}>{i.owner}</Badge> },
        { label: 'Size', render: (i) => `${i.width}×${i.height}` },
        { label: 'aHash', render: (i) => <span className="mono">{i.aHash}</span> },
        { label: 'dHash', render: (i) => <span className="mono">{i.dHash}</span> },
      ]} />}
      <LoadMore hasMore={images.hasMore} loading={images.loading} onClick={images.loadMore} />
    </>
  );
}
