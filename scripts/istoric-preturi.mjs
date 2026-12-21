#!/usr/bin/env node
/**
 * Istoricul lunar al prețurilor afișate de firmele de montaj. Totul stă în Neon
 * (migrarea 023), nimic în repo: repo-ul e public.
 *
 *   node scripts/istoric-preturi.mjs surse fisier.json     adaugă / actualizează paginile citite
 *   node scripts/istoric-preturi.mjs tva 2027-01 0.21 "sursa"   cota lunii (verificată de un om sau din lege)
 *   node scripts/istoric-preturi.mjs scan                  luna curentă; paginile luate cu bine sunt sărite
 *   node scripts/istoric-preturi.mjs scan domeniu.ro din-nou   recitește doar paginile unei firme
 *   node scripts/istoric-preturi.mjs recalc [2026-12]      din paginile salvate, fără rețea
 *   node scripts/istoric-preturi.mjs raport [2026-12]      firme și prețuri pe pachet, schimbări față de luna trecută
 *
 * Reguli:
 *  1. Un preț intră în cifre doar dacă apare literal în pagină, iar TVA-ul și
 *     montajul au dovadă în text (sau au fost verificate de un om pe sursă).
 *  2. Toate prețurile se aduc la cota de TVA a lunii lor (`tva_lunar`). Fără cota
 *     lunii, scan-ul se oprește: n-o presupunem.
 *  3. O lună se compară cu alta doar pe aceeași ofertă de la aceeași firmă.
 *  4. Pagina brută rămâne salvată. O reparație de citire se aplică tot istoricului.
 *
 * O pagină costă ~5 credite Firecrawl.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';
import { cheieOferta, evalueazaOferta, lunaRo, numereDinPagina, simplifica } from './lib/istoric-preturi.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONCURENTA = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function dinEnvLocal(nume) {
  if (process.env[nume]) return process.env[nume];
  const f = path.join(ROOT, '.env.local');
  if (!existsSync(f)) return null;
  const l = readFileSync(f, 'utf8').split('\n').find((x) => x.startsWith(`${nume}=`));
  return l ? l.slice(nume.length + 1).trim().replace(/^["']|["']$/g, '') : null;
}

function cheieFirecrawl() {
  const k = dinEnvLocal('FIRECRAWL_API_KEY');
  if (k) return k;
  const f = path.join(ROOT, '.mcp.json');
  const m = existsSync(f) && readFileSync(f, 'utf8').match(/"FIRECRAWL_API_KEY"\s*:\s*"([^"]+)"/);
  if (!m) throw new Error('Lipsește FIRECRAWL_API_KEY (mediu, .env.local, .mcp.json).');
  return m[1];
}

const url = dinEnvLocal('DATABASE_URL');
if (!url) throw new Error('Lipsește DATABASE_URL.');
const sql = neon(url);

const PROMPT = `Extrage ofertele de sisteme fotovoltaice și de baterii ale firmei care deține pagina, cu prețul afișat. Scrie doar ce apare pe pagină, fără estimări.
- nume: denumirea ofertei, exact ca pe pagină (cu marca și mărimea).
- arePanouri / areBaterie / areInvertor: true doar dacă oferta le include.
- kwp: puterea panourilor în kWp sau kW. Dacă scrie numărul de panouri și wații, calculează. Nu pune puterea invertorului dacă pagina dă puterea panourilor. null dacă nu are panouri.
- kwh: capacitatea totală a bateriei în kWh. null dacă nu are baterie.
- pret: prețul TOTAL curent, ca număr (după reducere, nu prețul tăiat). La pachetele Casa Verde ia "Preț total" sau "Valoarea proiectului". NICIODATĂ "Plătești tu", "contribuția ta", "aport propriu", suma AFM sau rata lunară.
- moneda: "RON" sau "EUR". Dacă sunt afișate ambele, ia RON.
- deLa: true doar dacă prețul e precedat de "de la" sau e un interval ori o estimare.
- tva: "inclus", "exclus" sau "necunoscut". tvaDovada: fraza scurtă din pagină care spune asta, copiată literal.
- montaj: "inclus", "separat" (opțiune cu preț, ex. "Optiune Montaj + 4.961 lei"), "fara" sau "necunoscut". montajDovada: fraza scurtă din pagină, copiată literal.
- pretMontajSeparat: prețul montajului dacă e opțiune separată pe pagină, altfel null.
Nu extrage componente singure (panou, invertor, cablu), prețuri per kWh, reduceri, exemple de calcul, prețuri ale altor firme sau produse fără preț.`;

const SCHEMA = {
  type: 'object',
  required: ['oferte'],
  properties: {
    oferte: {
      type: 'array',
      items: {
        type: 'object',
        required: ['nume', 'pret'],
        properties: {
          nume: { type: 'string' },
          arePanouri: { type: 'boolean' },
          areBaterie: { type: 'boolean' },
          areInvertor: { type: 'boolean' },
          kwp: { type: ['number', 'null'] },
          kwh: { type: ['number', 'null'] },
          pret: { type: 'number' },
          moneda: { type: 'string' },
          deLa: { type: 'boolean' },
          tva: { type: 'string' },
          tvaDovada: { type: 'string' },
          montaj: { type: 'string' },
          montajDovada: { type: 'string' },
          pretMontajSeparat: { type: ['number', 'null'] },
        },
      },
    },
  },
};

async function citestePagina(adresa, cheie, incercare = 1) {
  try {
    const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cheie}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: adresa,
        onlyMainContent: false,
        maxAge: 0,
        waitFor: 3000,
        timeout: 150000,
        formats: ['markdown', { type: 'json', prompt: PROMPT, schema: SCHEMA }],
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.success) throw new Error(`HTTP ${res.status} ${String(j?.error ?? '').slice(0, 120)}`);
    const cod = j.data?.metadata?.statusCode;
    if (cod >= 400) throw new Error(`pagina răspunde ${cod}`);
    const oferte = j.data?.json?.oferte;
    if (!Array.isArray(oferte)) throw new Error('extragere fără oferte');
    return { markdown: j.data.markdown ?? '', oferte };
  } catch (e) {
    if (incercare < 2 && !/pagina răspunde/.test(e.message)) {
      await sleep(8000);
      return citestePagina(adresa, cheie, incercare + 1);
    }
    throw e;
  }
}

async function cursEuro() {
  const xml = await (await fetch('https://curs.bnr.ro/nbrfxrates.xml', { signal: AbortSignal.timeout(30_000) })).text();
  const m = xml.match(/currency="EUR"[^>]*>([\d.]+)</);
  if (!m) throw new Error('nu am găsit cursul EUR la BNR');
  return Number(m[1]);
}

async function cotaLunii(luna) {
  const [r] = await sql`SELECT cota FROM tva_lunar WHERE luna = ${luna}`;
  if (!r) throw new Error(`Lipsește cota de TVA pentru ${luna.slice(0, 7)}. Verifică legea, apoi: istoric-preturi.mjs tva ${luna.slice(0, 7)} <cota> "<sursa>"`);
  return Number(r.cota);
}

/** Scrie ofertele unei pagini în locul celor vechi din aceeași lună, într-o tranzacție. */
async function scrieOferte(luna, sursa, oferte, markdown, cotaLuna, curs) {
  const ctx = { sursa, numere: numereDinPagina(markdown), paginaSimpla: simplifica(markdown), markdown, cotaLuna, curs };
  const rows = new Map();
  for (const o of oferte) {
    if (!(Number(o.pret) > 0) || !String(o.nume ?? '').trim()) continue;
    const r = evalueazaOferta(o, ctx);
    const deja = rows.get(r.cheie);
    // Același nume și aceeași mărime, alt preț: nu știm care e „oferta”, deci niciuna nu intră în cifre.
    if (deja && deja.pret_afisat !== r.pret_afisat) {
      deja.status = 'neclar';
      deja.motiv = [deja.motiv, 'două prețuri pentru același nume'].filter(Boolean).join('; ');
    } else if (!deja) rows.set(r.cheie, r);
  }
  const lista = [...rows.values()];
  await sql.transaction([
    sql`DELETE FROM preturi_oferte WHERE luna = ${luna} AND sursa_id = ${sursa.id}`,
    ...lista.map((r) => sql`
      INSERT INTO preturi_oferte (luna, sursa_id, cheie, nume, pachet, kwp, kwh, pret_afisat, montaj_separat, moneda, curs, tva,
        cota_afisata, montaj, pret_fara_tva, pret_cu_tva, status, motiv)
      VALUES (${luna}, ${sursa.id}, ${r.cheie}, ${r.nume}, ${r.pachet}, ${r.kwp}, ${r.kwh}, ${r.pret_afisat}, ${r.montaj_separat},
        ${r.moneda}, ${r.curs ?? 1}, ${r.tva}, ${r.cota_afisata}, ${r.montaj}, ${r.pret_fara_tva}, ${r.pret_cu_tva}, ${r.status}, ${r.motiv})`),
  ]);
  return lista;
}

async function scan() {
  const luna = lunaRo();
  const cotaLuna = await cotaLunii(luna);
  const curs = await cursEuro();
  const cheie = cheieFirecrawl();
  const doar = process.argv[3];
  const surse = (await sql`SELECT * FROM preturi_surse WHERE activa ORDER BY id`).filter((s) => !doar || s.url.includes(doar));
  const luate = new Set((await sql`SELECT sursa_id FROM preturi_pagini WHERE luna = ${luna} AND status = 'ok'`).map((r) => r.sursa_id));
  const dinNou = process.argv.includes('din-nou');
  if (dinNou && !doar) throw new Error('din-nou cere și o parte din adresă, ca să nu recitim tot.');
  const coada = surse.filter((s) => dinNou || !luate.has(s.id));
  console.log(`${luna.slice(0, 7)}: ${coada.length} pagini de citit, ${surse.length - coada.length} deja luate. TVA ${cotaLuna * 100}%, euro ${curs}.`);

  async function una(s) {
    let status = 'ok';
    let eroare = '';
    let markdown = '';
    let oferte = [];
    try {
      ({ markdown, oferte } = await citestePagina(s.url, cheie));
      const vechi = await sql`SELECT cheie FROM preturi_oferte WHERE sursa_id = ${s.id} AND status = 'bun'
        AND luna = (SELECT max(luna) FROM preturi_pagini WHERE sursa_id = ${s.id} AND status = 'ok' AND luna < ${luna})`;
      const acum = new Set(oferte.map((o) => cheieOferta({ nume: o.nume, kwp: o.kwp || null, kwh: o.kwh || null })));
      const regasite = vechi.filter((v) => acum.has(v.cheie)).length;
      if (!oferte.length) { status = 'suspect'; eroare = 'nicio ofertă'; }
      else if (vechi.length && regasite * 2 < vechi.length) { status = 'suspect'; eroare = `regăsite ${regasite} din ${vechi.length} oferte`; }
    } catch (e) {
      status = 'eroare';
      eroare = e.message;
    }
    await sql`INSERT INTO preturi_pagini (luna, sursa_id, status, eroare, markdown, extras)
      VALUES (${luna}, ${s.id}, ${status}, ${eroare}, ${markdown}, ${JSON.stringify(oferte)})
      ON CONFLICT (luna, sursa_id) DO UPDATE SET luat_la = now(), status = EXCLUDED.status, eroare = EXCLUDED.eroare,
        markdown = EXCLUDED.markdown, extras = EXCLUDED.extras`;
    const scrise = status === 'ok' ? await scrieOferte(luna, s, oferte, markdown, cotaLuna, curs) : [];
    const bune = scrise.filter((r) => r.status === 'bun');
    console.log(`${status.padEnd(7)} ${s.firma.padEnd(22)} ${bune.length} bune / ${scrise.length} citite, ${bune.filter((r) => r.pachet).length} în pachete ${eroare}`);
  }
  await Promise.all(Array.from({ length: CONCURENTA }, async () => {
    while (coada.length) { await una(coada.shift()); await sleep(1000); }
  }));
}

const lunaArg = () => (process.argv[3] ? `${process.argv[3]}-01` : lunaRo());

async function recalc() {
  const luna = lunaArg();
  const cotaLuna = await cotaLunii(luna);
  // Cursul lunii: cel salvat la scan, ca o recalculare să nu mute prețurile vechi.
  const [c] = await sql`SELECT curs FROM preturi_oferte WHERE luna = ${luna} AND moneda = 'EUR' LIMIT 1`;
  const curs = c ? Number(c.curs) : luna === lunaRo() ? await cursEuro() : null;
  const pagini = await sql`SELECT p.markdown, p.extras, s.* FROM preturi_pagini p JOIN preturi_surse s ON s.id = p.sursa_id
    WHERE p.luna = ${luna} AND p.status = 'ok' AND s.activa ORDER BY s.id`;
  let bune = 0;
  for (const p of pagini) bune += (await scrieOferte(luna, p, p.extras, p.markdown, cotaLuna, curs)).filter((r) => r.status === 'bun').length;
  console.log(`${luna.slice(0, 7)}: ${pagini.length} pagini recalculate, ${bune} oferte bune.`);
}

const lei = (n) => Math.round(n).toLocaleString('ro-RO');

async function raport() {
  const luna = lunaArg();
  const pagini = await sql`SELECT p.status, p.eroare, s.firma, s.url FROM preturi_pagini p JOIN preturi_surse s ON s.id = p.sursa_id WHERE p.luna = ${luna} AND s.activa`;
  const firme = await sql`SELECT DISTINCT s.firma, (o.pachet IS NOT NULL) AS in_pachet FROM preturi_oferte o JOIN preturi_surse s ON s.id = o.sursa_id WHERE o.luna = ${luna} AND s.activa AND o.status = 'bun'`;
  console.log(`Luna ${luna.slice(0, 7)}: ${pagini.filter((p) => p.status === 'ok').length} din ${pagini.length} pagini citite, ` +
    `${new Set(firme.map((f) => f.firma)).size} firme cu oferte bune, ${new Set(firme.filter((f) => f.in_pachet).map((f) => f.firma)).size} în pachetele urmărite.`);
  for (const p of pagini.filter((x) => x.status !== 'ok')) console.log(`  ${p.status}: ${p.firma} ${p.url} ${p.eroare}`);

  // Cea mai ieftină ofertă a fiecărei firme, ca o firmă cu 20 de variante să nu dea singură rezultatul.
  const rows = await sql`SELECT DISTINCT ON (o.pachet, s.firma) o.pachet, s.firma, o.nume, o.pret_cu_tva FROM preturi_oferte o
    JOIN preturi_surse s ON s.id = o.sursa_id WHERE o.luna = ${luna} AND s.activa AND o.status = 'bun' AND o.pachet IS NOT NULL
    ORDER BY o.pachet, s.firma, o.pret_cu_tva`;
  const pePachet = Map.groupBy ? Map.groupBy(rows, (r) => r.pachet) : rows.reduce((m, r) => m.set(r.pachet, [...(m.get(r.pachet) ?? []), r]), new Map());
  for (const [pachet, l] of pePachet) {
    const v = l.map((r) => Number(r.pret_cu_tva)).sort((a, b) => a - b);
    const mediana = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    console.log(`\n${pachet}: ${v.length} firme, ${lei(v[0])}–${lei(v.at(-1))} lei cu TVA, la mijloc ${lei(mediana)}`);
    for (const r of l.sort((a, b) => a.pret_cu_tva - b.pret_cu_tva)) console.log(`  ${lei(r.pret_cu_tva).padStart(8)}  ${r.firma.padEnd(22)} ${r.nume.slice(0, 80)}`);
  }

  const schimbari = await sql`SELECT s.firma, o.nume, v.luna AS luna_veche, v.pret_fara_tva AS vechi, o.pret_fara_tva AS nou
    FROM preturi_oferte o JOIN preturi_surse s ON s.id = o.sursa_id
    JOIN LATERAL (SELECT luna, pret_fara_tva FROM preturi_oferte x WHERE x.sursa_id = o.sursa_id AND x.cheie = o.cheie AND x.status = 'bun' AND x.luna < o.luna ORDER BY x.luna DESC LIMIT 1) v ON true
    WHERE o.luna = ${luna} AND s.activa AND o.status = 'bun' AND o.moneda = 'RON' AND abs(v.pret_fara_tva - o.pret_fara_tva) > 1 ORDER BY s.firma`;
  console.log(`\nSchimbări pe aceeași ofertă (fără TVA): ${schimbari.length}`);
  for (const s of schimbari) console.log(`  ${s.firma}: ${s.nume.slice(0, 70)} ${lei(s.vechi)} → ${lei(s.nou)}`);
  const neclare = await sql`SELECT motiv, count(*)::int AS n FROM preturi_oferte WHERE luna = ${luna} AND status <> 'bun' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`;
  console.log('\nLăsate deoparte:');
  for (const r of neclare) console.log(`  ${r.n} × ${r.motiv}`);
}

async function surse() {
  const lista = JSON.parse(readFileSync(process.argv[3], 'utf8'));
  for (const s of lista)
    await sql`INSERT INTO preturi_surse (firma, url, tva, cota_afisata, montaj, dovada, activa, moneda, fara_panouri, accepta_de_la)
      VALUES (${s.firma}, ${s.url}, ${s.tva ?? null}, ${s.cota_afisata ?? null}, ${s.montaj ?? null}, ${s.dovada ?? ''}, ${s.activa ?? true},
        ${s.moneda ?? null}, ${s.fara_panouri ?? false}, ${s.accepta_de_la ?? false})
      ON CONFLICT (url) DO UPDATE SET firma = EXCLUDED.firma, tva = EXCLUDED.tva, cota_afisata = EXCLUDED.cota_afisata,
        montaj = EXCLUDED.montaj, dovada = EXCLUDED.dovada, activa = EXCLUDED.activa,
        moneda = EXCLUDED.moneda, fara_panouri = EXCLUDED.fara_panouri, accepta_de_la = EXCLUDED.accepta_de_la`;
  const [n] = await sql`SELECT count(*)::int AS pagini, count(DISTINCT firma)::int AS firme FROM preturi_surse WHERE activa`;
  console.log(`${n.pagini} pagini active, ${n.firme} firme.`);
}

async function tva() {
  const [, , , luna, cota, sursa] = process.argv;
  if (!/^\d{4}-\d{2}$/.test(luna ?? '') || !(Number(cota) >= 0 && Number(cota) < 1) || !sursa) throw new Error('Folosire: tva 2027-01 0.21 "sursa"');
  // O lună deja scrisă nu se suprascrie: ar muta prețuri din istoric.
  const r = await sql`INSERT INTO tva_lunar (luna, cota, sursa, verificat_la) VALUES (${`${luna}-01`}, ${cota}, ${sursa}, ${new Date().toISOString().slice(0, 10)})
    ON CONFLICT (luna) DO NOTHING RETURNING luna`;
  console.log(r.length ? `TVA ${luna}: ${cota * 100}%` : `${luna} are deja cota scrisă. Nu am schimbat nimic.`);
}

const comenzi = { scan, recalc, raport, surse, tva };
const c = comenzi[process.argv[2]];
if (!c) { console.error(`Comenzi: ${Object.keys(comenzi).join(', ')}`); process.exit(1); }
await c();
