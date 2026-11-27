'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useUnreadNotifications } from '@/hooks/useNotifications.js';

export const NAV = [
  ['/dashboard', 'Overview'], ['/dashboard/articles', 'Articles'], ['/dashboard/copyright', 'Copyright Monitoring'],
  ['/dashboard/reports', 'Copyright Reports'], ['/dashboard/websites', 'External Websites'], ['/dashboard/sources', 'Source Investigation'],
  ['/dashboard/moderation', 'Content Moderation'], ['/dashboard/images', 'Image Monitoring'], ['/dashboard/history', 'Scan History'],
  ['/dashboard/notifications', 'Notifications'], ['/dashboard/analytics', 'Analytics'], ['/dashboard/settings', 'System Settings'],
];

export default function Shell({ user, admin, search, setSearch, children }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const unread = useUnreadNotifications(true);
  return (
    <div className="shell">
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="brand">New Talents<small>Content Protection</small></div>
        <nav className="nav" aria-label="Main">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href} className={path === href ? 'active' : ''} onClick={() => setOpen(false)}>
              {label}{href.endsWith('notifications') && unread.length > 0 && <span className="badge critical">{unread.length >= 50 ? '50+' : unread.length}</span>}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="top">
          <button className="btn ghost sm menu-btn" onClick={() => setOpen(!open)} aria-label="Toggle menu">☰</button>
          <input className="search" placeholder="Filter loaded records…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Filter current page" />
          <Link href="/dashboard/notifications" className="btn ghost sm" aria-label="Notifications">🔔 {unread.length || ''}</Link>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
