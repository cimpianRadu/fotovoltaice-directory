// Cererile „programate” (16 dec 2026): clientul a ales montajul peste 3 luni.
//
// De ce: firmele le ocoleau. În ultimele 45 de zile, 16% din cererile „peste 3
// luni” au fost revendicate, față de 47% la „cât mai repede” și la „în 1-3
// luni”, iar în feed încurcau cererile de azi. Acum clientul alege luna
// montajului, cererea stă în lista „Programate” din /cereri (se poate lua și de
// acolo) și intră în feed și la alerte, ca una nouă, cu o lună înainte de luna
// aleasă. Clientul poate muta luna sau cere oferte de acum din email.
//
// Fără importuri: o folosesc formularul, /cereri, ruta de cereri și cronul.

export const LUNI = [
  'ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
  'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie',
] as const;

/** Prima lună din formular: „peste 3 luni” de azi. */
export const LUNA_MIN_OFFSET = 3;
/** Câte luni arată formularul. */
export const LUNI_IN_FORMULAR = 10;

/** „AAAA-LL” din an și lună (lună 0-11, poate depăși 11). */
function ym(year: number, month0: number): string {
  const y = year + Math.floor(month0 / 12);
  const m = ((month0 % 12) + 12) % 12;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

function parts(luna: string): { year: number; month0: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(luna || '');
  if (!m) return null;
  const month0 = Number(m[2]) - 1;
  if (month0 < 0 || month0 > 11) return null;
  return { year: Number(m[1]), month0 };
}

/** Ziua de azi la București, „AAAA-LL-ZZ”. */
export function todayBucharest(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Europe/Bucharest' });
}

/** Luna de azi la București, „AAAA-LL”. */
export function currentMonth(now = new Date()): string {
  return todayBucharest(now).slice(0, 7);
}

/** Luna mutată cu `n` luni. */
export function addMonths(luna: string, n: number): string {
  const p = parts(luna);
  return p ? ym(p.year, p.month0 + n) : '';
}

export function isLuna(luna: string): boolean {
  return parts(luna) !== null;
}

/** „martie 2027”. */
export function lunaLabel(luna: string): string {
  const p = parts(luna);
  return p ? `${LUNI[p.month0]} ${p.year}` : '';
}

/** „martie”, fără an. */
export function lunaScurta(luna: string): string {
  const p = parts(luna);
  return p ? LUNI[p.month0] : '';
}

/** Lunile din formular și de pe pagina de schimbare: de la +3 luni, zece la rând. */
export function lunaOptions(now = new Date()): { value: string; label: string }[] {
  const start = addMonths(currentMonth(now), LUNA_MIN_OFFSET);
  return Array.from({ length: LUNI_IN_FORMULAR }, (_, i) => {
    const value = addMonths(start, i);
    const label = lunaLabel(value);
    return { value, label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}

/** Luna pe care o poate alege clientul: de luna viitoare până peste doi ani. */
export function isLunaAleasaValida(luna: string, now = new Date()): boolean {
  if (!isLuna(luna)) return false;
  const cur = currentMonth(now);
  return luna > cur && luna <= addMonths(cur, 24);
}

/** Luna pusă când clientul n-a ales (formular vechi, cereri de dinainte): 3 luni de la data dată. */
export function lunaImplicita(iso: string): string {
  return addMonths(currentMonth(new Date(iso)), LUNA_MIN_OFFSET);
}

/** Ziua în care cererea intră în feed și la alerte: 1 ale lunii dinainte, „AAAA-LL-01”. */
export function dataIntrare(luna: string): string {
  const prev = addMonths(luna, -1);
  return prev ? `${prev}-01` : '';
}

/** „1 februarie”, cu anul doar când nu e anul de azi. */
export function dataIntrareLabel(luna: string, now = new Date()): string {
  const d = dataIntrare(luna);
  if (!d) return '';
  const p = parts(d.slice(0, 7))!;
  const an = String(p.year) === todayBucharest(now).slice(0, 4) ? '' : ` ${p.year}`;
  return `1 ${LUNI[p.month0]}${an}`;
}

/**
 * Cererea stă în lista „Programate”: termenul „peste 3 luni”, o lună aleasă și
 * încă neintrată în feed. Iese la data intrării (cronul), când clientul cere
 * oferte de acum (termenul se schimbă) sau când luna e deja aproape.
 */
export function isProgramata(l: { termen?: string; lunaMontaj?: string; programataInFeedLa?: string }): boolean {
  return l.termen === 'peste-3-luni' && isLuna(l.lunaMontaj || '') && !l.programataInFeedLa;
}
