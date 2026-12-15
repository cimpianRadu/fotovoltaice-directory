import Link from 'next/link';
import { getPreturiFirme, numePachet } from '@/lib/admin-preturi';
import { lunaScurta, nr } from '@/lib/rapoarte-vizibilitate-shared';

export const dynamic = 'force-dynamic';

// Prețurile afișate de firmele de montaj, lună de lună (rutina
// `istoric-preturi-fotovoltaice`, pe 15 ale lunii). Până pe 16 dec 2026 stăteau
// doar în Neon, fără pagină. Pragul pentru un grafic publicat: minimum 4 firme
// într-un pachet; primul se propune din martie 2027.

const lei = (n: number) => `${nr(Math.round(n))} lei`;

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

export default async function PreturiFirmePage({ searchParams }: { searchParams: Promise<{ luna?: string }> }) {
  const { luna } = await searchParams;
  const d = await getPreturiFirme(luna);
  if (!d) return <p className="text-sm text-slate-600">Nicio lună salvată încă.</p>;

  const publicabile = d.pachete.filter((p) => p.firme.length >= 4);
  const mici = d.pachete.filter((p) => p.firme.length < 4);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Istoric lunar · pe 15 ale lunii</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Prețurile firmelor de montaj</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Prețuri totale cu montaj, aduse la TVA-ul lunii{d.tva ? ` (${Math.round(d.tva.cota * 100)}%)` : ''}. La fiecare firmă intră
            cea mai ieftină ofertă din pachet. Comparăm doar aceeași ofertă de la aceeași firmă. Numele firmelor rămân interne.
          </p>
        </div>
        <nav className="flex flex-wrap gap-1.5" aria-label="Luna">
          {d.luni.map((l) => (
            <Link
              key={l}
              href={`/admin/rapoarte/preturi-firme?luna=${l}`}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${
                l === d.luna ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {lunaScurta(l)}
            </Link>
          ))}
        </nav>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra eticheta="Pagini citite" valoare={`${d.pagini.ok} din ${d.pagini.total}`} sub={d.pagini.probleme.length ? `${d.pagini.probleme.length} cu probleme` : 'toate cu bine'} />
        <Cifra eticheta="Firme cu prețuri clare" valoare={String(d.firmeBune)} sub={`${d.firmeInPachete} în pachetele urmărite`} />
        <Cifra eticheta="Pachete de publicat" valoare={String(publicabile.length)} sub="cu minimum 4 firme" />
        <Cifra eticheta="Schimbări de preț" valoare={String(d.schimbari.length)} sub={d.luni.length > 1 ? 'pe aceeași ofertă' : 'de la luna a doua'} />
      </section>

      <section>
        <h2 className="text-lg font-semibold text-slate-900">Pe pachete</h2>
        <p className="mb-3 mt-0.5 text-sm text-slate-500">Bara arată plaja de prețuri; linia neagră e mijlocul.</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {publicabile.map((p) => {
            const v = p.firme.map((f) => f.pret);
            const min = v[0];
            const max = v.at(-1)!;
            const mid = mediana(v);
            const pct = (x: number) => (max === min ? 50 : ((x - min) / (max - min)) * 100);
            return (
              <div key={p.cheie} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{numePachet(p.cheie)}</h3>
                  <span className="text-xs text-slate-500">{p.firme.length} firme</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {lei(min)} – {lei(max)}, la mijloc <span className="font-semibold text-slate-900">{lei(mid)}</span>
                </p>
                <div className="relative mt-3 h-2 rounded-full bg-amber-100">
                  {v.map((x, i) => (
                    <span key={i} className="absolute top-0 h-2 w-1 -translate-x-1/2 rounded-full bg-amber-500" style={{ left: `${pct(x)}%` }} />
                  ))}
                  <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 bg-slate-900" style={{ left: `${pct(mid)}%` }} />
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-medium text-slate-500">Firmele</summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {p.firme.map((f) => (
                      <li key={f.firma} className="flex justify-between gap-3">
                        <a href={f.url} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-slate-700 hover:underline" title={f.nume}>
                          {f.firma} <span className="text-slate-400">· {f.nume}</span>
                        </a>
                        <span className="shrink-0 tabular-nums text-slate-900">{lei(f.pret)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            );
          })}
        </div>
        {mici.length > 0 && (
          <p className="mt-3 text-sm text-slate-500">
            Sub 4 firme, deci încă nepublicabile:{' '}
            {mici.map((p) => `${numePachet(p.cheie)} (${p.firme.length})`).join(', ')}.
          </p>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold text-slate-900">Scumpiri și ieftiniri</h2>
        {d.schimbari.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">
            {d.luni.length > 1 ? 'Nicio schimbare pe aceeași ofertă față de luna trecută.' : 'Prima lună salvată: schimbările apar de la a doua citire (15 ian 2027).'}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-medium">Firma și oferta</th>
                  <th className="px-3 py-2 text-right font-medium">Înainte (fără TVA)</th>
                  <th className="px-3 py-2 text-right font-medium">Acum</th>
                  <th className="px-3 py-2 text-right font-medium">Diferență</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.schimbari.map((s, i) => {
                  const dif = ((s.nou - s.vechi) / s.vechi) * 100;
                  return (
                    <tr key={i}>
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-900">{s.firma}</p>
                        <p className="text-xs text-slate-500">{s.nume}</p>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {lei(s.vechi)} <span className="text-xs text-slate-400">{lunaScurta(s.lunaVeche)}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-900">{lei(s.nou)}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${dif > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                        {dif > 0 ? '+' : ''}
                        {dif.toLocaleString('ro-RO', { maximumFractionDigits: 1 })}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {d.pagini.probleme.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold text-slate-900">Pagini cu probleme</h2>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">
              {d.pagini.probleme.map((p) => (
                <li key={p.url}>
                  <span className="font-medium">{p.firma}</span> · {p.status} {p.eroare && <span className="text-slate-500">({p.eroare})</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {d.deoparte.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold text-slate-900">Oferte lăsate deoparte</h2>
            <p className="mt-0.5 text-sm text-slate-500">Nu intră în cifre: prețul nu se poate aduce la aceeași bază.</p>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">
              {d.deoparte.map((x) => (
                <li key={x.motiv} className="flex justify-between gap-3">
                  <span>{x.motiv}</span>
                  <span className="tabular-nums text-slate-500">{x.n}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {d.tva && <p className="text-xs text-slate-400">TVA-ul lunii: {d.tva.sursa}</p>}
    </div>
  );
}

function Cifra({ eticheta, valoare, sub }: { eticheta: string; valoare: string; sub: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-xs font-medium text-slate-500">{eticheta}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{valoare}</p>
      <p className="text-xs text-slate-500">{sub}</p>
    </div>
  );
}
