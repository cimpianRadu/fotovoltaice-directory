'use client';

import { useMemo, useState } from 'react';
import { trackEvent } from '@/lib/analytics';

/**
 * Județele în care firma vrea să fie anunțată prin email la fiecare cerere nouă.
 *
 * Un singur criteriu ales de firmă, județul, la cererea instalatorilor care
 * ofertează: la volumul din august (5-6 cereri pe săptămână în toată țara), un
 * filtru pe urgență sau pe putere ar fi stins alertele cu totul. Detaliile care
 * contează la ofertare (finanțare, termen, putere) sunt în email, nu în filtru.
 *
 * Din 13 nov 2026 alerta imediată pleacă doar pe cererile gata de ofertă
 * (lib/lead-readiness): la ~2,5 cereri pe zi, firmele au cerut mai puține
 * emailuri cu oameni care așteaptă un program sau doar se informează. Regula e
 * a noastră, nu o setare; textul de mai jos spune doar ce primește firma.
 *
 * Din 25 nov 2026 alertele pleacă la cel mult două adrese ale firmei, ultimele
 * care au salvat județele (lib/sheets → firmAlertAddresses). Colegul care vrea
 * să le primească apasă „Trimite-le și la mine”: salvează aceleași județe de pe
 * adresa lui, iar adresa cea mai veche din cele două iese.
 */
export default function PortalCountyAlerts({
  counties,
  initial,
  current,
  alertTo: initialAlertTo,
}: {
  counties: string[];
  initial: string[];
  /** Adresa cu care e logat colegul. */
  current: string;
  /** Adresele firmei la care pleacă alertele, cea mai recentă prima. */
  alertTo: string[];
}) {
  const [alertTo, setAlertTo] = useState(initialAlertTo);
  const [selected, setSelected] = useState<string[]>(initial);
  const [saved, setSaved] = useState<string[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(initial.length === 0);

  const dirty = useMemo(() => {
    if (selected.length !== saved.length) return true;
    const set = new Set(saved);
    return selected.some((c) => !set.has(c));
  }, [selected, saved]);

  function toggle(county: string) {
    setSelected((prev) =>
      prev.includes(county) ? prev.filter((c) => c !== county) : [...prev, county],
    );
  }

  async function save(list: string[] = selected) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/portal/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counties: list }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Eroare la salvare');
      const next: string[] = Array.isArray(json.counties) ? json.counties : selected;
      setSelected(next);
      setSaved(next);
      // Cine salvează intră primul la alertele firmei; cea mai veche adresă iese.
      setAlertTo((prev) => [current, ...prev.filter((e) => e !== current)].slice(0, 2));
      trackEvent('portal_alerts_saved', { counties: next.length });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare la salvare');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="alerte" className="mb-8 scroll-mt-24 rounded-xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4 max-sm:flex-wrap max-sm:items-center max-sm:gap-y-2">
        <div className="max-sm:contents">
          <h2 className="font-semibold text-gray-900">Alerte pe județ</h2>
          <p className="mt-1 text-sm text-gray-600 leading-relaxed max-sm:order-1 max-sm:mt-0 max-sm:w-full">
            Bifează județele în care lucrezi. Primești email pe loc la cererile la care clientul
            plătește din banii lui sau prin credit și vrea montajul în cel mult trei luni, și la
            toate cererile comerciale. Pe celelalte le găsești în feed și în rezumatul de luni.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="shrink-0 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition-colors hover:border-secondary/40 hover:text-secondary-dark"
        >
          {open ? 'Ascunde' : 'Schimbă'}
        </button>
      </div>

      {saved.length > 0 && alertTo.includes(current) && (
        <p className="mt-3 text-sm text-gray-700">
          Primești alerte pentru: <strong>{saved.join(', ')}</strong>
        </p>
      )}
      {saved.length > 0 && !alertTo.includes(current) && (
        <div className="mt-3 text-sm text-gray-700">
          <p>
            Firma primește alerte pentru: <strong>{saved.join(', ')}</strong>. Ajung pe email la{' '}
            <strong>{alertTo.join(' și ')}</strong>, nu la fiecare coleg.
          </p>
          <button
            type="button"
            onClick={() => save(saved)}
            disabled={busy}
            className="mt-2 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition-colors hover:border-secondary/40 hover:text-secondary-dark disabled:opacity-50"
          >
            {busy ? 'Salvez…' : 'Trimite-le și la mine'}
          </button>
          {error && !open && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </div>
      )}
      {saved.length === 0 && !open && (
        <p className="mt-3 text-sm text-gray-500">
          Niciun județ bifat, deci nu primești nicio alertă.
        </p>
      )}

      {open && (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {counties.map((county) => {
              const active = selected.includes(county);
              return (
                <button
                  key={county}
                  type="button"
                  onClick={() => toggle(county)}
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-2.5 text-[13px] font-medium transition-colors sm:py-1.5 sm:text-xs ${
                    active
                      ? 'border-secondary bg-secondary text-white'
                      : 'border-border bg-white text-gray-600 hover:border-secondary/40 hover:text-secondary-dark'
                  }`}
                >
                  {county}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => save()}
              disabled={busy || !dirty}
              className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50 sm:py-2"
            >
              {busy ? 'Salvez…' : 'Salvează județele'}
            </button>
            <span className="text-xs text-gray-500">
              {selected.length === 0
                ? 'Niciun județ bifat = fără alerte.'
                : `${selected.length} ${selected.length === 1 ? 'județ bifat' : 'județe bifate'}`}
            </span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="text-xs text-gray-400 underline hover:text-gray-600 hover:no-underline"
              >
                golește
              </button>
            )}
          </div>

          {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
          {!error && !dirty && saved.length > 0 && (
            <p className="mt-3 text-xs text-gray-400">Salvat. Alertele pleacă la fiecare cerere gata de ofertă.</p>
          )}
        </>
      )}
    </div>
  );
}
