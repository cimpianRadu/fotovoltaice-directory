// Formatul raportului lunar de vizibilitate (Google + ChatGPT). Același format
// pe toate proiectele (metoda: ~/Projects/seo-saptamanal/raport-lunar/METODA.md):
// aici stă în Neon, la gaseste-dentist.ro într-un JSON din repo-ul privat.
// Fișierul e identic în ambele proiecte: dacă îl schimbi, copiază-l și acolo.

export type StareActiune = 'facut' | 'in_lucru' | 'de_facut' | 'renuntat';
export type Verdict = 'mai_bine' | 'la_fel' | 'mai_rau' | 'de_vazut';

export interface Actiune {
  /** Stabil de la o lună la alta: „2026-12-1”. */
  id: string;
  titlu: string;
  detaliu?: string;
  leverage?: 'mare' | 'mediu' | 'mic';
  efort?: 'mic' | 'mediu' | 'mare';
  stare: StareActiune;
  facut_la?: string;
  commit?: string;
  /** Ce s-a livrat concret, într-un rând. */
  livrat?: string;
  /** Cifra după care judecăm dacă a mers. */
  ce_masuram?: string;
  inainte?: string;
  dupa?: string;
  verdict?: Verdict;
  verificare_la?: string;
}

export interface LunaGoogle {
  /** AAAA-LL */
  luna: string;
  clickuri: number;
  impresii: number;
  /** Luna e incompletă: „1–13 dec”. */
  partial?: string;
}

export interface CautareUrmarita {
  cautare: string;
  pagina: string;
  impresii: number;
  pozitie: number;
}

export interface IntrebareAeo {
  id: string;
  intrebare: string;
  citat: boolean;
  /** „locul 3 din 4”, „sursa #1”. */
  loc?: string;
  /** Cine e citat în locul nostru sau înaintea noastră. */
  castiga?: string;
  /** Rezultatul de la rularea anterioară (`aeo.data_anterior`), când raportul îl are. */
  anterior?: boolean;
}

/**
 * Autoritatea unui domeniu la data raportului (din 15 dec 2026). `rank` = DataForSEO
 * `backlinks_bulk_ranks` pe scara 0–100 (după câte domenii trimit linkuri și cât de tari sunt ele);
 * e un echivalent al „DR”-ului din Ahrefs, nu aceeași cifră.
 */
export interface Autoritate {
  domeniu: string;
  rank: number | null;
  /** Domenii distincte care trimit linkuri (backlinks_summary). */
  domenii_referinta?: number;
  backlinkuri?: number;
  /** Site-ul nostru. */
  noi?: boolean;
}

export interface Raport {
  /** AAAA-LL */
  luna: string;
  rulat_la: string;
  site: string;
  rezumat: string[];
  surse?: string;
  google: { lunar: LunaGoogle[]; indexate?: { da: number; total: number } };
  cautari: CautareUrmarita[];
  aeo?: { data: string; data_anterior?: string; intrebari: IntrebareAeo[] };
  concurenti?: { nume: string; unde: string; de_ce: string }[];
  /** Fotografia lunii: autoritatea noastră și a concurenților. */
  autoritate?: { data: string; domenii: Autoritate[] };
  actiuni: Actiune[];
  rutine?: string[];
  /** Raportul întreg, pentru citit. */
  markdown?: string;
}

export const STARE: Record<StareActiune, { label: string; cls: string; dot: string }> = {
  facut: { label: 'Făcut', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  in_lucru: { label: 'În lucru', cls: 'bg-sky-50 text-sky-700 ring-sky-200', dot: 'bg-sky-500' },
  de_facut: { label: 'De făcut', cls: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500' },
  renuntat: { label: 'Renunțat', cls: 'bg-slate-100 text-slate-500 ring-slate-200', dot: 'bg-slate-400' },
};

export const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  mai_bine: { label: 'A mers', cls: 'text-emerald-700' },
  la_fel: { label: 'Nicio schimbare', cls: 'text-slate-600' },
  mai_rau: { label: 'Mai rău', cls: 'text-red-700' },
  de_vazut: { label: 'De văzut', cls: 'text-slate-500' },
};

const LUNI = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** „2026-12” → „dec 2026”. */
export function lunaScurta(luna: string): string {
  const [y, m] = luna.split('-');
  return `${LUNI[Number(m) - 1]} ${y}`;
}

/** „2026-12-15” → „15 dec”. */
export function ziScurta(zi: string): string {
  const [, m, d] = zi.split('-');
  return `${Number(d)} ${LUNI[Number(m) - 1]}`;
}

export function nr(n: number): string {
  return n.toLocaleString('ro-RO');
}
