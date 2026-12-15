'use client';

import { useMemo, useState } from 'react';
import CompanyCard from '@/components/company/CompanyCard';
import { type Company, fuzzyMatchCompanyName } from '@/lib/utils-shared';

interface Props {
  /** Firmele cu sediul în județ (sau în oraș, pe paginile de oraș). */
  companies: Company[];
  /** Firmele din alte județe care lucrează și aici (16 dec 2026). */
  others?: Company[];
  county: string;
  /** Titlul grupului al doilea; implicit „Lucrează și în {county}”. */
  othersTitle?: string;
  /** Titlul primului grup, când există și al doilea. */
  localTitle?: string;
}

function Grid({ companies }: { companies: Company[] }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 mb-10">
      {companies.map((company) => (
        <CompanyCard key={company.id} company={company} />
      ))}
    </div>
  );
}

export default function CountyCompanyList({ companies, others = [], county, othersTitle, localTitle }: Props) {
  const [query, setQuery] = useState('');
  const total = companies.length + others.length;

  const [local, extra] = useMemo(() => {
    if (!query.trim()) return [companies, others];
    const m = (c: Company) => fuzzyMatchCompanyName(c.name, query);
    return [companies.filter(m), others.filter(m)];
  }, [companies, others, query]);

  return (
    <>
      <div className="mb-5 max-w-md">
        <div className="relative">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
            />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Caută firmă în ${county}...`}
            className="w-full pl-10 pr-3 py-2.5 text-base sm:text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>
        {query.trim() && (
          <p className="text-xs text-gray-500 mt-2">
            {local.length + extra.length} din {total} firme
          </p>
        )}
      </div>

      {local.length + extra.length === 0 ? (
        <div className="text-center py-10 mb-10">
          <p className="text-gray-500 text-sm">Nicio firmă nu corespunde căutării.</p>
        </div>
      ) : (
        <>
          {local.length > 0 && (
            <>
              {extra.length > 0 && localTitle && (
                <h2 className="text-lg font-bold text-gray-900 mb-4">
                  {localTitle} <span className="text-gray-400 font-normal">({local.length})</span>
                </h2>
              )}
              <Grid companies={local} />
            </>
          )}
          {extra.length > 0 && (
            <>
              <h2 className="text-lg font-bold text-gray-900 mb-1">
                {othersTitle ?? `Lucrează și în ${county}`}{' '}
                <span className="text-gray-400 font-normal">({extra.length})</span>
              </h2>
              <p className="text-sm text-gray-500 mb-4">
                Firme cu sediul în alt județ, care au declarat că montează și aici.
              </p>
              <Grid companies={extra} />
            </>
          )}
        </>
      )}
    </>
  );
}
