#!/usr/bin/env node
/**
 * Campania de parteneri furnizori (23 nov 2026): legătura dintre rutina locală
 * „campanie-furnizori-followup” (care trimite din Chrome, de pe contact@) și
 * tabelul `campanie_furnizori` din Neon, pe care îl arată /admin/campanie.
 *
 *   node scripts/campanie-furnizori.mjs azi
 *       JSON: firmele active de verificat pentru răspuns, follow-up-urile
 *       scadente azi și primele emailuri de trimis azi (`noi`, din coada
 *       locală clienti/campanie-furnizori/coada.json), cu textul gata completat.
 *       Traficul din primul email se ia live din Umami (ultimele 30 de zile).
 *   node scripts/campanie-furnizori.mjs trimisnou <email>
 *       După ce a plecat primul email la o firmă din coadă: o trece în Neon ca
 *       „activ”, cu primul email azi și follow-up-urile planificate.
 *   node scripts/campanie-furnizori.mjs trimis <email> <fu1|fu2|fu3>
 *   node scripts/campanie-furnizori.mjs raspuns <email> <email|fu1|fu2|fu3> [nota]
 *   node scripts/campanie-furnizori.mjs respins <email> [nota]
 *   node scripts/campanie-furnizori.mjs mesaj <email> "<AAAA-LL-ZZ OO:MM>" [nota]
 *       Mesaj nou de la o firmă care nu mai e „activ” (din `doarAnunta`): ține
 *       minte ora lui (a României), ca să nu fie anunțat și mâine, și adaugă
 *       nota. Starea firmei NU se schimbă și nu i se trimite nimic.
 *   node scripts/campanie-furnizori.mjs adauga <email> <primul_email AAAA-LL-ZZ> <firma> <subiect> [inbound]
 *       Planul follow-up-urilor se calculează din cadența din
 *       data/campanie-furnizori.json. O firmă inbound intră ca „manual”.
 *   node scripts/campanie-furnizori.mjs lista
 *   node scripts/campanie-furnizori.mjs metrici
 *       JSON doar cu totalurile campaniei (fără adrese), pentru Hidra.
 *   node scripts/campanie-furnizori.mjs pauza [motiv]  |  reia
 *       Oprește toată campania (și din Hidra, butonul „Oprește campania”) sau o
 *       repornește. Pauza stă în clienti/campanie-furnizori/pauza.json (ignorat
 *       de git). Pe pauză, `azi` nu mai dă nimic de trimis (`scadente` și `noi`
 *       goale, `pauza` completat), dar răspunsurile se verifică în continuare.
 *   node scripts/campanie-furnizori.mjs verifica <email> [<email> ...]
 *       ÎNAINTE de primul email dintr-un lot nou: caută adresa și domeniul ei
 *       în toată baza, pe orice stare. Un refuz ține pentru toată firma, nu
 *       doar pentru adresa la care a venit (office@ a refuzat → nici vanzari@).
 *       Iese cu cod 1 dacă vreo adresă e deja în campanie.
 *
 * DATABASE_URL din mediu sau din .env.local (același endpoint ca producția).
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = JSON.parse(readFileSync(path.join(ROOT, 'data/campanie-furnizori.json'), 'utf8'));

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const line = readFileSync(path.join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('DATABASE_URL lipsește din mediu și din .env.local.');
  return line.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
}

const sql = neon(databaseUrl());
const COADA = path.join(ROOT, 'clienti/campanie-furnizori/coada.json');
const PAUZA = path.join(ROOT, 'clienti/campanie-furnizori/pauza.json');

/** Pauza pusă de Radu ({ de_la, motiv }), sau null dacă campania merge. */
function pauza() {
  try {
    return JSON.parse(readFileSync(PAUZA, 'utf8'));
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    // Un fișier stricat înseamnă tot pauză: mai bine nu trimitem nimic.
    return { de_la: null, motiv: `pauza.json nu se poate citi: ${e instanceof Error ? e.message : String(e)}` };
  }
}

function envLocal(key) {
  if (process.env[key]) return process.env[key];
  const line = readFileSync(path.join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') : '';
}

/** Coada locală a primelor emailuri (ignorată de git). Lipsă = coadă goală. */
function coada() {
  try {
    return JSON.parse(readFileSync(COADA, 'utf8')).firme ?? [];
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];
    throw e;
  }
}

/** Vizualizări, vizitatori și creșterea pe ultimele 30 de zile, din Umami. */
async function trafic30() {
  const key = envLocal('UMAMI_API_KEY');
  if (!key) throw new Error('UMAMI_API_KEY lipsește');
  const end = Date.now();
  const url = new URL('https://api.umami.is/v1/websites/49a078c7-23dc-4a96-9c37-73bb15e9b7ba/stats');
  url.searchParams.set('startAt', String(end - 30 * 864e5));
  url.searchParams.set('endAt', String(end));
  const res = await fetch(url, { headers: { 'x-umami-api-key': key, accept: 'application/json' } });
  if (!res.ok) throw new Error(`Umami ${res.status}`);
  const s = await res.json();
  if (!s.pageviews || !s.visitors) throw new Error('Umami: cifre lipsă');
  const inainte = s.comparison?.pageviews ?? 0;
  const procent = inainte ? Math.round(((s.pageviews - inainte) / inainte) * 100) : null;
  return { vizualizari: s.pageviews, vizitatori: s.visitors, procent };
}

/**
 * Șablonul unei firme (3 dec 2026): în coadă, `sablon` (ex. „statii”) trimite la
 * CONFIG.sabloane. Ce lipsește din șablon vine din textele și fișierele generale.
 * Firmele rămân în coadă și după primul email, ca follow-up-urile să-l găsească.
 */
function sablon(email) {
  const e = email.trim().toLowerCase();
  const nume = coada().find((f) => f.email.toLowerCase() === e)?.sablon;
  if (!nume) return {};
  const s = CONFIG.sabloane?.[nume];
  if (!s) throw new Error(`Șablon necunoscut în coadă: ${nume} (${email})`);
  return s;
}
const textPas = (pas, email) => sablon(email).texte?.[pas] ?? CONFIG.texte[pas];

const nr = (n) => new Intl.NumberFormat('ro-RO', { useGrouping: 'always' }).format(n);

function textNou(f, locuri, t) {
  const crestere = t.procent !== null && t.procent >= 5 ? CONFIG.texte.crestere.replace('{PROCENT}', String(t.procent)) : '';
  const sursa = textPas('email', f.email);
  if (sursa.includes('{MARCI}') && !f.marci) throw new Error(`lipsește „marci” la ${f.firma}`);
  return sursa
    .replaceAll('{MARCI}', f.marci ?? '')
    .replaceAll('{FIRMA}', f.firma)
    .replaceAll('{VIZUALIZARI}', nr(t.vizualizari))
    .replaceAll('{VIZITATORI}', nr(t.vizitatori))
    .replaceAll('{CRESTERE}', crestere)
    .replaceAll('{LOCURI}', String(locuri));
}

// Domenii de email publice: acolo domeniul nu înseamnă firma, se compară doar adresa.
const DOMENII_PUBLICE = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.ro', 'hotmail.com', 'outlook.com',
  'live.com', 'icloud.com', 'me.com', 'mail.com', 'proton.me', 'protonmail.com',
]);

/** Rândurile din bază care blochează o adresă: aceeași adresă sau același domeniu de firmă, pe orice stare. */
function blocaje(email, rows) {
  const e = email.trim().toLowerCase();
  const domeniu = e.split('@')[1] ?? '';
  const public_ = DOMENII_PUBLICE.has(domeniu);
  return rows.filter((r) => {
    const x = r.email.toLowerCase();
    return x === e || (!public_ && x.split('@')[1] === domeniu);
  });
}
const PASI = ['fu1', 'fu2', 'fu3'];

// Stări fără follow-up-uri, la care rutina doar îl anunță pe Radu dacă firma mai scrie.
const STARI_DOAR_ANUNTA = ['a_raspuns', 'manual', 'refuzat', 'oprit'];

/** Momentul din bază ca „AAAA-LL-ZZ OO:MM”, ora României, cum apare în Gmail. */
const oraRo = (v) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' }).format(new Date(v));

/**
 * Firmele la care doar se anunță mesajele noi, plus o singură căutare Gmail
 * pentru toate. Fără un mesaj ținut minte, pragul e ziua răspunsului sau a
 * primului email: mai bine un mesaj anunțat de două ori decât unul ratat.
 */
async function doarAnunta() {
  const rows = await sql`
    SELECT firma, email, status,
           COALESCE(ultimul_mesaj_la, COALESCE(raspuns_la, primul_email)::timestamp AT TIME ZONE 'Europe/Bucharest') AS prag
    FROM campanie_furnizori WHERE status = ANY(${STARI_DOAR_ANUNTA}) ORDER BY id`;
  if (!rows.length) return { firme: [], cautare: null };
  const expeditor = (email) => {
    const domeniu = email.toLowerCase().split('@')[1] ?? '';
    return DOMENII_PUBLICE.has(domeniu) ? email.toLowerCase() : domeniu;
  };
  const firme = rows.map((r) => ({ email: r.email, firma: r.firma, stare: r.status, dupa: oraRo(r.prag), expeditor: expeditor(r.email) }));
  const prima = firme.map((f) => f.dupa.slice(0, 10)).sort()[0];
  const cautare = `{${[...new Set(firme.map((f) => `from:${f.expeditor}`))].join(' ')}} after:${prima.replaceAll('-', '/')}`;
  return { firme, cautare };
}

/** Data de azi în România, AAAA-LL-ZZ. */
function azi() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date());
}

function plus(dateStr, zile) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + zile);
  return d.toISOString().slice(0, 10);
}

// Driverul întoarce coloanele `date` ca miezul nopții în ora locală; toISOString
// le-ar muta cu o zi înapoi. Formatul în ora României dă ziua corectă și pe Mac,
// și pe Vercel (UTC).
const iso = (v) =>
  v ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(new Date(v)) : null;

async function locuriLibere() {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM campanie_furnizori WHERE status = 'semnat'`;
  return Math.max(0, CONFIG.tinta - n);
}

/**
 * Exemplul anonim de reclamă (27 nov 2026): căile absolute ale fișierelor de
 * atașat la pasul dat (`email`, `fu1`, ...), sau [] dacă pasul nu are atașamente.
 * Fișierele stau în clienti/ (ignorat de git); unul lipsă apare în `eroareAtasamente`.
 */
function atasamente(pas, email) {
  const a = CONFIG.atasamente;
  if (!a || !a.aprobat || !a.la.includes(pas)) return [];
  return (sablon(email).fisiere ?? a.fisiere).map((f) => path.join(ROOT, f));
}
const atasamenteLipsa = () =>
  (CONFIG.atasamente?.aprobat
    ? [...CONFIG.atasamente.fisiere, ...Object.values(CONFIG.sabloane ?? {}).flatMap((s) => s.fisiere ?? [])]
    : []
  ).filter((f) => !existsSync(path.join(ROOT, f)));

function text(pas, firma, locuri, email) {
  return textPas(pas, email).replaceAll('{FIRMA}', firma).replaceAll('{LOCURI}', String(locuri));
}

async function cmdAzi() {
  const today = azi();
  const locuri = await locuriLibere();
  const active = await sql`SELECT * FROM campanie_furnizori WHERE status = 'activ' ORDER BY id`;
  const oprita = pauza();
  const scadente = [];
  for (const r of oprita ? [] : active) {
    const pas = PASI.find((p) => !r[`${p}_trimis`]);
    if (!pas) continue;
    const plan = iso(r[`${pas}_plan`]);
    if (plan && plan <= today) {
      scadente.push({ email: r.email, firma: r.firma, subiect: r.subiect, pas, text: text(pas, r.firma, locuri, r.email), atasamente: atasamente(pas, r.email) });
    }
  }

  // Primele emailuri: firmele din coadă care nu sunt încă în bază (nici adresa,
  // nici domeniul), în ordinea din coadă. Nimic dacă nu mai sunt locuri.
  const toate = await sql`SELECT firma, email, status FROM campanie_furnizori`;
  const libere = coada().filter((f) => !blocaje(f.email, toate).length);
  const cate = Math.max(0, Math.min(CONFIG.primeEmailuriPeZi ?? 0, (CONFIG.maxEmailuriPeRulare ?? 10) - scadente.length));
  let noi = [];
  let eroareNoi = null;
  if (!oprita && locuri > 0 && cate > 0 && libere.length) {
    try {
      const t = await trafic30();
      noi = libere.slice(0, cate).map((f) => ({ email: f.email, firma: f.firma, subiect: f.subiect, text: textNou(f, locuri, t), atasamente: atasamente('email', f.email) }));
    } catch (e) {
      eroareNoi = `Primele emailuri NU se trimit azi: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  console.log(
    JSON.stringify(
      {
        azi: today,
        pauza: oprita,
        locuri,
        eroareAtasamente: atasamenteLipsa().length ? `Lipsesc atașamentele: ${atasamenteLipsa().join(', ')}` : null,
        deVerificat: active.map((r) => ({ email: r.email, firma: r.firma, subiect: r.subiect })),
        doarAnunta: await doarAnunta(),
        scadente,
        noi,
        eroareNoi,
        ramasInCoada: libere.length - noi.length,
      },
      null,
      2,
    ),
  );
}

async function cmdTrimis(email, pas) {
  if (!PASI.includes(pas)) throw new Error(`Pas necunoscut: ${pas}`);
  const today = azi();
  const col = `${pas}_trimis`;
  const rows = await sql.query(
    `UPDATE campanie_furnizori SET ${col} = $1, actualizat_la = now() WHERE email = $2 RETURNING firma`,
    [today, email],
  );
  if (!rows.length) throw new Error(`Nu există firma cu adresa ${email}.`);
  console.log(`${rows[0].firma}: ${pas} trimis pe ${today}`);
}

async function cmdRaspuns(email, dupa, nota = '') {
  if (!['email', ...PASI].includes(dupa)) throw new Error(`„după” necunoscut: ${dupa}`);
  const rows = await sql`
    UPDATE campanie_furnizori
    SET status = 'a_raspuns', raspuns_la = ${azi()}, raspuns_dupa = ${dupa}, ultimul_mesaj_la = now(),
        nota = CASE WHEN ${nota} = '' THEN nota ELSE ${nota} END, actualizat_la = now()
    WHERE email = ${email} RETURNING firma`;
  if (!rows.length) throw new Error(`Nu există firma cu adresa ${email}.`);
  console.log(`${rows[0].firma}: a răspuns (după ${dupa}), oprit până confirmă Radu`);
}

async function cmdMesaj(email, cand, nota = '') {
  if (!email || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(cand ?? '')) {
    throw new Error('Folosire: mesaj <email> "<AAAA-LL-ZZ OO:MM>" [nota]');
  }
  // Gmail arată doar minutul; pragul e sfârșitul lui. Nu se mută niciodată înapoi.
  const adaos = nota ? `${cand}: ${nota}` : '';
  const rows = await sql`
    UPDATE campanie_furnizori
    SET ultimul_mesaj_la = GREATEST(ultimul_mesaj_la, (${cand}::timestamp + interval '59 seconds') AT TIME ZONE 'Europe/Bucharest'),
        nota = CASE WHEN ${adaos} = '' THEN nota ELSE concat_ws(' | ', NULLIF(nota, ''), ${adaos}::text) END,
        actualizat_la = now()
    WHERE email = ${email} AND status = ANY(${STARI_DOAR_ANUNTA}) RETURNING firma, status`;
  if (!rows.length) throw new Error(`Nicio firmă cu adresa ${email} în stările ${STARI_DOAR_ANUNTA.join(', ')}.`);
  console.log(`${rows[0].firma}: mesaj din ${cand} notat, starea rămâne ${rows[0].status}`);
}

async function cmdRespins(email, nota = '') {
  const rows = await sql`
    UPDATE campanie_furnizori
    SET status = 'respins', nota = CASE WHEN ${nota} = '' THEN nota ELSE ${nota} END, actualizat_la = now()
    WHERE email = ${email} RETURNING firma`;
  if (!rows.length) throw new Error(`Nu există firma cu adresa ${email}.`);
  console.log(`${rows[0].firma}: adresă respinsă`);
}

async function cmdAdauga(email, primul, firma, subiect, sursa = 'outbound') {
  if (!email || !/^\d{4}-\d{2}-\d{2}$/.test(primul || '') || !firma || !subiect) {
    throw new Error('Folosire: adauga <email> <AAAA-LL-ZZ> <firma> <subiect> [inbound]');
  }
  const inbound = sursa === 'inbound';
  const [d1, d2, d3] = CONFIG.cadentaZile.map((z) => (inbound ? null : plus(primul, z)));
  const rows = await sql`
    INSERT INTO campanie_furnizori (firma, email, sursa, subiect, primul_email, fu1_plan, fu2_plan, fu3_plan, status)
    VALUES (${firma}, ${email}, ${inbound ? 'inbound' : 'outbound'}, ${subiect}, ${primul}, ${d1}, ${d2}, ${d3},
            ${inbound ? 'manual' : 'activ'})
    ON CONFLICT (email) DO NOTHING RETURNING id`;
  console.log(rows.length ? `${firma}: adăugată` : `${firma}: există deja (${email}), neschimbată`);
}

async function cmdTrimisNou(email) {
  const f = coada().find((x) => x.email.toLowerCase() === String(email ?? '').trim().toLowerCase());
  if (!f) throw new Error(`${email} nu e în coadă (${COADA}).`);
  await cmdAdauga(f.email, azi(), f.firma, f.subiect);
}

async function cmdLista() {
  const rows = await sql`SELECT firma, email, status, primul_email, fu1_trimis, fu2_trimis, fu3_trimis, raspuns_dupa
                         FROM campanie_furnizori ORDER BY primul_email, id`;
  for (const r of rows) {
    const fu = PASI.map((p) => (r[`${p}_trimis`] ? p : '·')).join(' ');
    console.log(`${r.firma.padEnd(20)} ${r.status.padEnd(10)} ${iso(r.primul_email)}  ${fu}  ${r.raspuns_dupa ?? ''}`);
  }
}

async function cmdMetrici() {
  const rows = await sql`SELECT firma, email, status, sursa, primul_email, fu1_trimis, fu2_trimis, fu3_trimis, raspuns_la, raspuns_dupa, nota
                         FROM campanie_furnizori`;
  const out = rows.filter((r) => r.sursa === 'outbound');
  // „a_raspuns” strânge și mesajele automate (newsletter, autoreply); nota lor începe cu „NU e răspuns scris de un om”
  const automat = (r) => /^NU e răspuns scris de un om|newsletter automat|răspuns automat|autoreply/i.test(r.nota ?? '');
  const raspunsuriPePas = { email: 0, fu1: 0, fu2: 0, fu3: 0 };
  let followUpTrimise = 0;
  const zile = [];
  for (const r of out) {
    zile.push(iso(r.primul_email));
    for (const p of PASI) if (r[`${p}_trimis`]) {
      followUpTrimise += 1;
      zile.push(iso(r[`${p}_trimis`]));
    }
    if (r.raspuns_dupa) raspunsuriPePas[r.raspuns_dupa] += 1;
  }
  const n = (st) => out.filter((r) => r.status === st).length;
  console.log(
    JSON.stringify({
      la: new Date().toISOString(),
      pauza: pauza(),
      contactate: out.length,
      emailuriTrimise: out.length + followUpTrimise,
      followUpTrimise,
      auRaspuns: out.filter((r) => r.raspuns_la).length,
      semnate: n('semnat'),
      refuzate: n('refuzat'),
      // pe toate sursele (și firmele care ne-au scris ele), ca în /admin/campanie
      interesate: rows.filter((r) => ['a_raspuns', 'manual'].includes(r.status) && !automat(r)).length,
      interesateFirme: rows.filter((r) => ['a_raspuns', 'manual'].includes(r.status) && !automat(r)).map((r) => r.firma),
      refuzateToate: rows.filter((r) => r.status === 'refuzat').length,
      automate: out.filter((r) => r.raspuns_la && automat(r)).length,
      primePeZi: CONFIG.primeEmailuriPeZi ?? 0,
      respinse: n('respins'),
      inCurs: out.filter((r) => r.status === 'activ' && !r.fu3_trimis).length,
      faraRaspunsLaFinal: out.filter((r) => r.status === 'activ' && r.fu3_trimis).length,
      raspunsuriPePas,
      parteneri: rows.filter((r) => r.status === 'semnat').length,
      tinta: CONFIG.tinta,
      ramasInCoada: coada().filter((f) => !blocaje(f.email, rows).length).length,
      ultimaTrimitere: zile.filter(Boolean).sort().at(-1) ?? null,
      // lista pentru Hidra: firma, starea și datele, fără adrese (nota o curăță harta.py de emailuri și telefoane)
      lista: [
        ...rows.map((r) => {
          const pasi = [r.primul_email, ...PASI.map((p) => r[`${p}_trimis`])].filter(Boolean);
          const stare = r.status === 'semnat' ? 'semnat' : r.status === 'refuzat' ? 'refuz' : r.status === 'respins' ? 'adresă greșită'
            : r.status === 'oprit' ? 'oprit' : ['a_raspuns', 'manual'].includes(r.status) ? (automat(r) ? 'răspuns automat' : 'a răspuns')
            : r.fu3_trimis ? 'fără răspuns' : 'în follow-up';
          return { nume: r.firma, stare, pasi: pasi.length, din: 1 + PASI.length, primul: iso(r.primul_email), ultimul: iso(pasi.map(iso).sort().at(-1)),
                   raspuns: iso(r.raspuns_la), nota: (r.sursa === 'inbound' ? 'Ne-au scris ei. ' : '') + (r.nota ?? '') };
        }),
        ...coada().filter((f) => !blocaje(f.email, rows).length).map((f) => ({ nume: f.firma, stare: 'de contactat', pasi: 0, din: 1 + PASI.length })),
      ],
    }),
  );
}

function cmdPauza(...motiv) {
  writeFileSync(PAUZA, JSON.stringify({ de_la: new Date().toISOString(), motiv: motiv.join(' ') || 'oprită de Radu' }, null, 2) + '\n');
  console.log('Campania e pe pauză: nu mai pleacă nici primele emailuri, nici follow-up-urile.');
}

function cmdReia() {
  if (existsSync(PAUZA)) unlinkSync(PAUZA);
  console.log('Campania merge din nou de la următoarea rulare a rutinei.');
}

async function cmdVerifica(...emails) {
  if (!emails.length) throw new Error('Folosire: verifica <email> [<email> ...]');
  const rows = await sql`SELECT firma, email, status, primul_email FROM campanie_furnizori`;
  let blocate = 0;
  for (const raw of emails) {
    const email = raw.trim().toLowerCase();
    const gasite = blocaje(email, rows);
    if (!gasite.length) {
      console.log(`LIBER      ${email}`);
      continue;
    }
    blocate++;
    for (const r of gasite) {
      const cum = r.email.toLowerCase() === email ? 'aceeași adresă' : `același domeniu (${r.email})`;
      console.log(`NU TRIMITE ${email}: ${r.firma}, ${r.status}, primul email ${iso(r.primul_email)}, ${cum}`);
    }
  }
  if (blocate) process.exitCode = 1;
}

const [cmd, ...args] = process.argv.slice(2);
const cmds = { azi: cmdAzi, trimis: cmdTrimis, raspuns: cmdRaspuns, respins: cmdRespins, mesaj: cmdMesaj, adauga: cmdAdauga, trimisnou: cmdTrimisNou, lista: cmdLista, verifica: cmdVerifica, metrici: cmdMetrici, pauza: cmdPauza, reia: cmdReia };
if (!cmds[cmd]) {
  console.error(`Comenzi: ${Object.keys(cmds).join(', ')}`);
  process.exit(1);
}
try {
  await cmds[cmd](...args);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
