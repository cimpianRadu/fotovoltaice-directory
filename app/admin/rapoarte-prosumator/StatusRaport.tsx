'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

const ACTIUNI: { status: 'loc' | 'asteptare' | 'trimis' | 'renuntat'; label: string }[] = [
  { status: 'trimis', label: 'Raport trimis' },
  { status: 'loc', label: 'Dă-i loc' },
  { status: 'asteptare', label: 'Pe așteptare' },
  { status: 'renuntat', label: 'Renunțat' },
];

export default function StatusRaport({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function set(next: string) {
    setBusy(true);
    try {
      await fetch('/api/admin/raport-prosumator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: next }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {ACTIUNI.filter((a) => a.status !== status).map((a) => (
        <button
          key={a.status}
          type="button"
          disabled={busy}
          onClick={() => set(a.status)}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-500 disabled:opacity-50"
        >
          {a.label}
        </button>
      ))}
    </div>
  );
}
