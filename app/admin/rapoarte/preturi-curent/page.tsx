import fs from 'node:fs';
import path from 'node:path';
import { nr, ziScurta } from '@/lib/rapoarte-vizibilitate-shared';

// Ofertele-tip de curent din comparatorul ANRE, o fotografie pe săptămână
// (scripts/snapshot-preturi-furnizori.mjs, rutina `snapshot-preturi-furnizori`).
// Fișierele stau în repo (date publice), deci pagina se randează la build: se
// actualizează odată cu deploy-ul care aduce fotografia nouă.
export const dynamic = 'force-static';

interface Snapshot {
  data: string;
  zone: Record<string, string>;
  rezumat: { profil: string; zona: string; oferte: number; min: number | null; mediana: number | null }[];
  coloane: string[];
  oferte: (string | number | null)[][];
}

const PROFILURI = [
  { cheie: 'casnic-150', titlu: 'Casnic, 150 kWh pe lună' },
  { cheie: 'noncasnic-1000', titlu: 'Firmă, 1.000 kWh pe lună' },
];

function citeste(): Snapshot[] {
  const dir = path.join(process.cwd(), 'data', 'istoric-preturi-furnizori');
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Snapshot);
}

const leiKwh = (n: number | null | undefined) => (n == null ? '–' : n.toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

function mediana(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

export default function PreturiCurentPage() {
  const snaps = citeste();
  if (!snaps.length) return <p className="text-sm text-slate-600">Nicio fotografie încă.</p>;
  const ultim = snaps.at(-1)!;
  const primul = snaps[0];
  const col = (s: Snapshot, nume: string) => s.coloane.indexOf(nume);

  // Pe furnizor: cea mai mică ofertă finală (casnic), în orice zonă, la fiecare fotografie.
  function minimPeFurnizor(s: Snapshot, profil: string) {
    const [ip, ifz, ipf] = [col(s, 'profil'), col(s, 'furnizor'), col(s, 'pret_final')];
    const m = new Map<string, number>();
    for (const o of s.oferte) {
      const p = o[ipf] as number | null;
      if (o[ip] !== profil || !p || p <= 0) continue;
      const f = String(o[ifz]);
      if (!m.has(f) || p < m.get(f)!) m.set(f, p);
    }
    return m;
  }
  const numarOferte = (s: Snapshot, furnizor: string) => s.oferte.filter((o) => o[col(s, 'furnizor')] === furnizor).length;
  const ultimMin = minimPeFurnizor(ultim, 'casnic-150');
  const furnizori = [...ultimMin.keys()].sort((a, b) => numarOferte(ultim, b) - numarOferte(ultim, a)).slice(0, 12);
  const serii = snaps.map((s) => minimPeFurnizor(s, 'casnic-150'));

  return (
    <div className="space-y-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">O fotografie pe săptămână · comparatorul ANRE</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Prețul curentului, pe furnizori</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Prețul final pe kWh (energie, distribuție, taxe), din ofertele-tip publice. {snaps.length} fotografii, din {ziScurta(primul.data)} până pe{' '}
          {ziScurta(ultim.data)} {ultim.data.slice(0, 4)}. Graficul pentru ghiduri are sens de pe la 3 luni de date (feb 2027).
        </p>
      </header>

      {PROFILURI.map((p) => (
        <section key={p.cheie}>
          <h2 className="text-lg font-semibold text-slate-900">{p.titlu}</h2>
          <p className="mb-3 mt-0.5 text-sm text-slate-500">Lei pe kWh: cea mai mică ofertă și mijlocul ofertelor, pe zone de distribuție.</p>
          <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-medium">Zona</th>
                  {snaps.map((s) => (
                    <th key={s.data} className="px-3 py-2 text-right font-medium">
                      {ziScurta(s.data)}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-right font-medium">Oferte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.values(ultim.zone).map((zona) => (
                  <tr key={zona}>
                    <td className="px-3 py-2 font-medium text-slate-900">{zona}</td>
                    {snaps.map((s, i) => {
                      const r = s.rezumat.find((x) => x.profil === p.cheie && x.zona === zona);
                      const inainte = i > 0 ? snaps[i - 1].rezumat.find((x) => x.profil === p.cheie && x.zona === zona) : undefined;
                      const cls =
                        r?.mediana == null || inainte?.mediana == null
                          ? 'text-slate-800'
                          : r.mediana > inainte.mediana + 0.005
                            ? 'text-red-700'
                            : r.mediana < inainte.mediana - 0.005
                              ? 'text-emerald-700'
                              : 'text-slate-800';
                      return (
                        <td key={s.data} className="px-3 py-2 text-right tabular-nums">
                          <span className="text-slate-500">{leiKwh(r?.min)}</span> <span className="text-slate-300">/</span>{' '}
                          <span className={`font-medium ${cls}`}>{leiKwh(r?.mediana)}</span>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                      {ultim.rezumat.find((x) => x.profil === p.cheie && x.zona === zona)?.oferte ?? '–'}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-900">Toată țara</td>
                  {snaps.map((s) => {
                    const r = s.rezumat.filter((x) => x.profil === p.cheie);
                    const min = Math.min(...r.map((x) => x.min ?? Infinity));
                    return (
                      <td key={s.data} className="px-3 py-2 text-right tabular-nums">
                        <span className="text-slate-500">{leiKwh(Number.isFinite(min) ? min : null)}</span> <span className="text-slate-300">/</span>{' '}
                        <span className="font-semibold text-slate-900">{leiKwh(mediana(r.map((x) => x.mediana).filter((x): x is number => x != null)))}</span>
                      </td>
                    );
                  })}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-xs text-slate-400">Fiecare celulă: minimul / mijlocul. Verde = mijlocul a scăzut față de săptămâna dinainte, roșu = a crescut.</p>
        </section>
      ))}

      <section>
        <h2 className="text-lg font-semibold text-slate-900">Furnizorii mari, casnic</h2>
        <p className="mb-3 mt-0.5 text-sm text-slate-500">Cea mai ieftină ofertă a fiecăruia, în oricare zonă, lei pe kWh. Primii 12 după numărul de oferte.</p>
        <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Furnizor</th>
                {snaps.map((s) => (
                  <th key={s.data} className="px-3 py-2 text-right font-medium">
                    {ziScurta(s.data)}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Schimbare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {furnizori.map((f) => {
                const prima = serii.find((m) => m.has(f))?.get(f);
                const acum = ultimMin.get(f);
                const dif = prima && acum ? ((acum - prima) / prima) * 100 : null;
                return (
                  <tr key={f}>
                    <td className="px-3 py-2 font-medium text-slate-900">{f}</td>
                    {serii.map((m, i) => (
                      <td key={snaps[i].data} className="px-3 py-2 text-right tabular-nums text-slate-700">
                        {leiKwh(m.get(f))}
                      </td>
                    ))}
                    <td
                      className={`px-3 py-2 text-right font-semibold tabular-nums ${
                        dif === null || Math.abs(dif) < 0.5 ? 'text-slate-400' : dif > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {dif === null ? '–' : `${dif > 0 ? '+' : ''}${dif.toLocaleString('ro-RO', { maximumFractionDigits: 1 })}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-1.5 text-xs text-slate-400">
          Ultima fotografie: {nr(ultim.oferte.length)} de oferte, {new Set(ultim.oferte.map((o) => o[col(ultim, 'furnizor')])).size} furnizori.
        </p>
      </section>
    </div>
  );
}
