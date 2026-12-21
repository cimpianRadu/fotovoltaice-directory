// Regulile ofertelor urcate de firme din portal, partea fără secrete: limite,
// tipuri și forma căilor din Blob. Importată și de formularul din portal, ca
// browserul și serverul să aibă aceleași valori (ca la lead-photos-shared).

/** Câte fișiere are o ofertă. De obicei unul; uneori oferta plus fișa tehnică. */
export const OFFER_MAX_FILES = 5;

/** 15 MB pe fișier: un PDF de ofertă cu poze din simulare trece ușor de 5 MB. */
export const OFFER_MAX_BYTES = 15 * 1024 * 1024;

/** PDF-ul e regula; pozele acoperă oferta fotografiată sau trimisă pe WhatsApp. */
export const OFFER_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/** Folderul ofertelor unei cereri în Blob. Ca la poze: leadId nu se reconstruiește din cale. */
export function offerPrefix(leadId: string): string {
  return `oferte/${leadId.replace(/[:.]/g, '-')}/`;
}

export function isOfferPath(pathname: string, leadId: string): boolean {
  return pathname.startsWith(offerPrefix(leadId)) && !pathname.includes('..');
}

export function safeOfferName(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .slice(-80);
  return clean || 'oferta.pdf';
}

export interface OfferFile {
  pathname: string;
  name: string;
  size: number;
  contentType: string;
}

export function fileSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace('.0', '').replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Valoarea scrisă de firmă, în lei. Pe românește „31.500” înseamnă treizeci și una
 * de mii: citit cu Number(), clientul vedea „32 lei” (prins la test, 21 dec 2026).
 * Null dacă nu e o sumă de ofertă, ca să întrebăm, nu să ghicim.
 */
export function parseLei(raw: string): number | null {
  const s = raw.replace(/\s|lei|ron/gi, '');
  let n = NaN;
  const mii = /^(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (mii) n = Number(`${mii[1].replace(/[.,]/g, '')}.${mii[2] ?? 0}`);
  else if (/^\d+(?:[.,]\d{1,2})?$/.test(s)) n = Number(s.replace(',', '.'));
  return n >= 100 && n <= 100_000_000 ? n : null;
}

/** Puterea în kW: „10”, „10,5” sau „10.5 kWp”. */
export function parseKw(raw: string): number | null {
  const s = raw.replace(/\s|kwp?/gi, '');
  const n = /^\d+(?:[.,]\d{1,3})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  return n > 0 && n <= 100_000 ? n : null;
}

export const VALOARE_ERROR = 'Scrie valoarea în lei, de exemplu 31.500.';
export const PUTERE_ERROR = 'Scrie puterea în kW, de exemplu 10 sau 10,5.';
