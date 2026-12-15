import Link from 'next/link';
import Markdown from '@/components/ui/Markdown';
import {
  STARE,
  VERDICT,
  lunaScurta,
  nr,
  ziScurta,
  type Actiune,
  type Raport,
  type StareActiune,
} from '@/lib/rapoarte-vizibilitate-shared';

// Raportul lunar de vizibilitate, citit de Radu (16 dec 2026): unde suntem, ce
// pași am propus, care s-au făcut și dacă au mișcat cifra. Doar citire; datele
// le scrie rutina lunară. Componenta e aceeași la gaseste-dentist.ro (/panou/rapoarte), cu excepția
// stilului pentru Markdown (acolo nu e pluginul typography);
// dacă o schimbi, copiaz-o și acolo.

interface Props {
  /** Toate rapoartele, cel mai vechi primul. */
  rapoarte: Raport[];
  /** Luna aleasă (AAAA-LL). */
  luna: string;
  /** Adresa paginii, fără query: „/admin/rapoarte/vizibilitate”. */
  baza: string;
}

const ORDINE_STARE: StareActiune[] = ['facut', 'in_lucru', 'de_facut', 'renuntat'];

export default function RaportVizibilitateView({ rapoarte, luna, baza }: Props) {
  const idx = rapoarte.findIndex((r) => r.luna === luna);
  const r = rapoarte[idx];
  const prev = idx > 0 ? rapoarte[idx - 1] : null;
  const panaAici = rapoarte.slice(0, idx + 1);

  // Click-uri: ultima lună întreagă față de cea dinainte.
  const intregi = r.google.lunar.filter((l) => !l.partial);
  const ultima = intregi.at(-1);
  const penultima = intregi.at(-2);
  const delta = ultima && penultima ? Math.round(((ultima.clickuri - penultima.clickuri) / penultima.clickuri) * 100) : null;

  const aeoCitati = r.aeo?.intrebari.filter((q) => q.citat).length ?? 0;
  const aeoTotal = r.aeo?.intrebari.length ?? 0;
  const aeoAnterior = prev?.aeo
    ? prev.aeo.intrebari.filter((q) => q.citat).length
    : r.aeo?.data_anterior
      ? r.aeo.intrebari.filter((q) => q.anterior).length
      : null;

  // Pașii din toate rapoartele până la luna aleasă. Starea e cea de azi.
  const actiuni = panaAici.flatMap((rap) => rap.actiuni.map((a) => ({ ...a, din: rap.luna })));
  const facute = actiuni.filter((a) => a.stare === 'facut').length;
  const active = actiuni.filter((a) => a.stare !== 'renuntat').length;
  const meritat = actiuni.filter((a) => a.verdict === 'mai_bine').length;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Raport lunar · {r.site}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Vizibilitate pe Google și în ChatGPT</h1>
          <p className="mt-1 text-sm text-slate-500">
            Rulat pe {ziScurta(r.rulat_la)} {r.rulat_la.slice(0, 4)}. Următorul raport compară cu acesta.
          </p>
        </div>
        <nav className="flex flex-wrap gap-1.5" aria-label="Luna raportului">
          {rapoarte.map((x) => (
            <Link
              key={x.luna}
              href={`${baza}?luna=${x.luna}`}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${
                x.luna === luna ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {lunaScurta(x.luna)}
            </Link>
          ))}
        </nav>
      </header>

      {/* Cifrele de urmărit: casete simple, nu butoane. */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra
          eticheta="Click-uri din Google"
          valoare={ultima ? nr(ultima.clickuri) : '–'}
          sub={ultima ? lunaScurta(ultima.luna) : ''}
          schimbare={delta !== null && penultima ? `${delta > 0 ? '+' : ''}${delta}% față de ${lunaScurta(penultima.luna).split(' ')[0]}` : undefined}
          bun={delta !== null ? delta >= 0 : undefined}
        />
        <Cifra
          eticheta="Citați de ChatGPT"
          valoare={r.aeo ? `${aeoCitati} din ${aeoTotal}` : '–'}
          sub={r.aeo ? `întrebări, ${ziScurta(r.aeo.data)}` : 'nerulat luna asta'}
          schimbare={aeoAnterior !== null ? `înainte: ${aeoAnterior} din ${aeoTotal}` : undefined}
          bun={aeoAnterior !== null ? aeoCitati >= aeoAnterior : undefined}
        />
        <Cifra
          eticheta="Căutări urmărite pe prima pagină"
          valoare={`${r.cautari.filter((c) => c.pozitie <= 10).length} din ${r.cautari.length}`}
          sub="poziția medie 10 sau mai bine"
          schimbare={
            prev
              ? `înainte: ${prev.cautari.filter((c) => c.pozitie <= 10).length} din ${prev.cautari.length}`
              : r.cautari.length
                ? `${nr(r.cautari.reduce((s, c) => s + c.impresii, 0))} afișări în 4 săptămâni`
                : undefined
          }
        />
        <Cifra
          eticheta="Pași făcuți"
          valoare={`${facute} din ${active}`}
          sub="din toate rapoartele"
          schimbare={meritat ? `${meritat} au mișcat cifra` : 'efectul se vede la raportul următor'}
          bun={meritat ? true : undefined}
        />
      </section>

      {r.rezumat.length > 0 && (
        <section className="rounded-2xl bg-slate-900 p-5 text-white">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-amber-300">Pe scurt</h2>
          <ol className="mt-3 space-y-2">
            {r.rezumat.map((t, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-snug">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-xs font-bold text-slate-900">
                  {i + 1}
                </span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <Sectiune titlu="Pașii propuși și ce s-a ales de ei" sub="Starea de azi a fiecărui pas, din toate rapoartele. Efectul se judecă pe cifra din dreapta, la data verificării.">
        <div className="space-y-6">
          {ORDINE_STARE.map((st) => {
            const lista = actiuni.filter((a) => a.stare === st);
            if (!lista.length) return null;
            return (
              <div key={st}>
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                  <span className={`h-2 w-2 rounded-full ${STARE[st].dot}`} />
                  {STARE[st].label} <span className="font-normal text-slate-400">{lista.length}</span>
                </h3>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
                  {lista.map((a) => (
                    <ActiuneRand key={a.id} a={a} arataLuna={panaAici.length > 1} />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Sectiune>

      <div className="grid gap-8 lg:grid-cols-5">
        <Sectiune titlu="Click-uri din Google, pe lună" sub="Search Console" className="lg:col-span-3">
          <Bare lunar={r.google.lunar} />
          {r.google.indexate && (
            <p className="mt-3 text-sm text-slate-500">
              Indexate: {nr(r.google.indexate.da)} din {nr(r.google.indexate.total)} de pagini din sitemap.
            </p>
          )}
        </Sectiune>
        {r.concurenti && r.concurenti.length > 0 && (
          <Sectiune titlu="Cine ne bate" sub="și de ce" className="lg:col-span-2">
            <ul className="space-y-2">
              {r.concurenti.map((c) => (
                <li key={c.nume} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
                  <p className="text-sm font-semibold text-slate-900">
                    {c.nume} <span className="font-normal text-slate-400">· {c.unde}</span>
                  </p>
                  <p className="mt-0.5 text-sm text-slate-600">{c.de_ce}</p>
                </li>
              ))}
            </ul>
          </Sectiune>
        )}
      </div>

      {r.autoritate && r.autoritate.domenii.length > 0 && (
        <Sectiune
          titlu="Autoritatea domeniului"
          sub={`Rank DataForSEO 0–100 (echivalentul „DR”), la ${ziScurta(r.autoritate.data)}. Crește cu linkurile de pe alte site-uri.`}
        >
          <Tabel>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Domeniu</th>
                <th className="px-3 py-2 text-right font-medium">Rank</th>
                <th className="px-3 py-2 text-right font-medium">Luna trecută</th>
                <th className="px-3 py-2 text-right font-medium">Domenii cu link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...r.autoritate.domenii]
                .sort((a, b) => (b.rank ?? -1) - (a.rank ?? -1))
                .map((d) => {
                  const inainte = prev?.autoritate?.domenii.find((x) => x.domeniu === d.domeniu)?.rank;
                  const dif = d.rank != null && inainte != null ? d.rank - inainte : null;
                  return (
                    <tr key={d.domeniu} className={d.noi ? 'bg-amber-50/60' : undefined}>
                      <td className={`px-3 py-2 ${d.noi ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                        {d.domeniu}
                        {d.noi && <span className="ml-1 text-xs font-normal text-slate-500">(noi)</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-slate-900">{d.rank ?? '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                        {inainte ?? '–'}
                        {dif !== null && dif !== 0 && (
                          <span className={dif > 0 ? 'ml-1 text-emerald-700' : 'ml-1 text-red-700'}>
                            {dif > 0 ? `+${dif}` : dif}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {d.domenii_referinta !== undefined ? nr(d.domenii_referinta) : '–'}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </Tabel>
        </Sectiune>
      )}

      {r.cautari.length > 0 && (
        <Sectiune titlu="Căutările urmărite" sub="Poziția medie în Google, la fiecare raport. Mai mic e mai bine; sub 10 înseamnă prima pagină.">
          <Tabel>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Căutare</th>
                <th className="px-3 py-2 font-medium">Afișări</th>
                {panaAici.map((p) => (
                  <th key={p.luna} className="px-3 py-2 text-right font-medium">
                    {lunaScurta(p.luna)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.cautari.map((c) => (
                <tr key={c.cautare}>
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-900">{c.cautare}</p>
                    <p className="text-xs text-slate-500">{c.pagina}</p>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-slate-600">{nr(c.impresii)}</td>
                  {panaAici.map((p, i) => {
                    const poz = p.cautari.find((x) => x.cautare === c.cautare)?.pozitie;
                    const inainte = i > 0 ? panaAici[i - 1].cautari.find((x) => x.cautare === c.cautare)?.pozitie : undefined;
                    const cls =
                      poz === undefined || inainte === undefined
                        ? 'text-slate-700'
                        : poz < inainte - 0.5
                          ? 'text-emerald-700 font-semibold'
                          : poz > inainte + 0.5
                            ? 'text-red-700'
                            : 'text-slate-700';
                    return (
                      <td key={p.luna} className={`px-3 py-2 text-right tabular-nums ${cls}`}>
                        {poz === undefined ? '–' : poz.toLocaleString('ro-RO', { maximumFractionDigits: 1 })}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </Tabel>
        </Sectiune>
      )}

      {r.aeo && (
        <Sectiune titlu="Întrebările puse la ChatGPT" sub="Ne citează sau nu, la fiecare rulare, și cine e citat în locul nostru.">
          <Tabel>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Întrebarea</th>
                {!prev && r.aeo.data_anterior && <th className="px-3 py-2 text-center font-medium">{ziScurta(r.aeo.data_anterior)}</th>}
                {panaAici
                  .filter((p) => p.aeo)
                  .map((p) => (
                    <th key={p.luna} className="px-3 py-2 text-center font-medium">
                      {ziScurta(p.aeo!.data)}
                    </th>
                  ))}
                <th className="px-3 py-2 font-medium">Cine e citat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {r.aeo.intrebari.map((q) => (
                <tr key={q.id}>
                  <td className="px-3 py-2">
                    <span className="mr-2 font-mono text-xs text-slate-400">{q.id}</span>
                    <span className="text-slate-900">{q.intrebare}</span>
                  </td>
                  {!prev && r.aeo!.data_anterior && (
                    <td className="px-3 py-2 text-center">
                      <Bifa da={q.anterior} />
                    </td>
                  )}
                  {panaAici
                    .filter((p) => p.aeo)
                    .map((p) => {
                      const x = p.aeo!.intrebari.find((y) => y.id === q.id);
                      return (
                        <td key={p.luna} className="px-3 py-2 text-center">
                          <Bifa da={x?.citat} loc={x?.loc} />
                        </td>
                      );
                    })}
                  <td className="px-3 py-2 text-sm text-slate-600">{q.castiga ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </Tabel>
        </Sectiune>
      )}

      {r.rutine && r.rutine.length > 0 && (
        <Sectiune titlu="Ce se schimbă la rutine">
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {r.rutine.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Sectiune>
      )}

      {r.markdown && (
        <details className="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Raportul întreg, cu toate tabelele și sursele</summary>
          <div className="prose prose-slate prose-sm mt-4 max-w-none">
            <Markdown content={r.markdown} />
          </div>
        </details>
      )}
      {r.surse && <p className="text-xs text-slate-400">Surse: {r.surse}</p>}
    </div>
  );
}

function Sectiune({ titlu, sub, className = '', children }: { titlu: string; sub?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={className}>
      <h2 className="text-lg font-semibold text-slate-900">{titlu}</h2>
      {sub && <p className="mb-3 mt-0.5 text-sm text-slate-500">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Cifra({ eticheta, valoare, sub, schimbare, bun }: { eticheta: string; valoare: string; sub: string; schimbare?: string; bun?: boolean }) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-xs font-medium text-slate-500">{eticheta}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{valoare}</p>
      <p className="text-xs text-slate-500">{sub}</p>
      {schimbare && (
        <p className={`mt-2 text-xs font-medium ${bun === undefined ? 'text-slate-500' : bun ? 'text-emerald-700' : 'text-red-700'}`}>{schimbare}</p>
      )}
    </div>
  );
}

function ActiuneRand({ a, arataLuna }: { a: Actiune & { din: string }; arataLuna: boolean }) {
  const v = a.verdict ? VERDICT[a.verdict] : null;
  return (
    <li className="grid gap-3 p-4 md:grid-cols-[1fr_minmax(0,18rem)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${STARE[a.stare].cls}`}>{STARE[a.stare].label}</span>
          {a.leverage && <span className="text-xs text-slate-500">impact {a.leverage}{a.efort ? ` · efort ${a.efort}` : ''}</span>}
          {arataLuna && <span className="text-xs text-slate-400">din {lunaScurta(a.din)}</span>}
        </div>
        <p className="mt-1.5 font-semibold text-slate-900">{a.titlu}</p>
        {a.livrat ? (
          <p className="mt-1 text-sm text-slate-600">{a.livrat}</p>
        ) : (
          a.detaliu && <p className="mt-1 text-sm text-slate-600">{a.detaliu}</p>
        )}
        {(a.facut_la || a.commit) && (
          <p className="mt-1 text-xs text-slate-400">
            {a.facut_la && `Live pe ${ziScurta(a.facut_la)}`}
            {a.commit && <span className="ml-1 font-mono">{a.commit}</span>}
          </p>
        )}
      </div>
      {a.ce_masuram && (
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <p className="text-xs font-medium text-slate-500">{a.ce_masuram}</p>
          {(a.inainte || a.dupa) && (
            <p className="mt-1 text-slate-800">
              {a.inainte ?? '–'} <span className="text-slate-400">→</span> {a.dupa ?? '?'}
            </p>
          )}
          {v && (
            <p className={`mt-1 text-xs font-semibold ${v.cls}`}>
              {v.label}
              {a.verdict === 'de_vazut' && a.verificare_la ? ` pe ${ziScurta(a.verificare_la)}` : ''}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function Bifa({ da, loc }: { da?: boolean; loc?: string }) {
  if (da === undefined) return <span className="text-slate-300">–</span>;
  return da ? (
    <span className="inline-flex flex-col items-center">
      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">DA</span>
      {loc && <span className="mt-0.5 text-[11px] text-slate-500">{loc}</span>}
    </span>
  ) : (
    <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-bold text-red-600">NU</span>
  );
}

function Tabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200">
      <table className="w-full min-w-[36rem] text-sm">{children}</table>
    </div>
  );
}

/** Bare SVG randate pe server: fără bibliotecă de grafice în bundle. */
function Bare({ lunar }: { lunar: Raport['google']['lunar'] }) {
  if (!lunar.length) return null;
  const max = Math.max(...lunar.map((l) => l.clickuri));
  const W = 560;
  const H = 180;
  const gap = 10;
  const bw = (W - gap * (lunar.length - 1)) / lunar.length;
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <svg viewBox={`0 0 ${W} ${H + 36}`} className="w-full" role="img" aria-label="Click-uri din Google pe lună">
        {lunar.map((l, i) => {
          const h = Math.max(2, (l.clickuri / max) * H);
          const x = i * (bw + gap);
          return (
            <g key={l.luna}>
              <rect x={x} y={H - h} width={bw} height={h} rx={4} className={l.partial ? 'fill-amber-200' : 'fill-amber-500'} />
              <text x={x + bw / 2} y={H - h - 5} textAnchor="middle" className="fill-slate-700 text-[11px] font-semibold">
                {nr(l.clickuri)}
              </text>
              <text x={x + bw / 2} y={H + 16} textAnchor="middle" className="fill-slate-500 text-[11px]">
                {lunaScurta(l.luna).split(' ')[0]}
              </text>
              {l.partial && (
                <text x={x + bw / 2} y={H + 30} textAnchor="middle" className="fill-slate-400 text-[10px]">
                  {l.partial}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
