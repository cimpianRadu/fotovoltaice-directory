'use client';

import { useState } from 'react';
import { getAnreCodeLabel, type ResolvedCert } from '@/lib/anre-shared';

type Place = 'judet' | 'homepage' | 'anre';

const PLACES: { id: Place; label: string }[] = [
  { id: 'judet', label: 'Pagina județului' },
  { id: 'homepage', label: 'Homepage și ghiduri' },
  { id: 'anre', label: 'Verificare ANRE' },
];

interface PremiumPreviewProps {
  numeFirma: string;
  judet: string;
  website: string;
  anreCerts: ResolvedCert[];
}

/** Locul unei alte firme, ca să se vadă că firma Premium stă deasupra listei. */
function GhostRow() {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 opacity-60">
      <span className="h-8 w-8 shrink-0 rounded-lg bg-gray-100" />
      <span className="flex-1 space-y-1.5">
        <span className="block h-2.5 w-2/5 rounded bg-gray-200" />
        <span className="block h-2 w-1/4 rounded bg-gray-100" />
      </span>
    </div>
  );
}

// Copiază aspectul din PromovateSection, PremiumPoolSection și CompanyCard, cu
// datele din formular.
function PlacementMock({ place, numeFirma, judet, website, anreCerts }: PremiumPreviewProps & { place: Place }) {
  const name = numeFirma.trim() || 'Numele firmei tale';
  const where = judet || 'județul tău';
  const domain = website.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const pool = place === 'homepage';

  return (
    <>
      <div
        className={`rounded-xl border p-4 ${
          pool ? 'border-secondary/20 bg-linear-to-br from-secondary/5 via-white to-primary/5' : 'border-primary/20 bg-primary/5'
        }`}
      >
        <p className="text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">Publicitate</p>
        <p className={`text-xs font-semibold uppercase tracking-wider ${pool ? 'text-secondary-dark' : 'text-primary-dark'}`}>
          ★ {pool ? 'Firme Recomandate' : 'Promovate'}
        </p>
        <p className="text-xs text-gray-500 mt-0.5 mb-3">
          {pool ? 'Instalatori Premium' : place === 'anre' ? 'Firme partenere' : `Firme partenere din ${where}`}
        </p>
        <div className="flex flex-col p-4 rounded-xl border border-border bg-white shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <span className="w-10 h-10 shrink-0 rounded-lg bg-secondary/10 text-secondary-dark font-bold flex items-center justify-center">
              {name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-gray-900 break-words">{name}</p>
              <p className="text-sm text-gray-500">{where}</p>
            </div>
          </div>
          <p className="text-sm text-gray-600 mb-3">
            Descrierea lungă a firmei, cu logo și linkuri social, apare pe profilul complet.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {/* Atestatele apar doar dacă verificarea ANRE de mai sus le-a găsit. */}
            {anreCerts.map((c) => (
              <span
                key={c.code}
                className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 border border-green-200 text-green-800"
              >
                {getAnreCodeLabel(c.code)}
              </span>
            ))}
            {domain && (
              <span className="inline-block max-w-[12rem] truncate px-2 py-0.5 rounded-full text-xs text-gray-600 border border-gray-200">
                {domain}
              </span>
            )}
          </div>
        </div>
      </div>
      {place === 'judet' && (
        <div className="mt-2 space-y-2">
          <GhostRow />
          <GhostRow />
        </div>
      )}
    </>
  );
}

const REPORT_LINES = ['Vizualizări pe profilul tău', 'Click pe telefon', 'Click pe email', 'Click către site-ul tău'];

/** Modelul raportului, ca pe /publicitate/premium: structura, fără cifre inventate. */
function ReportModel({ numeFirma }: { numeFirma: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
      <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">Email lunar</p>
          <p className="text-sm font-semibold text-gray-900 break-words">
            {numeFirma.trim() || 'Numele firmei tale'} · raport luna trecută
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-gray-200 px-2.5 py-0.5 text-[11px] font-semibold text-gray-700">Model</span>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-gray-500">
            <th className="px-4 pt-3 pb-1 text-left font-medium">Ce măsurăm</th>
            <th className="px-2 pt-3 pb-1 text-right font-medium">Luna trecută</th>
            <th className="px-4 pt-3 pb-1 text-right font-medium">Față de luna dinainte</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {REPORT_LINES.map((l) => (
            <tr key={l}>
              <td className="px-4 py-2 text-gray-700">{l}</td>
              <td className="px-2 py-2">
                <span className="ml-auto block h-2.5 w-10 rounded bg-gray-200" />
              </td>
              <td className="px-4 py-2">
                <span className="ml-auto block h-2.5 w-12 rounded bg-primary/30" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500 leading-relaxed">
        Aici vor fi cifrele reale ale firmei tale, din Umami. Dacă o lună a fost slabă, în raport scrie că a fost slabă.
      </p>
    </div>
  );
}

/** Ce primește firma ca Partener Premium: unde apare și ce raport primește. */
export default function PremiumPreview(props: PremiumPreviewProps) {
  const [place, setPlace] = useState<Place>('judet');

  return (
    <div className="space-y-5">
      <div>
        <h4 className="text-sm font-bold text-gray-900">Cum ar arăta firma ta</h4>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Unde apare firma">
          {PLACES.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={place === p.id}
              onClick={() => setPlace(p.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                place === p.id
                  ? 'border-secondary bg-secondary text-white'
                  : 'border-gray-200 bg-white text-gray-700 hover:border-secondary/50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-2xl bg-slate-100 p-3" aria-label="Previzualizare Premium">
          <PlacementMock place={place} {...props} />
        </div>
        <p className="mt-1.5 text-xs text-gray-500">
          Machetă. Dacă sunt mai multe firme Premium, ordinea se schimbă la fiecare încărcare a paginii.
        </p>
      </div>

      <div>
        <h4 className="mb-2 text-sm font-bold text-gray-900">Raportul pe care îl primești lunar</h4>
        <ReportModel numeFirma={props.numeFirma} />
      </div>
    </div>
  );
}
