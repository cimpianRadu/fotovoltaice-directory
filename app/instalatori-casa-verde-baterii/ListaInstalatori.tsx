'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import SearchableSelect from '@/components/ui/SearchableSelect';

export interface RandInstalator {
  nume: string;
  judet: string;
  /** Doar la firmele care au pagină pe platformă. */
  slug?: string;
  oras?: string;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const PRIMELE = 40;

/**
 * Lista AFM a instalatorilor aprobați la Casa Verde Baterii, cu filtru pe județ și căutare.
 * Toate rândurile sunt în HTML (pentru Google); fără filtru se văd primele 40, restul la un tap.
 * Firmele noastre stau primele în fiecare județ, cu link spre pagina lor.
 */
export default function ListaInstalatori({ randuri, judete }: { randuri: RandInstalator[]; judete: string[] }) {
  const [judet, setJudet] = useState('');
  const [q, setQ] = useState('');
  const [toate, setToate] = useState(false);

  const filtrate = useMemo(() => {
    const cauta = fold(q.trim());
    return randuri.filter((r) => (!judet || r.judet === judet) && (!cauta || fold(r.nume).includes(cauta)));
  }, [randuri, judet, q]);

  const filtru = !!judet || !!q.trim();
  const vizibile = filtru || toate ? filtrate.length : PRIMELE;
  const peSite = filtrate.filter((r) => r.slug).length;

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2 mb-4">
        <SearchableSelect
          name="judet"
          ariaLabel="Județul"
          placeholder="Toate județele"
          options={judete.map((j) => ({ value: j, label: j }))}
          value={judet}
          onValueChange={setJudet}
        />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Caută firma după nume"
          aria-label="Caută firma după nume"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          className="w-full h-11 rounded-lg border border-border bg-white px-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
      </div>

      <p className="text-sm text-gray-600 mb-3" aria-live="polite">
        {filtrate.length} {filtrate.length === 1 ? 'firmă' : filtrate.length >= 20 ? 'de firme' : 'firme'}
        {judet ? ` cu sediul în ${judet === 'București' ? 'București' : `județul ${judet}`}` : ''}
        {peSite > 0 && <>, dintre care {peSite} cu pagină verificată la noi</>}
      </p>
      {judet && peSite === 0 && filtrate.length > 0 && (
        <p className="text-sm text-gray-700 mb-3">
          Multe firme montează și în afara județului sediului.{' '}
          <Link href="/cere-oferta?segment=rezidential&sursa=instalatori-casa-verde-baterii" className="text-primary-dark underline">
            Cereți oferte
          </Link>{' '}
          și le primiți de la firmele care lucrează în județul dumneavoastră.
        </p>
      )}

      {filtrate.length === 0 ? (
        <p className="text-sm text-gray-500 py-6">Nicio firmă cu acest nume pe lista AFM.</p>
      ) : (
        <ol className="divide-y divide-border rounded-xl border border-border bg-white">
          {filtrate.map((r, i) => (
            <li
              key={`${r.nume}-${r.judet}`}
              className={`flex items-center justify-between gap-3 px-4 py-3 ${i >= vizibile ? 'hidden' : ''}`}
            >
              <div className="min-w-0">
                {r.slug ? (
                  <Link href={`/firme/${r.slug}`} className="font-medium text-gray-900 hover:text-primary-dark">
                    {r.nume}
                  </Link>
                ) : (
                  <span className="text-gray-800">{r.nume}</span>
                )}
                <p className="text-xs text-gray-500">
                  {r.oras && r.oras !== r.judet ? `${r.oras}, ${r.judet}` : r.judet}
                </p>
              </div>
              {r.slug && (
                <Link
                  href={`/firme/${r.slug}`}
                  className="shrink-0 inline-flex items-center min-h-10 px-3 rounded-lg text-xs font-semibold bg-primary/10 text-primary-dark hover:bg-primary/20"
                >
                  Vezi firma
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}

      {!filtru && !toate && filtrate.length > PRIMELE && (
        <button
          type="button"
          onClick={() => setToate(true)}
          className="mt-3 w-full min-h-11 rounded-lg border border-border bg-white text-sm font-medium text-gray-700 hover:border-primary/30"
        >
          Vezi toată lista ({filtrate.length})
        </button>
      )}
    </div>
  );
}
