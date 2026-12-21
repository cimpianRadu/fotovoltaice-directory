import 'server-only';
import { db } from '@/lib/db';
import type { Raport } from '@/lib/rapoarte-vizibilitate-shared';

/** Toate rapoartele lunare, cel mai vechi primul. Tabelul: migrarea 027. */
export async function getRapoarteVizibilitate(): Promise<Raport[]> {
  const rows = (await db()`SELECT to_char(luna, 'YYYY-MM') AS luna, raport FROM rapoarte_vizibilitate ORDER BY luna`) as {
    luna: string;
    raport: Raport;
  }[];
  return rows.map((r) => ({ ...r.raport, luna: r.luna }));
}
