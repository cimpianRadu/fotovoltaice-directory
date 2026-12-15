#!/usr/bin/env node
/**
 * Raportul lunar de vizibilitate (Google + ChatGPT) în Neon (migrarea 027), citit în
 * /admin/rapoarte/vizibilitate. Formatul: lib/rapoarte-vizibilitate-shared.ts.
 * Fișierul JSON de intrare stă în docs/seo-aeo/ (gitignored: repo-ul e public).
 *
 *   node scripts/raport-vizibilitate.mjs salveaza docs/seo-aeo/2026-12.json
 *   node scripts/raport-vizibilitate.mjs pas 2026-12-3 facut [--commit abc1234] [--livrat "..."] [--la 2026-12-20]
 *   node scripts/raport-vizibilitate.mjs verdict 2026-12-1 mai_bine --dupa "locul 6,4" [--inainte "..."]
 *   node scripts/raport-vizibilitate.mjs arata [2026-12]      pașii și starea lor
 *
 * `salveaza` pe o lună existentă o înlocuiește, dar păstrează starea pașilor deja
 * actualizați cu `pas` / `verdict` (după id), ca o rescriere a raportului să nu-i piardă.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const f = path.join(ROOT, '.env.local');
  const l = existsSync(f) && readFileSync(f, 'utf8').split('\n').find((x) => x.startsWith('DATABASE_URL='));
  if (!l) throw new Error('Lipsește DATABASE_URL.');
  return l.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
}
const sql = neon(databaseUrl());

const STARI = ['facut', 'in_lucru', 'de_facut', 'renuntat'];
const VERDICTE = ['mai_bine', 'la_fel', 'mai_rau', 'de_vazut'];
const CAMPURI_PAS = ['stare', 'facut_la', 'commit', 'livrat', 'inainte', 'dupa', 'verdict', 'verificare_la'];

function opt(nume) {
  const i = process.argv.indexOf(`--${nume}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function valideaza(r) {
  const err = [];
  if (!/^\d{4}-\d{2}$/.test(r.luna ?? '')) err.push('luna: AAAA-LL');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.rulat_la ?? '')) err.push('rulat_la: AAAA-LL-ZZ');
  if (!r.site) err.push('site');
  if (!Array.isArray(r.rezumat)) err.push('rezumat: listă');
  if (!Array.isArray(r.google?.lunar)) err.push('google.lunar: listă');
  if (!Array.isArray(r.cautari)) err.push('cautari: listă');
  if (!Array.isArray(r.actiuni)) err.push('actiuni: listă');
  const ids = new Set();
  for (const a of r.actiuni ?? []) {
    if (!a.id || ids.has(a.id)) err.push(`actiune fără id sau cu id dublu: ${a.id}`);
    ids.add(a.id);
    if (!STARI.includes(a.stare)) err.push(`${a.id}: stare ${a.stare}`);
    if (a.verdict && !VERDICTE.includes(a.verdict)) err.push(`${a.id}: verdict ${a.verdict}`);
  }
  if (err.length) throw new Error(`Raport invalid:\n  ${err.join('\n  ')}`);
}

async function salveaza() {
  const f = process.argv[3];
  if (!f) throw new Error('Folosire: salveaza <fisier.json>');
  const r = JSON.parse(readFileSync(f, 'utf8'));
  if (!r.markdown && existsSync(f.replace(/\.json$/, '.md'))) r.markdown = readFileSync(f.replace(/\.json$/, '.md'), 'utf8');
  valideaza(r);
  const [vechi] = await sql`SELECT raport FROM rapoarte_vizibilitate WHERE luna = ${`${r.luna}-01`}`;
  if (vechi) {
    const dupaId = new Map(vechi.raport.actiuni.map((a) => [a.id, a]));
    for (const a of r.actiuni) {
      const v = dupaId.get(a.id);
      if (!v) continue;
      for (const k of CAMPURI_PAS) if (v[k] !== undefined && a[k] === undefined) a[k] = v[k];
      if (v.stare !== a.stare && STARI.indexOf(v.stare) < STARI.indexOf(a.stare)) a.stare = v.stare;
    }
  }
  await sql`INSERT INTO rapoarte_vizibilitate (luna, raport) VALUES (${`${r.luna}-01`}, ${JSON.stringify(r)}::jsonb)
    ON CONFLICT (luna) DO UPDATE SET raport = EXCLUDED.raport, actualizat_la = now()`;
  console.log(`Salvat ${r.luna}: ${r.actiuni.length} pași, ${r.cautari.length} căutări urmărite, ${r.aeo?.intrebari.length ?? 0} întrebări AI.`);
}

async function schimbaPas(id, patch) {
  const luna = id.split('-').slice(0, 2).join('-');
  const [row] = await sql`SELECT raport FROM rapoarte_vizibilitate WHERE luna = ${`${luna}-01`}`;
  if (!row) throw new Error(`Niciun raport pe ${luna}.`);
  const a = row.raport.actiuni.find((x) => x.id === id);
  if (!a) throw new Error(`Pasul ${id} nu există în raportul din ${luna}.`);
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) a[k] = v;
  await sql`UPDATE rapoarte_vizibilitate SET raport = ${JSON.stringify(row.raport)}::jsonb, actualizat_la = now() WHERE luna = ${`${luna}-01`}`;
  console.log(`${id}: ${a.titlu}\n  ${a.stare}${a.verdict ? ` · ${a.verdict}` : ''}${a.commit ? ` · ${a.commit}` : ''}`);
}

async function pas() {
  const [, , , id, stare] = process.argv;
  if (!id || !STARI.includes(stare)) throw new Error(`Folosire: pas <id> <${STARI.join('|')}> [--commit X] [--livrat "..."] [--la AAAA-LL-ZZ]`);
  const azi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' });
  await schimbaPas(id, { stare, commit: opt('commit'), livrat: opt('livrat'), facut_la: stare === 'facut' ? opt('la') ?? azi : opt('la') });
}

async function verdict() {
  const [, , , id, v] = process.argv;
  if (!id || !VERDICTE.includes(v)) throw new Error(`Folosire: verdict <id> <${VERDICTE.join('|')}> [--dupa "..."] [--inainte "..."] [--la AAAA-LL-ZZ]`);
  await schimbaPas(id, { verdict: v, dupa: opt('dupa'), inainte: opt('inainte'), verificare_la: opt('la') });
}

async function arata() {
  const luna = process.argv[3];
  const rows = luna
    ? await sql`SELECT to_char(luna, 'YYYY-MM') AS luna, raport FROM rapoarte_vizibilitate WHERE luna = ${`${luna}-01`}`
    : await sql`SELECT to_char(luna, 'YYYY-MM') AS luna, raport FROM rapoarte_vizibilitate ORDER BY luna`;
  for (const r of rows) {
    console.log(`\n${r.luna}`);
    for (const a of r.raport.actiuni)
      console.log(`  ${a.id.padEnd(11)} ${a.stare.padEnd(9)} ${(a.verdict ?? '').padEnd(9)} ${a.titlu}${a.ce_masuram ? `\n${' '.repeat(33)}măsurăm: ${a.ce_masuram}: ${a.inainte ?? '–'} → ${a.dupa ?? '?'}` : ''}`);
  }
}

const comenzi = { salveaza, pas, verdict, arata };
const c = comenzi[process.argv[2]];
if (!c) { console.error(`Comenzi: ${Object.keys(comenzi).join(', ')}`); process.exit(1); }
await c();
