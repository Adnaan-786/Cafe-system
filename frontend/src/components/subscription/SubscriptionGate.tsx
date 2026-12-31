'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import api from '@/lib/api';
import { normalizePathname } from '@/lib/utils';

type Access = { state: string; locked: boolean; paid_through: string | null; grace_days: number | null; features: { inventory: boolean; reports: boolean; whatsapp: boolean } | null };

export function SubscriptionGate({ children }: { children: React.ReactNode }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState('');
  const pathname = normalizePathname(usePathname());

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/subscription/status', { cache: 'no-store' });
        if (response.ok && active) setAccess((await response.json()) as Access);
      } catch {
        // The local API may be starting; keep the last known access state.
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const exportData = async () => {
    setError('');
    try {
      const response = await api.get('/db/export');
      const blob = new Blob([JSON.stringify(response.data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dawn-cafe-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError('Sign in as an owner with database access to export data.');
    }
  };

  const isAuth = pathname.startsWith('/auth/');
  if (!access?.locked || isAuth) {
    const unavailable = access?.features?.inventory === false && pathname === '/inventory'
      ? 'Inventory'
      : access?.features?.reports === false && pathname.startsWith('/dashboard')
        ? 'Sales reports'
        : access?.features?.whatsapp === false && pathname === '/whatsapp'
          ? 'WhatsApp'
        : null;
    if (unavailable) return <main className="flex min-h-screen items-center justify-center bg-background p-6"><div className="max-w-md rounded-2xl border border-border bg-card p-8 text-card-foreground"><h1 className="mb-3 text-2xl font-semibold">{unavailable} is not included</h1><p className="text-muted-foreground">Contact your Dawn provider to add this feature to the café subscription.</p></div></main>;
    return <>{access?.state === 'grace' && <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950" role="status">Subscription payment is overdue. Local POS access will pause after {access.grace_days} grace days.</div>}{children}</>;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-8 text-card-foreground shadow-lg">
        <p className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">Dawn Cafe System</p>
        <h1 className="mb-3 text-3xl font-semibold">Café access paused</h1>
        <p className="mb-6 text-muted-foreground">This café’s subscription is {access.state}. Contact your Dawn provider to renew or resolve the account. Orders, billing, and kitchen actions are paused on this installation.</p>
        {access.paid_through && <p className="mb-6 text-sm">Paid through: {access.paid_through} (UTC)</p>}
        <button type="button" onClick={() => void exportData()} className="min-h-11 rounded-lg bg-primary px-5 text-primary-foreground">Download data export</button>
        {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
      </div>
    </main>
  );
}
