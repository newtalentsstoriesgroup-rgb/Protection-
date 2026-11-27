'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth.js';
import { AdminContext } from '@/components/dashboard/AdminContext.js';
import Shell from '@/components/dashboard/Shell.js';
import { loadSettings } from '@/services/settings-service.js';
import { runDueScans } from '@/services/scan-service.js';

// Open access: anyone can use the dashboard (an anonymous Firebase session is created automatically).
export default function DashboardLayout({ children }) {
  const { user, loading, error } = useAuth();
  const [settings, setSettings] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => { if (user) loadSettings().then(setSettings); }, [user]);

  useEffect(() => {
    if (!user || !settings?.autoRunWhileOpen) return undefined;
    const t = setInterval(() => { runDueScans({ user }).catch(() => {}); }, 15 * 60 * 1000);
    return () => clearInterval(t);
  }, [user, settings?.autoRunWhileOpen]);

  if (error) return <div className="state err" style={{ margin: 40 }}>{error}</div>;
  if (loading || !user || !settings) return <div className="state" style={{ margin: 40 }}><div className="spinner" />Loading…</div>;

  return (
    <AdminContext.Provider value={{ user, admin: null, settings, setSettings, search, setSearch }}>
      <Shell user={user} admin={null} search={search} setSearch={setSearch}>{children}</Shell>
    </AdminContext.Provider>
  );
}
