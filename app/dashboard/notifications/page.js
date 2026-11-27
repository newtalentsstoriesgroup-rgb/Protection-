'use client';
import Link from 'next/link';
import { useAdmin } from '@/components/dashboard/AdminContext.js';
import { useAction } from '@/hooks/useAction.js';
import { useList } from '@/hooks/useList.js';
import { PageHeader, Notice, Badge, ListState, LoadMore, fmtDate } from '@/components/shared/ui.js';
import { listNotifications, markRead, markAllRead } from '@/services/notification-service.js';

export default function NotificationsPage() {
  const { search } = useAdmin();
  const list = useList(({ cursor }) => listNotifications({ cursor }), []);
  const act = useAction();
  const q = search.trim().toLowerCase();
  const rows = list.items.filter((n) => !q || `${n.title} ${n.message}`.toLowerCase().includes(q));

  return (
    <>
      <PageHeader title="Notifications" subtitle="High-similarity matches, new external articles, flagged content, failed scans and unavailable websites.">
        <button className="btn" disabled={act.busy} onClick={() => act.run(() => markAllRead(), (n) => `${n} marked as read.`).then(list.reload)}>Mark all as read</button>
      </PageHeader>
      <Notice kind="err">{act.error}</Notice><Notice kind="ok">{act.ok}</Notice>
      <ListState loading={list.loading} error={list.error} empty={!rows.length} count={rows.length} emptyText="No notifications." onRetry={list.reload} />
      <div className="stack">
        {rows.map((n) => (
          <div key={n.id} className="card" style={{ marginBottom: 0, opacity: n.read ? 0.65 : 1 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="row"><Badge value={n.severity} /><b>{n.title}</b>{!n.read && <Badge value="critical">new</Badge>}</div>
              <span className="muted">{fmtDate(n.createdAt)}</span>
            </div>
            <p style={{ margin: '6px 0' }}>{n.message}</p>
            <div className="row">
              {n.link && <Link href={n.link} className="btn sm ghost">Open</Link>}
              {!n.read && <button className="btn sm ghost" onClick={() => markRead(n.id).then(() => list.setItems((a) => a.map((x) => (x.id === n.id ? { ...x, read: true } : x))))}>Mark read</button>}
            </div>
          </div>
        ))}
      </div>
      <LoadMore hasMore={list.hasMore} loading={list.loading} onClick={list.loadMore} />
    </>
  );
}
