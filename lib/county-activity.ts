import 'server-only';
import { getLeadsSince, getClaims, isLeadHidden, isTestLead, rethrowIfSheetsConfigured } from './sheets';
import { slugifyCounty } from './utils';

/**
 * Activitatea reală pe județ, pentru titlul și primul paragraf al paginilor de
 * județ și de oraș (15 dec 2026, din raportul de vizibilitate).
 *
 * De ce: la „panouri fotovoltaice brasov” stăteam pe locul ~10, iar deasupra
 * noastră erau site-uri cu o cifră de activitate în titlu („17 instalatori AFM
 * verificați. Cere ofertă gratuită.”, „63 de proiecte, evaluare 4,7”). Titlul
 * nostru număra firmele din listă, adică inventarul. Cererile venite din județ
 * sunt singura cifră pe care n-o are nimeni altcineva.
 *
 * „Preluate” = cereri cu cel puțin o revendicare, nu „contactate” (vezi
 * comentariul de pe home: contactarea n-o putem susține).
 */
export const ACTIVITY_DAYS = 90;
/** Sub pragul ăsta cifra nu intră în titlu: 2 cereri în 90 de zile vinde împotriva noastră. */
export const MIN_CERERI_TITLU = 5;

export interface CountyActivity {
  cereri: number;
  preluate: number;
  /** Mediana puterii cerute, în kW; null sub 3 valori. */
  putereTipica: number | null;
}

// O singură citire pentru toate paginile randate în același proces (build-ul
// randează ~45 de pagini de județ și oraș; cota Sheets e de 60 de citiri pe minut).
const MEMO_MS = 10 * 60_000;
let memo: { at: number; p: Promise<Map<string, CountyActivity>> } | null = null;

async function load(): Promise<Map<string, CountyActivity>> {
  const since = new Date(Date.now() - ACTIVITY_DAYS * 86_400_000);
  const [leads, claims] = await Promise.all([getLeadsSince(since), getClaims()]);
  const claimed = new Set(claims.map((c) => c.leadId));
  const acc = new Map<string, { cereri: number; preluate: number; kw: number[] }>();
  for (const l of leads) {
    if (isLeadHidden(l) || isTestLead(l) || !l.judet) continue;
    const key = slugifyCounty(l.judet);
    const a = acc.get(key) ?? { cereri: 0, preluate: 0, kw: [] };
    a.cereri++;
    if (claimed.has(l.timestamp)) a.preluate++;
    const kw = parseFloat(String(l.putere).replace(',', '.'));
    if (kw > 0 && kw < 10_000) a.kw.push(kw);
    acc.set(key, a);
  }
  const out = new Map<string, CountyActivity>();
  for (const [k, a] of acc) {
    const kw = a.kw.sort((x, y) => x - y);
    const putereTipica = kw.length >= 3 ? Math.round(kw[Math.floor(kw.length / 2)]) : null;
    out.set(k, { cereri: a.cereri, preluate: a.preluate, putereTipica });
  }
  return out;
}

/** Fail-open: fără credențiale Sheets (build local) întoarce null și paginile rămân pe varianta veche. */
export async function getCountyActivity(county: string): Promise<CountyActivity | null> {
  try {
    if (!memo || Date.now() - memo.at > MEMO_MS) {
      const p = load();
      memo = { at: Date.now(), p };
      p.catch(() => {
        memo = null;
      });
    }
    return (await memo.p).get(slugifyCounty(county)) ?? null;
  } catch (err) {
    console.error('[county-activity] failed:', err);
    rethrowIfSheetsConfigured(err);
    return null;
  }
}

/** Activitatea care merită arătată în titlu, altfel null. */
export function titleActivity(a: CountyActivity | null): CountyActivity | null {
  return a && a.cereri >= MIN_CERERI_TITLU ? a : null;
}
