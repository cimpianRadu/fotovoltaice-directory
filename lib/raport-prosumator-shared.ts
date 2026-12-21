// Raportul de prosumator (8 dec 2026), partea fără secrete: ce știu și
// formularul, și serverul. Partea cu baza și tokenul e în `raport-prosumator.ts`.

/**
 * Câte rapoarte gratuite oferim în test. Rapoartele le facem de mână, deci
 * plafonul e real: după el, cererile intră pe lista de așteptare.
 */
export const LOCURI_GRATUITE = 20;

/** Factura vine des ca PDF de la furnizor; captura invertorului e o poză. */
export const RAPORT_FISIER_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];

export const RAPORT_FISIER_MAX_BYTES = 12 * 1024 * 1024;

/** Pe tip: câteva pagini de factură sau câteva capturi, nu mai mult. */
export const RAPORT_FISIERE_MAX = 4;

export type TipFisier = 'factura' | 'invertor';

export const TIPURI_FISIER: TipFisier[] = ['factura', 'invertor'];

export function raportPrefix(id: string, tip: TipFisier): string {
  return `rapoarte/${id}/${tip}/`;
}

export function isRaportPath(pathname: string, id: string, tip?: TipFisier): boolean {
  if (tip) return pathname.startsWith(raportPrefix(id, tip));
  return TIPURI_FISIER.some((t) => pathname.startsWith(raportPrefix(id, t)));
}

/** Numele fișierului, curățat, cu extensia păstrată. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) : '';
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'fisier'}${ext ? `.${ext}` : ''}`;
}

/** Puterile din butoane. „Altă putere” deschide câmpul liber. */
export const PUTERI_RAPIDE = [3, 5, 6, 8, 10];

export function validEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/**
 * Ghidurile citite de cei care au deja panouri, unde apare bannerul raportului
 * (components/RaportProsumatorCta). Stă aici, nu în componentă: o componentă
 * 'use client' nu poate exporta valori către pagina de server.
 */
export const RAPORT_GUIDES = new Set([
  'legea-160-2026-prosumatori-compensare-lunara-gaz-surplus',
  'compensare-prosumator-2026-ppc-eon-electrica-hidroelectrica-premier',
  'pret-kw-prosumator-2026-per-furnizor-eon-hidro-ppc-electrica-premier',
  'contract-prosumator-2026-ordinul-anre-67-ce-semnezi-cand-primesti-banii',
  'prosumator-hidroelectrica-2026-contract-pret-surplus-ordinul-anre-67',
  'citire-contor-prosumator-2026-coduri-afisaj-contor-inteligent',
  'curatare-spalare-panouri-fotovoltaice-2026-cost-interval',
  'productie-panouri-fotovoltaice-iarna-2026-pvgis-zapada-orientare',
  'baterie-la-sistem-fotovoltaic-existent-cost-invertor-casa-verde-2026',
]);
