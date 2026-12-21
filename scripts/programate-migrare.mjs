#!/usr/bin/env node
/**
 * Cererile vechi cu termenul „peste 3 luni” primesc luna montajului (16 dec 2026,
 * decizia lui Radu): luna cererii + 3. Dacă a fost reactivată între timp („sunt
 * gata”), se numără de la reactivare.
 *
 * - Luna se scrie în BH doar unde e goală. Cererile ascunse, comasate sau închise
 *   se sar.
 * - Unde data intrării în feed (1 ale lunii dinainte) a trecut deja, cererea
 *   rămâne în feed, fără alertă nouă: BI primește data ei de pornire (trimiterea
 *   sau reactivarea), ca vechimea de pe card să nu se schimbe.
 * - Restul trec în lista „Programate” și intră în feed, cu alertă, la data lor
 *   (cronul claim-nudge, lib/programate).
 *
 * Rulează DUPĂ scripts/setup-programate.mjs. Implicit doar arată; `--apply` scrie,
 * într-un singur apel.
 * Usage: node scripts/programate-migrare.mjs [--apply]
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { google } from 'googleapis';

const APPLY = process.argv.includes('--apply');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const env = Object.fromEntries(
  readFileSync(path.join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
    }),
);
const auth = new google.auth.JWT({
  email: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  key: env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;

// Indicii din lib/sheets.ts (getLeadsSince).
const COL = { status: 12, duplicat: 16, crm: 21, termen: 28, reactivata: 42, luna: 59, inFeed: 60 };
const CLOSED = new Set(['castigata', 'altundeva', 'renuntat', 'inactiva']);
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

const bucharestDay = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Bucharest' });
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
const label = (ym) => `${LUNI[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties' });
const cols = meta.data.sheets.find((s) => s.properties.title === 'Leads').properties.gridProperties.columnCount;
if (cols < 62 && APPLY) {
  console.error(`STOP: „Leads” are ${cols} coloane. Rulează întâi node scripts/setup-programate.mjs.`);
  process.exit(1);
}

// Tot tabul: pe o grilă încă îngustă (rulare de probă) BH-BJ lipsesc, deci sunt goale.
const rows = (await sheets.spreadsheets.values.get({ spreadsheetId, range: 'Leads' })).data.values || [];
const today = bucharestDay(new Date());
const data = [];
const raport = { programate: [], inFeed: [] };

rows.forEach((r, i) => {
  if (!Number.isFinite(Date.parse(r[0] || ''))) return; // antet, rânduri goale
  if ((r[COL.termen] || '').trim() !== 'peste-3-luni') return;
  if ((r[COL.luna] || '').trim()) return;
  if (r[COL.status] === 'Ascuns' || (r[COL.duplicat] || '').trim()) return;
  if (CLOSED.has((r[COL.crm] || '').trim().toLowerCase())) return;
  if ((r[3] || '').trim().toLowerCase().startsWith('routine-test-')) return;

  const start = [r[0], r[COL.reactivata]].filter((x) => Number.isFinite(Date.parse(x || ''))).sort().at(-1);
  const luna = addMonths(bucharestDay(new Date(start)).slice(0, 7), 3);
  const intrare = `${addMonths(luna, -1)}-01`;
  const row = i + 1;
  data.push({ range: `Leads!BH${row}`, values: [[luna]] });
  const line = `${r[0].slice(0, 10)} · ${r[6] || '?'} · ${label(luna)} (intră ${intrare})`;
  if (intrare <= today) {
    data.push({ range: `Leads!BI${row}`, values: [[start]] });
    raport.inFeed.push(line);
  } else {
    raport.programate.push(line);
  }
});

console.log(`Trec în „Programate” (${raport.programate.length}), intră în feed cu alertă la data lor:`);
raport.programate.forEach((l) => console.log(`  ${l}`));
console.log(`\nRămân în feed, fără alertă nouă (${raport.inFeed.length}), data intrării a trecut:`);
raport.inFeed.forEach((l) => console.log(`  ${l}`));

if (!data.length) {
  console.log('\nNimic de scris.');
} else if (!APPLY) {
  console.log(`\n(dry) ${data.length} celule de scris. Rulează cu --apply.`);
} else {
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data },
  });
  console.log(`\nScrise ${data.length} celule.`);
}
