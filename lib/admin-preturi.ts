import 'server-only';
import { db } from '@/lib/db';

// Istoricul lunar al prețurilor afișate de firmele de montaj (migrările 023–024,
// scris de scripts/istoric-preturi.mjs, rutina `istoric-preturi-fotovoltaice` pe
// 15 ale lunii). Aici doar citim pentru /admin/rapoarte/preturi-firme. Numele
// firmelor rămân interne.

export interface PretFirma {
  firma: string;
  url: string;
  nume: string;
  pret: number;
}
export interface Pachet {
  cheie: string;
  firme: PretFirma[];
}
export interface Schimbare {
  firma: string;
  nume: string;
  lunaVeche: string;
  vechi: number;
  nou: number;
}
export interface LunaPreturi {
  luna: string;
  luni: string[];
  pagini: { ok: number; total: number; probleme: { firma: string; url: string; status: string; eroare: string }[] };
  firmeBune: number;
  firmeInPachete: number;
  pachete: Pachet[];
  schimbari: Schimbare[];
  deoparte: { motiv: string; n: number }[];
  tva: { cota: number; sursa: string } | null;
}

export async function getPreturiFirme(luna?: string): Promise<LunaPreturi | null> {
  const sql = db();
  const luni = ((await sql`SELECT DISTINCT to_char(luna, 'YYYY-MM') AS l FROM preturi_pagini ORDER BY 1`) as { l: string }[]).map((r) => r.l);
  if (!luni.length) return null;
  const l = luna && luni.includes(luna) ? luna : luni.at(-1)!;
  const zi = `${l}-01`;

  const [pagini, firme, rows, schimbari, deoparte, tva] = await Promise.all([
    // Doar sursele active: o pagină scoasă din urmărire nu mai intră în „pagini citite”.
    sql`SELECT p.status, p.eroare, s.firma, s.url FROM preturi_pagini p JOIN preturi_surse s ON s.id = p.sursa_id WHERE p.luna = ${zi} AND s.activa`,
    sql`SELECT DISTINCT s.firma, (o.pachet IS NOT NULL) AS in_pachet FROM preturi_oferte o JOIN preturi_surse s ON s.id = o.sursa_id
      WHERE o.luna = ${zi} AND s.activa AND o.status = 'bun'`,
    // Cea mai ieftină ofertă a fiecărei firme pe pachet, ca o firmă cu 20 de variante să nu dea singură rezultatul.
    sql`SELECT DISTINCT ON (o.pachet, s.firma) o.pachet, s.firma, s.url, o.nume, o.pret_cu_tva FROM preturi_oferte o
      JOIN preturi_surse s ON s.id = o.sursa_id WHERE o.luna = ${zi} AND s.activa AND o.status = 'bun' AND o.pachet IS NOT NULL
      ORDER BY o.pachet, s.firma, o.pret_cu_tva`,
    sql`SELECT s.firma, o.nume, to_char(v.luna, 'YYYY-MM') AS luna_veche, v.pret_fara_tva AS vechi, o.pret_fara_tva AS nou
      FROM preturi_oferte o JOIN preturi_surse s ON s.id = o.sursa_id
      JOIN LATERAL (SELECT luna, pret_fara_tva FROM preturi_oferte x WHERE x.sursa_id = o.sursa_id AND x.cheie = o.cheie AND x.status = 'bun' AND x.luna < o.luna ORDER BY x.luna DESC LIMIT 1) v ON true
      WHERE o.luna = ${zi} AND s.activa AND o.status = 'bun' AND o.moneda = 'RON' AND abs(v.pret_fara_tva - o.pret_fara_tva) > 1
      ORDER BY abs(v.pret_fara_tva - o.pret_fara_tva) DESC`,
    sql`SELECT motiv, count(*)::int AS n FROM preturi_oferte WHERE luna = ${zi} AND status <> 'bun' GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    sql`SELECT cota, sursa FROM tva_lunar WHERE luna = ${zi}`,
  ]);

  const pePachet = new Map<string, PretFirma[]>();
  for (const r of rows as { pachet: string; firma: string; url: string; nume: string; pret_cu_tva: string }[]) {
    const lista = pePachet.get(r.pachet) ?? [];
    lista.push({ firma: r.firma, url: r.url, nume: r.nume, pret: Number(r.pret_cu_tva) });
    pePachet.set(r.pachet, lista);
  }
  const pachete = [...pePachet.entries()]
    .map(([cheie, f]) => ({ cheie, firme: f.sort((a, b) => a.pret - b.pret) }))
    .sort((a, b) => b.firme.length - a.firme.length);

  const p = pagini as { status: string; eroare: string; firma: string; url: string }[];
  const f = firme as { firma: string; in_pachet: boolean }[];
  const t = (tva as { cota: string; sursa: string }[])[0];
  return {
    luna: l,
    luni,
    pagini: { ok: p.filter((x) => x.status === 'ok').length, total: p.length, probleme: p.filter((x) => x.status !== 'ok') },
    firmeBune: new Set(f.map((x) => x.firma)).size,
    firmeInPachete: new Set(f.filter((x) => x.in_pachet).map((x) => x.firma)).size,
    pachete,
    schimbari: (schimbari as { firma: string; nume: string; luna_veche: string; vechi: string; nou: string }[]).map((s) => ({
      firma: s.firma,
      nume: s.nume,
      lunaVeche: s.luna_veche,
      vechi: Number(s.vechi),
      nou: Number(s.nou),
    })),
    deoparte: deoparte as { motiv: string; n: number }[],
    tva: t ? { cota: Number(t.cota), sursa: t.sursa } : null,
  };
}

/** „sistem-5kw-baterie-10kwh” → „Sistem 5 kW + baterie 10 kWh”. */
export function numePachet(cheie: string): string {
  const s = cheie
    .replace(/^sistem-(\d+)kw/, 'Sistem $1 kW')
    .replace(/^baterie-(\d+)kwh/, 'Baterie $1 kWh')
    .replace(/-baterie-(\d+)kwh/, ' + baterie $1 kWh')
    .replace(/-invertor$/, ' + invertor');
  return s;
}
