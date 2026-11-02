'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * Pornește ofertele prin platformă pentru o firmă (rollout progresiv, 2 nov 2026).
 * Firma nepornită nu vede nimic nou; cea oprită nu mai poate trimite, dar ofertele
 * deja trimise rămân la client.
 */
export default function OfferAccess({
  label,
  emails,
  since,
}: {
  /** Numele firmei sau adresa, pentru mesajul de confirmare. */
  label: string;
  emails: string[];
  /** ISO dacă e pornită, altfel gol. */
  since: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    const on = !since;
    const question = on
      ? `Pornești ofertele pentru ${label}?\n\n` +
        '• vede „Trimite oferta” pe cererile cu datele clientului deblocate\n' +
        '• clientul primește email la fiecare ofertă trimisă\n\n' +
        'O poți opri oricând.'
      : `Oprești ofertele pentru ${label}?\n\nNu mai poate trimite oferte noi. Cele deja trimise rămân la client.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/portal/oferte', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails, on }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Eroare ${res.status}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Eroare');
    } finally {
      setBusy(false);
    }
  }

  const day = since
    ? new Date(since).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' })
    : '';

  return (
    <>
      {since && <span className="font-semibold text-emerald-700">Oferte pornite din {day}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle()}
        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-slate-400 disabled:opacity-50"
      >
        {busy ? '…' : since ? 'Oprește ofertele' : 'Pornește ofertele'}
      </button>
      {error && <span className="w-full text-[11px] text-red-700">{error}</span>}
    </>
  );
}
