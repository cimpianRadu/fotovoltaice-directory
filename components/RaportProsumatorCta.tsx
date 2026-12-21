'use client';

import Link from 'next/link';
import { trackEvent } from '@/lib/analytics';

// Bannerul raportului de prosumator (8 dec 2026), în ghidurile citite de cei
// care au deja panouri (compensare, preț surplus, contract, contor, curățare,
// producție). Stă după a doua secțiune, nu în locul butonului de cerere de
// ofertă: cererile rămân drumul principal. `sursa` = slug-ul ghidului.
// Ghidurile pe care apare: RAPORT_GUIDES din lib/raport-prosumator-shared.

export default function RaportProsumatorCta({ sursa }: { sursa: string }) {
  const href = `/raport-prosumator?sursa=${encodeURIComponent(sursa)}`;
  return (
    <aside className="mb-12 rounded-xl border border-secondary/20 bg-slate-50 p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-secondary">Aveți deja panouri?</p>
      <p className="mt-1 text-lg font-bold text-gray-900">Aflați câți lei v-au adus luna asta</p>
      <p className="mt-1 text-sm text-gray-700">
        Trimiteți factura de curent și o captură din aplicația invertorului. Vă facem gratuit raportul:
        lei câștigați, dacă produc normal pentru zona dumneavoastră și când vă recuperați investiția.
        Avem 20 de rapoarte gratuite.
      </p>
      <Link
        href={href}
        onClick={() => trackEvent('raport_cta_click', { sursa })}
        className="mt-3 inline-block rounded-lg bg-secondary px-4 py-2 text-sm font-semibold text-white hover:bg-secondary-dark"
      >
        Vreau raportul gratuit
      </Link>
    </aside>
  );
}
