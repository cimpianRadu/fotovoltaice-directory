#!/usr/bin/env node
/**
 * Pâlnia formularului de cerere (/cere-oferta), PE OM: câți ajung la fiecare pas
 * și unde se opresc. Lecțiile și cifrele: docs/PALNIE_FORMULARE.md.
 *
 * Rulare (Node >= 18, din rădăcina proiectului):
 *   node scripts/lead-funnel.mjs              # de la formularul cu 6 pași (2026-11-12)
 *   node scripts/lead-funnel.mjs 30           # ultimele 30 de zile
 *   node scripts/lead-funnel.mjs --de-la 2026-12-04
 *   node scripts/lead-funnel.mjs --de-la 2026-10-11 --pana-la 2026-11-10   # înainte/după
 *   node scripts/lead-funnel.mjs --fara-sheet # fără numărătoarea din Sheet
 *
 * Site-ul măsoară cu Umami (cloud.umami.is), nu cu GA4. Umami nu folosește
 * cookie-uri, deci vede și vizitatorii fără acord; îi scapă doar cei cu
 * blocant de reclame. Tot e un minim: adevărul e tab-ul „Leads” din Sheet.
 *
 * Trei părți:
 *  1. Totaluri de evenimente (câte, nu câți oameni).
 *  2. Pâlnia pe om din raportul de pâlnie Umami (POST /reports/funnel), pe
 *     evenimentele cu nume propriu pe pas (`lead_step_zona` etc., din 2026-12-04).
 *     Raportul deosebește pașii doar prin numele evenimentului: același
 *     `lead_step_completed` pus de 5 ori în pâlnie dă aceeași cifră la toți.
 *  3. Pâlnia pe om reconstruită din evenimentele brute: pentru fiecare
 *     `lead_step_completed` citim parametrul `name` (pasul) și numărăm
 *     sesiunile care au completat fiecare pas. Așa se vede și istoricul de
 *     dinaintea evenimentelor separate. Sesiunea Umami ≈ un om pe un dispozitiv
 *     (hash din IP + browser, sare schimbată lunar).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { google } from 'googleapis';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEBSITE_ID = '49a078c7-23dc-4a96-9c37-73bb15e9b7ba';
const API = 'https://api.umami.is/v1';
// Formularul cu 6 pași (adresa exactă la zonă, poze înainte de trimitere) e live
// din 12 nov 2026 (commit b83f61d).
const FORM_6_STEPS = '2026-11-12';
const FORM_PATH = '/cere-oferta';

const args = process.argv.slice(2);
const days = Number(args.find((a) => /^\d+$/.test(a)));
const deLaIdx = args.indexOf('--de-la');
const startDay = deLaIdx >= 0 ? args[deLaIdx + 1] : days ? null : FORM_6_STEPS;
const startAt = startDay ? Date.parse(`${startDay}T00:00:00+02:00`) : Date.now() - days * 86400000;
const panaLaIdx = args.indexOf('--pana-la');
const endAt = panaLaIdx >= 0 ? Date.parse(`${args[panaLaIdx + 1]}T23:59:59+02:00`) : Date.now();

const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, '.env.local'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
    }),
);
for (const k of Object.keys(env)) if (process.env[k]) env[k] = process.env[k];
if (!env.UMAMI_API_KEY) throw new Error('UMAMI_API_KEY lipsește din .env.local');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function umami(p, { params = {}, body } = {}) {
  const url = new URL(`${API}${p}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'x-umami-api-key': env.UMAMI_API_KEY,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 5) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`Umami ${res.status} pe ${p}: ${await res.text()}`);
    return res.json();
  }
}
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '');
const day = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' });

console.log(`Interval: ${day(startAt)} → ${day(endAt)} (formularul cu 6 pași e din ${FORM_6_STEPS})\n`);

// ——— 1. Pagina formularului și totalurile de evenimente ———
const page = await umami(`/websites/${WEBSITE_ID}/stats`, { params: { startAt, endAt, path: FORM_PATH } });
console.log(`Pagina ${FORM_PATH}: ${page.pageviews?.value ?? page.pageviews} vizualizări, ${page.visitors?.value ?? page.visitors} vizitatori`);

const EVENTS = [
  'lead_form_started', 'lead_step_completed',
  'lead_step_proiect', 'lead_step_zona', 'lead_contact_started', 'lead_step_contact',
  'lead_step_lucrare', 'lead_step_plan', 'lead_step_detalii', 'lead_step_poze', 'lead_step_extra', 'lead_step_error', 'lead_step_back',
  'lead_form_submitted', 'lead_enrich_submitted',
];
const eventTotals = await umami(`/websites/${WEBSITE_ID}/metrics`, {
  params: { startAt, endAt, type: 'event', limit: 500 },
});
console.log('\nEvenimente (total, nu oameni):');
for (const e of EVENTS) console.log(`  ${e.padEnd(24)} ${eventTotals.find((r) => r.x === e)?.y ?? 0}`);

// ——— 2. Pâlnia Umami pe evenimentele cu nume propriu ———
async function funnel(title, steps, note = '') {
  const rows = await umami('/reports/funnel', {
    body: {
      websiteId: WEBSITE_ID,
      type: 'funnel',
      filters: {},
      parameters: {
        startDate: new Date(startAt).toISOString(),
        endDate: new Date(endAt).toISOString(),
        // minute între primul și ultimul pas; o zi acoperă și cine revine seara
        window: 1440,
        steps: steps.map((value) => (value.startsWith('/') ? { type: 'path', value } : { type: 'event', value })),
      },
    },
  });
  console.log(`\n${title}${note ? `\n  ${note}` : ''}`);
  console.log('  pas                          oameni  trec mai departe');
  steps.forEach((s, i) => {
    const n = rows[i]?.visitors ?? 0;
    const next = rows[i + 1]?.visitors ?? 0;
    const rate = i === steps.length - 1 ? '' : pct(next, n);
    console.log(`  ${`${i + 1}. ${s}`.padEnd(28)} ${String(n).padStart(6)}  ${rate}`);
  });
}

await funnel(
  'Pâlnia pe om, evenimente separate pe pas (din 2026-12-12; înainte de data asta iese 0 de la „lucrare” în jos):',
  // Umami primește cel mult 8 pași.
  // Din 2026-12-12 detaliile au trei ecrane (lucrare, plan, detalii); pe un
  // interval mai vechi „lucrare” și „plan” ies 0, iar ce urmează după ele la fel:
  // acolo se citește pâlnia reconstruită, de mai jos.
  [FORM_PATH, 'lead_step_proiect', 'lead_step_zona', 'lead_step_contact',
    'lead_step_lucrare', 'lead_step_plan', 'lead_step_detalii', 'lead_form_submitted'],
);

// ——— 3. Pâlnia reconstruită din evenimentele brute (merge și pe istoric) ———
// Lista de evenimente se paginează; parametrul `name` al fiecărui
// `lead_step_completed` se citește separat (un apel pe eveniment), cu cache pe
// disc: datele unui eveniment nu se mai schimbă.
async function allEvents(search) {
  const out = [];
  for (let pageNo = 1; ; pageNo++) {
    const res = await umami(`/websites/${WEBSITE_ID}/events`, {
      params: { startAt, endAt, search, page: pageNo, pageSize: 500 },
    });
    out.push(...res.data);
    if (res.data.length === 0 || out.length >= res.count) break;
  }
  return out.filter((e) => e.eventName?.startsWith(search));
}
const leadEvents = await allEvents('lead_');
const cacheFile = path.join(os.tmpdir(), `umami-event-data-${WEBSITE_ID}.json`);
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
const needData = leadEvents.filter(
  (e) => ['lead_step_completed', 'lead_step_error', 'lead_contact_started'].includes(e.eventName) && !(e.id in cache),
);
if (needData.length) process.stderr.write(`\nCitesc parametrii pentru ${needData.length} evenimente (cache: ${cacheFile})…\n`);
for (let i = 0; i < needData.length; i += 5) {
  await Promise.all(
    needData.slice(i, i + 5).map(async (e) => {
      const rows = await umami(`/websites/${WEBSITE_ID}/event-data/${e.id}`);
      cache[e.id] = Object.fromEntries(rows.map((r) => [r.dataKey, r.stringValue ?? r.numberValue]));
    }),
  );
  if (i % 100 === 0) fs.writeFileSync(cacheFile, JSON.stringify(cache));
}
fs.writeFileSync(cacheFile, JSON.stringify(cache));

const sessions = new Map();
for (const e of leadEvents) {
  if (!sessions.has(e.sessionId))
    sessions.set(e.sessionId, { events: new Set(), steps: new Set(), device: e.device, dinLink: false });
  const s = sessions.get(e.sessionId);
  s.events.add(e.eventName);
  // Venit cu `?tip=` (cardurile din heroul homepage-ului): formularul se
  // deschide la zonă și trimite singur `proiect` la încărcare, fără ca omul să
  // fi atins ceva. Îi numărăm separat, altfel pasul de zonă pare mai rău.
  if (e.eventName === 'lead_form_started' && /(^|&)tip=/.test(e.urlQuery || '')) s.dinLink = true;
  if (e.eventName === 'lead_step_completed' && cache[e.id]?.name) s.steps.add(cache[e.id].name);
}
const STEP_ROWS = [
  ['a început formularul (lead_form_started)', (s) => s.events.has('lead_form_started')],
  ['1. proiect completat', (s) => s.steps.has('proiect')],
  ['2. zonă completată', (s) => s.steps.has('zona')],
  ['3. contact completat', (s) => s.steps.has('contact')],
  ['4a. lucrarea completată (din 12 dec)', (s) => s.steps.has('lucrare')],
  ['4b. planul completat (din 12 dec)', (s) => s.steps.has('plan')],
  ['4. detalii completate', (s) => s.steps.has('detalii')],
  ['5. poze → cerere trimisă', (s) => s.events.has('lead_form_submitted')],
  ['6. obiectiv salvat, după trimitere', (s) => s.steps.has('extra')],
];
const all = [...sessions.values()];
function printFunnel(title, list) {
  console.log(`\n${title}`);
  console.log('  pas                                        oameni  trec mai departe');
  const c = STEP_ROWS.map(([, f]) => list.filter(f).length);
  STEP_ROWS.forEach(([label], i) => {
    const rate = i === STEP_ROWS.length - 1 ? '' : pct(c[i + 1], c[i]);
    console.log(`  ${label.padEnd(42)} ${String(c[i]).padStart(6)}  ${rate}`);
  });
  return c;
}
printFunnel('Pâlnia pe om, reconstruită din `lead_step_completed` + `name` (merge pe tot istoricul):', all);
printFunnel('  … doar cei care au ales tipul pe pagină:', all.filter((s) => !s.dinLink));
printFunnel('  … doar cei veniți cu ?tip= (pasul 1 bifat automat la încărcare):', all.filter((s) => s.dinLink));

// Pe dispozitiv: unde se rupe pe telefon față de laptop.
console.log('\nPe dispozitiv (au început → contact completat → trimis):');
const byDevice = {};
for (const s of all) {
  const d = (byDevice[s.device || '?'] ??= [0, 0, 0]);
  if (s.events.has('lead_form_started')) d[0]++;
  if (s.steps.has('contact')) d[1]++;
  if (s.events.has('lead_form_submitted')) d[2]++;
}
for (const [d, [a, c, t]] of Object.entries(byDevice).sort((x, y) => y[1][0] - x[1][0]))
  console.log(`  ${d.padEnd(8)} ${a} → ${c} → ${t}`);

// Erorile de validare, pe câmp (doar din 2026-12-04).
const errors = leadEvents.filter((e) => e.eventName === 'lead_step_error');
console.log(`\nErori de validare: ${errors.length} (din 2026-12-04)`);
const byField = {};
for (const e of errors) {
  const k = `${cache[e.id]?.step ?? '?'} · ${cache[e.id]?.field ?? '?'}`;
  byField[k] = (byField[k] ?? 0) + 1;
}
for (const [k, n] of Object.entries(byField).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);

// ——— 4. Adevărul: rândurile din Sheet ———
if (!args.includes('--fara-sheet')) {
  // O singură citire (cota Sheets de 60/min e comună cu producția).
  const auth = new google.auth.JWT({
    email: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const rows =
    (await sheets.spreadsheets.values.get({ spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID, range: 'Leads!A2:Q' }))
      .data.values ?? [];
  const inRange = rows.filter((r) => {
    const t = Date.parse(r[0]);
    return t >= startAt && t <= endAt;
  });
  const bySource = {};
  for (const r of inRange) bySource[r[10] || '(gol)'] = (bySource[r[10] || '(gol)'] ?? 0) + 1;
  const dup = inRange.filter((r) => (r[16] || '').trim()).length;
  console.log(`\nSheet „Leads”: ${inRange.length} rânduri în interval (${dup} marcate duplicat). Pe sursă (col. K):`);
  for (const [k, n] of Object.entries(bySource).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${n}  ${k}`);
  console.log(`Umami a văzut ${all.filter((s) => s.events.has('lead_form_submitted')).length} oameni care au trimis (lead_form_submitted).`);
}
