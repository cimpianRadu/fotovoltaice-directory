'use client';

import { useEffect } from 'react';
import { setPortalTab, usePortalTab, type PortalTab } from '@/lib/portal-tab';

/**
 * Portalul, pe taburi. Pe ecran lat: cererile, setările (alerte și colegi) și
 * condițiile, cu cardul contului deasupra. Pe telefon (21 dec 2026) taburile stau
 * în bara de jos (components/portal/PortalNav): lista de clienți începe din
 * primul rând al ecranului, iar contul, colegii și condițiile sunt sub „Cont”.
 */
export default function PortalTabs({
  claimsCount,
  settingsBadge,
  account,
  reserved,
  claims,
  alerts,
  settings,
  conditii,
}: {
  claimsCount: number;
  /** Punct de atenție pe tabul de setări: niciun județ bifat = nicio alertă. */
  settingsBadge: boolean;
  /** Cardul contului: mereu sus pe ecran lat, sub „Cont” pe telefon. */
  account: React.ReactNode;
  /** Cererile ținute pentru abonament, deasupra listei. */
  reserved?: React.ReactNode;
  claims: React.ReactNode;
  alerts: React.ReactNode;
  settings: React.ReactNode;
  conditii: React.ReactNode;
}) {
  const tab = usePortalTab();

  // Ancora exactă (#adrese din emailuri) se derulează după ce tabul s-a randat.
  useEffect(() => {
    const scroll = () => {
      const id = window.location.hash.slice(1);
      if (id === 'alerte' || id === 'adrese') {
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
      }
    };
    scroll();
    window.addEventListener('hashchange', scroll);
    return () => window.removeEventListener('hashchange', scroll);
  }, []);

  /** Pe ce taburi se vede o secțiune, separat pe telefon și pe ecran lat. */
  const on = (phone: PortalTab[], wide: PortalTab[]) =>
    `${phone.includes(tab) ? '' : 'max-sm:hidden'} ${wide.includes(tab) ? '' : 'sm:hidden'}`;
  const all: PortalTab[] = ['cereri', 'alerte', 'cont', 'conditii'];
  const inSettings = tab === 'alerte' || tab === 'cont';

  const tabClass = (active: boolean) =>
    `flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
      active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
    }`;

  return (
    <>
      <div className={on(['cont', 'conditii'], all)}>{account}</div>
      {reserved && <div className={`mb-3 sm:mb-0 sm:mt-5 ${on(['cereri'], all)}`}>{reserved}</div>}

      {/* Lipit sub headerul site-ului (h-16): setările rămân la un tap. */}
      <div
        id="setari"
        className="-mx-4 hidden scroll-mt-20 bg-white/95 px-4 backdrop-blur sm:sticky sm:top-16 sm:z-30 sm:mb-5 sm:mt-5 sm:block sm:py-2"
      >
        <div role="tablist" className="flex gap-1 rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cereri'}
            onClick={() => setPortalTab('cereri')}
            className={tabClass(tab === 'cereri')}
          >
            Cererile mele <span className="font-normal text-gray-500">({claimsCount})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inSettings}
            onClick={() => setPortalTab('alerte')}
            className={tabClass(inSettings)}
          >
            <span className="inline-flex items-center gap-1.5">
              Alerte și utilizatori
              {settingsBadge && (
                <span className="h-2 w-2 rounded-full bg-primary" aria-label="de completat" />
              )}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'conditii'}
            onClick={() => setPortalTab('conditii')}
            className={tabClass(tab === 'conditii')}
          >
            Condiții de colaborare
          </button>
        </div>
      </div>

      <div className={on(['cereri'], ['cereri'])}>{claims}</div>
      <div className={on(['alerte'], ['alerte', 'cont'])}>{alerts}</div>
      <div className={`max-sm:mt-5 ${on(['cont', 'conditii'], ['alerte', 'cont'])}`}>{settings}</div>
      <div className={on(['cont', 'conditii'], ['conditii'])}>{conditii}</div>
    </>
  );
}
