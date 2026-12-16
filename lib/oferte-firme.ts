import 'server-only';
import { db } from '@/lib/db';

// Ofertele publice ale firmelor de montaj, pentru pagina /oferte-panouri-fotovoltaice.
// Sursa e istoricul lunar de prețuri (migrările 023–024, scripts/istoric-preturi.mjs,
// rutina `istoric-preturi-fotovoltaice` pe 15): doar ofertele `bun`, cu montaj și
// TVA verificate. Numele firmelor rămân interne, ca în /admin/rapoarte/preturi-firme:
// pe pagină apar puterea, echipamentele și prețul.

/** Pachetele afișate, în ordinea în care le caută oamenii. */
// Intervalele și unitățile legate (U+2060, spațiu fix), ca „5–6 kW” să nu se rupă pe rând în tabel.
export const PACHETE_PUBLICE: { cheie: string; titlu: string; scurt: string }[] = [
  { cheie: 'sistem-5kw', titlu: 'Sistem 5\u2060–\u20606\u00a0kW cu montaj, fără baterie', scurt: 'Sistem 5\u2060–\u20606\u00a0kW' },
  { cheie: 'sistem-10kw', titlu: 'Sistem 10 kW cu montaj, fără baterie', scurt: 'Sistem 10\u00a0kW' },
  { cheie: 'sistem-5kw-baterie-10kwh', titlu: 'Sistem 5\u2060–\u20606\u00a0kW cu baterie de 10\u00a0kWh', scurt: '5\u2060–\u20606\u00a0kW + baterie 10\u00a0kWh' },
  { cheie: 'sistem-5kw-baterie-16kwh', titlu: 'Sistem 5\u2060–\u20606\u00a0kW cu baterie de 15\u2060–\u206016\u00a0kWh', scurt: '5\u2060–\u20606\u00a0kW + baterie 15\u2060–\u206016\u00a0kWh' },
  { cheie: 'baterie-16kwh-invertor', titlu: 'Baterie 15\u2060–\u206016\u00a0kWh cu invertor, pentru panourile existente', scurt: 'Baterie 15\u2060–\u206016\u00a0kWh + invertor' },
];

/** Sub atâtea firme, un pachet nu se publică: ar descrie firmele, nu piața. */
export const PRAG_FIRME = 4;

const MARCI = [
  'Deye', 'Huawei', 'Solis', 'Fronius', 'Sigenergy', 'SigenStor', 'Livoltek', 'Victron', 'Pylontech',
  'Dyness', 'Midea', 'Growatt', 'Sungrow', 'GoodWe', 'Canadian Solar', 'Trina', 'JA Solar', 'Longi',
  'Felicity', 'Steltec', 'ZYC', 'Austrian Solar', 'Jinko', 'SMA',
];

export interface OfertaPublica {
  kwp: number | null;
  kwh: number | null;
  faza: 'monofazat' | 'trifazat' | null;
  echipamente: string[];
  pret: number;
}
export interface PachetPublic {
  cheie: string;
  titlu: string;
  scurt: string;
  oferte: OfertaPublica[];
  min: number;
  mediana: number;
  max: number;
}
export interface OfertePublice {
  luna: string;
  cititLa: string;
  tva: number | null;
  firme: number;
  pachete: PachetPublic[];
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function faza(nume: string): OfertaPublica['faza'] {
  if (/trifaz/i.test(nume)) return 'trifazat';
  if (/monofaz/i.test(nume)) return 'monofazat';
  return null;
}

function echipamente(nume: string): string[] {
  const gasite = MARCI.filter((m) => new RegExp(`\\b${m}\\b`, 'i').test(nume));
  // SigenStor e produsul Sigenergy: o singură marcă pe rând.
  return gasite.includes('Sigenergy') ? gasite.filter((m) => m !== 'SigenStor') : gasite.map((m) => (m === 'SigenStor' ? 'Sigenergy' : m));
}

/**
 * Ultima lună din istoric. `null` când baza nu e configurată (build local fără
 * .env). O eroare de citire se aruncă: pe ISR, Next păstrează pagina veche.
 */
export async function getOfertePublice(): Promise<OfertePublice | null> {
  if (!process.env.DATABASE_URL) return null;
  const sql = db();
  const ultima = (await sql`SELECT to_char(max(luna), 'YYYY-MM-DD') AS l FROM preturi_oferte WHERE status = 'bun'`) as { l: string | null }[];
  if (!ultima[0]?.l) return null;
  const luna = ultima[0].l;
  const chei = PACHETE_PUBLICE.map((p) => p.cheie);

  const [rows, citit, tva] = await Promise.all([
    // Cea mai ieftină ofertă a fiecărei firme pe pachet, ca o firmă cu multe variante
    // să nu umple singură tabelul (aceeași regulă ca în raportul din admin).
    sql`SELECT DISTINCT ON (o.pachet, s.firma) o.pachet, s.firma, o.nume, o.kwp, o.kwh, o.pret_cu_tva
      FROM preturi_oferte o JOIN preturi_surse s ON s.id = o.sursa_id
      WHERE o.luna = ${luna} AND s.activa AND o.status = 'bun' AND o.pachet = ANY(${chei})
      ORDER BY o.pachet, s.firma, o.pret_cu_tva`,
    sql`SELECT to_char(max(p.luat_la) AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM-DD') AS d
      FROM preturi_pagini p JOIN preturi_surse s ON s.id = p.sursa_id WHERE p.luna = ${luna} AND s.activa AND p.status = 'ok'`,
    sql`SELECT cota FROM tva_lunar WHERE luna = ${luna}`,
  ]);

  const pePachet = new Map<string, { firma: string; o: OfertaPublica }[]>();
  for (const r of rows as { pachet: string; firma: string; nume: string; kwp: string | null; kwh: string | null; pret_cu_tva: string }[]) {
    const lista = pePachet.get(r.pachet) ?? [];
    lista.push({
      firma: r.firma,
      o: {
        kwp: r.kwp === null ? null : Number(r.kwp),
        kwh: r.kwh === null ? null : Number(r.kwh),
        faza: faza(r.nume),
        echipamente: echipamente(r.nume),
        pret: Math.round(Number(r.pret_cu_tva)),
      },
    });
    pePachet.set(r.pachet, lista);
  }

  const firme = new Set<string>();
  const pachete: PachetPublic[] = [];
  for (const def of PACHETE_PUBLICE) {
    const lista = pePachet.get(def.cheie) ?? [];
    if (lista.length < PRAG_FIRME) continue;
    lista.forEach((x) => firme.add(x.firma));
    const oferte = lista.map((x) => x.o).sort((a, b) => a.pret - b.pret);
    const preturi = oferte.map((o) => o.pret);
    pachete.push({ ...def, oferte, min: preturi[0], mediana: mediana(preturi), max: preturi[preturi.length - 1] });
  }

  const lunaStr = luna.slice(0, 7);
  return {
    luna: lunaStr,
    cititLa: (citit as { d: string | null }[])[0]?.d ?? `${lunaStr}-15`,
    // `tva_lunar.cota` e fracție (0.21); pe pagină se scrie în procente.
    tva: (tva as { cota: string }[])[0] ? Math.round(Number((tva as { cota: string }[])[0].cota) * 100) : null,
    firme: firme.size,
    pachete,
  };
}
