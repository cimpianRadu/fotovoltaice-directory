// Ofertele prin portal, cap-coadă, prin rutele adevărate (29 dec 2026): firma urcă
// un PDF, clientul îl deschide și scrie, nimeni altcineva nu vede nimic.
// Sigur pe producție: cererea are emailul „routine-test-” (niciun email nu pleacă),
// revendicarea stă în „Revendicări Probă”, iar rândurile și fișierul se șterg la final.
//
// Usage: node scripts/e2e-oferte.mjs
//        TARGET_URL=http://localhost:3000 node scripts/e2e-oferte.mjs
// Cere CLIENT_OFFERS=on pe serverul testat. Îl rulează și scripts/e2e.mjs, suita „oferte”.

import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import { neon } from '@neondatabase/serverless';
import { del } from '@vercel/blob';
import { upload } from '@vercel/blob/client';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = (process.env.TARGET_URL || 'https://instalatori-fotovoltaice.ro').replace(/\/$/, '');
const lines = readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n');
const env = (k) =>
  process.env[k] || lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^["']|["']$/g, '');

const PROBA = 'radu.cimpian94@gmail.com';
const CLIENT = 'routine-test-oferta@example.com';
const FIRMA = 'test-oferte-e2e@example.com';
const FIRMA_NUME = 'ROUTINE TEST Oferte';
// A doua firmă de test, oprită pentru neplată, dar pornită la oferte.
const DATORNICA = 'test-oferte-neplata@example.com';
const DATORNICA_NUME = 'ROUTINE TEST Neplata';
const sql = neon(env('DATABASE_URL'));
const start = Date.now();
const leadId = new Date(start).toISOString();
const probaTs = new Date(start + 1).toISOString();
const firmaTs = new Date(start + 2).toISOString();
const datornicaTs = new Date(start + 3).toISOString();
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

const token = (payload) => {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 3_600_000 })).toString('base64url');
  return `${body}.${createHmac('sha256', env('PORTAL_SECRET')).update(body).digest('hex')}`;
};
const firma = (email) => `portal_session=${token({ kind: 'session', email })}`;
const client = (email) => `cont_session=${token({ kind: 'client-session', email })}`;
const post = (url, cookie, body, method = 'POST') =>
  fetch(`${TARGET}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });

const tests = [];
async function check(id, name, fn) {
  const t = Date.now();
  let error;
  try {
    error = (await fn()) || null;
  } catch (err) {
    error = String(err?.message || err);
  }
  tests.push({ id, name, ms: Date.now() - t, error, pass: !error });
}

const auth = new google.auth.JWT({
  email: env('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
  key: env('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = env('GOOGLE_SHEETS_SPREADSHEET_ID');
const append = (tab, row) =>
  sheets.spreadsheets.values.append({
    spreadsheetId, range: `${tab}!A:A`, valueInputOption: 'RAW', requestBody: { values: [row] },
  });

const urcate = [];
const urca = (cookie, name, type, data = PDF) =>
  upload(`oferte/${leadId.replace(/[:.]/g, '-')}/${name}`, new Blob([data], { type }), {
    access: 'private',
    contentType: type,
    handleUploadUrl: `${TARGET}/api/oferte/upload`,
    clientPayload: JSON.stringify({ leadId }),
    headers: { Cookie: cookie },
  }).then((b) => (urcate.push(b.pathname), b));
/** Doar cererea de token: spune dacă firma are voie, fără să urce nimic. */
const areVoie = async (cookie) => {
  const pathname = `oferte/${leadId.replace(/[:.]/g, '-')}/proba.pdf`;
  const r = await post('/api/oferte/upload', cookie, {
    type: 'blob.generate-client-token',
    payload: { pathname, clientPayload: JSON.stringify({ leadId }), multipart: false },
  });
  return r.status === 200;
};

const pagina = (cookie) =>
  fetch(`${TARGET}/cont/cerere/${encodeURIComponent(leadId)}`, { headers: { Cookie: cookie } }).then((r) => r.text());

/** Șterge tot ce a scris testul, inclusiv rămășițele unei rulări oprite. */
async function curata() {
  const [meta, got] = await Promise.all([
    sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(title,sheetId)' }),
    sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: ['Leads!A:D', 'Revendicări!A:I', 'Revendicări Probă!A:I', 'Conturi Dezactivate!A:B'] }),
  ]);
  const id = Object.fromEntries(meta.data.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  const [leads, real, proba, oprite] = got.data.valueRanges.map((v) => v.values ?? []);
  const ale = new Set([leadId, ...leads.filter((r) => r[3] === CLIENT).map((r) => r[0])]);
  const requests = [
    ['Leads', leads, (r) => r[3] === CLIENT],
    ['Revendicări', real, (r) => (r[2] === FIRMA_NUME && r[8] === FIRMA) || (r[2] === DATORNICA_NUME && r[8] === DATORNICA)],
    ['Revendicări Probă', proba, (r) => ale.has(r[1])],
    ['Conturi Dezactivate', oprite, (r) => r[1] === DATORNICA],
  ].flatMap(([tab, rows, mine]) =>
    rows
      .flatMap((r, i) => (mine(r) ? [i] : []))
      .reverse()
      .map((i) => ({ deleteDimension: { range: { sheetId: id[tab], dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } })),
  );
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  const ids = [...ale];
  const offers = await sql`SELECT id, files FROM offers WHERE lead_id = ANY(${ids})`;
  const oid = offers.map((o) => o.id);
  const fisiere = [...new Set([...urcate, ...offers.flatMap((o) => o.files.map((f) => f.pathname))])];
  await sql`DELETE FROM offer_views WHERE offer_id = ANY(${oid})`;
  await sql`DELETE FROM offers WHERE id = ANY(${oid})`;
  await Promise.all([
    sql`DELETE FROM client_events WHERE lead_id = ANY(${ids})`,
    sql`DELETE FROM client_lead_views WHERE lead_id = ANY(${ids})`,
    sql`DELETE FROM lead_history WHERE lead_id = ANY(${ids})`,
    sql`DELETE FROM offer_firms WHERE email IN (${FIRMA}, ${DATORNICA})`,
    fisiere.length ? del(fisiere, { token: env('BLOB_READ_WRITE_TOKEN') }) : null,
  ]);
}

const proprietar = client(CLIENT);
const strain = client('routine-test-alt-client@example.com');
let offerId = 0;
let noteId = 0;

try {
  await append('Leads', [leadId, '', 'ROUTINE TEST', CLIENT, '0712345678', 'rezidential', 'Cluj', '', '10', '', 'e2e-oferte']);
  await Promise.all([
    append('Revendicări Probă', [probaTs, leadId, 'Firma de probă (Radu)', 'Radu', '0700000000', 'discutii', '', 'self', PROBA, '', '', '', probaTs]),
    append('Revendicări', [firmaTs, leadId, FIRMA_NUME, 'ROUTINE TEST', '0700000099', 'discutii', '', 'manual', FIRMA, '', '', '', firmaTs]),
    append('Conturi Dezactivate', [datornicaTs, DATORNICA, 'plata', 'e2e-oferte: rând de test']),
    sql`INSERT INTO offer_firms (email) VALUES (${DATORNICA}) ON CONFLICT DO NOTHING`,
  ]);
  // Separat de rândul celeilalte firme: două append-uri deodată pe același tab se pot suprascrie.
  await append('Revendicări', [datornicaTs, leadId, DATORNICA_NUME, 'ROUTINE TEST', '0700000097', 'discutii', '', 'manual', DATORNICA, '', '', '', datornicaTs]);
  // Serverul ține citirile din Sheets câteva secunde: rândurile noi apar cu întârziere.
  await check('pregatire', 'Cererea de test e gata, iar firma de probă poate urca', async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 6_000));
      if (await areVoie(firma(PROBA))) return null;
    }
    return 'tokenul de încărcare e refuzat (CLIENT_OFFERS pornit?)';
  });

  await check('fara-sesiune', 'Fără sesiune de firmă nu se urcă nimic', async () =>
    (await areVoie(null)) || (await post('/api/portal/oferta', null, { leadId, files: [] })).status !== 401 ? 'a trecut' : null);

  await check('firma-nepornita', 'Firma are voie doar cât e pornită din admin', async () => {
    if (await areVoie(firma(FIRMA))) return 'a trecut înainte de pornire';
    await sql`INSERT INTO offer_firms (email) VALUES (${FIRMA}) ON CONFLICT DO NOTHING`;
    if (!(await areVoie(firma(FIRMA)))) return 'refuzată și după pornire';
    await sql`DELETE FROM offer_firms WHERE email = ${FIRMA}`;
    return (await areVoie(firma(FIRMA))) ? 'a trecut după oprire' : null;
  });

  await check('tip-gresit', 'Un fișier care nu e PDF sau poză e refuzat', async () =>
    urca(firma(PROBA), 'virus.html', 'text/html', '<b>x</b>').then(() => 'a fost acceptat', () => null));

  let blob;
  await check('trimisa', 'Oferta de 31.500 lei se salvează ca 31500, cu statusul „Ofertă trimisă”', async () => {
    blob = await urca(firma(PROBA), 'oferta-test.pdf', 'application/pdf');
    const files = [{ pathname: blob.pathname, name: 'oferta-test.pdf' }];
    const gresit = await post('/api/portal/oferta', firma(PROBA), { leadId, files, valoare: 'treizeci', putere: '10' });
    if (gresit.status !== 400) return `valoare greșită: HTTP ${gresit.status}`;
    const res = await post('/api/portal/oferta', firma(PROBA), { leadId, files, valoare: '31.500', putere: '10,5', mesaj: 'Test' });
    if (res.status !== 200) return `HTTP ${res.status}: ${await res.text()}`;
    const rows = await sql`SELECT id, valoare_fara_tva::float AS v, putere_kw::float AS kw FROM offers WHERE lead_id = ${leadId}`;
    if (rows.length !== 1) return `${rows.length} oferte în loc de 1`;
    offerId = rows[0].id;
    if (rows[0].v !== 31500 || rows[0].kw !== 10.5) return `salvat ${rows[0].v} lei, ${rows[0].kw} kW`;
    const { data } = await sheets.spreadsheets.values.get({ spreadsheetId, range: 'Revendicări Probă!A:F' });
    const status = data.values.find((r) => r[0] === probaTs)?.[5];
    return status === 'ofertat' ? null : `statusul e „${status}”`;
  });

  await check('client-vede', 'Clientul vede oferta și deschide PDF-ul; deschiderea se notează', async () => {
    if (!offerId) return 'oferta nu s-a salvat';
    let html = '';
    for (let i = 0; i < 3 && !html.includes('oferta-test.pdf'); i++) {
      if (i) await new Promise((r) => setTimeout(r, 5_000));
      html = await pagina(proprietar);
    }
    if (!html.includes('oferta-test.pdf')) return 'oferta nu apare pe pagină';
    if (!/31\.500/.test(html)) return 'suma nu apare ca 31.500';
    const f = await fetch(`${TARGET}/api/cont/oferta?id=${offerId}&f=0`, { headers: { Cookie: proprietar } });
    if (f.status !== 200 || !(await f.text()).startsWith('%PDF')) return `fișierul: HTTP ${f.status}`;
    for (let i = 0; i < 5; i++) {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM offer_views WHERE offer_id = ${offerId} AND viewer = 'client'`;
      if (n === 1) {
        // Unele telefoane cer același PDF de două ori: firma trebuie să vadă o singură deschidere.
        const cere = () => fetch(`${TARGET}/api/cont/oferta?id=${offerId}&f=0`, { headers: { Cookie: proprietar } }).then((x) => x.arrayBuffer());
        await Promise.all([cere(), cere()]);
        await new Promise((r) => setTimeout(r, 2_500));
        const [{ n: dupa }] = await sql`SELECT count(*)::int AS n FROM offer_views WHERE offer_id = ${offerId} AND viewer = 'client'`;
        return dupa === 1 ? null : `trei cereri în același minut se numără ${dupa}`;
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    return 'deschiderea nu s-a notat';
  });

  await check('mesaj', 'Mesajul clientului se salvează pe oferta lui', async () => {
    const res = await post('/api/cont/oferta-nota', proprietar, { leadId, offerId, nota: 'e2e: vreau și baterie' });
    if (res.status !== 200) return `HTTP ${res.status}: ${await res.text()}`;
    noteId = (await res.json()).note?.id ?? 0;
    const [r] = await sql`SELECT nota FROM offer_notes WHERE id = ${noteId} AND offer_id = ${offerId}`;
    return r?.nota === 'e2e: vreau și baterie' ? null : 'nu e în bază';
  });

  await check('strain', 'Alt client și altă firmă nu văd oferta și nu pot scrie sau șterge', async () => {
    const f = await fetch(`${TARGET}/api/cont/oferta?id=${offerId}&f=0`, { headers: { Cookie: strain } });
    const g = await fetch(`${TARGET}/api/cont/oferta?id=${offerId}&f=0`, { headers: { Cookie: firma(FIRMA) } });
    const a = await post('/api/cont/oferta-nota', strain, { leadId, offerId, nota: 'x' });
    const b = await post('/api/cont/oferta-nota', strain, { leadId, id: noteId }, 'DELETE');
    if (f.status === 200 || g.status === 200) return 'fișierul a ieșit';
    if (a.status !== 401 || b.status !== 401) return `mesaj HTTP ${a.status}, ștergere HTTP ${b.status}`;
    return (await pagina(strain)).includes('oferta-test.pdf') ? 'pagina arată oferta' : null;
  });

  await check('mesaj-sters', 'Clientul își șterge mesajul', async () => {
    const res = await post('/api/cont/oferta-nota', proprietar, { leadId, id: noteId }, 'DELETE');
    const rows = await sql`SELECT 1 FROM offer_notes WHERE id = ${noteId}`;
    return res.status === 200 && !rows.length ? null : `HTTP ${res.status}, ${rows.length} rânduri rămase`;
  });

  await check('neplata', 'Firma oprită pentru neplată nu poate trimite, chiar dacă e pornită la oferte', async () => {
    // Lista firmelor oprite se ține un minut pe server, deci pe producție refuzul poate întârzia.
    for (let i = 0; i < 14; i++) {
      if (!(await areVoie(firma(DATORNICA)))) {
        // Refuzul să vină din neplată, nu din altceva: fără rândul de oprire ar avea voie.
        return (await sql`SELECT 1 FROM offer_firms WHERE email = ${DATORNICA}`).length ? null : 'nu era pornită';
      }
      await new Promise((r) => setTimeout(r, 5_000));
    }
    return 'a primit voie';
  });
} finally {
  await check('curatenie', 'Rândurile și fișierele de test sunt șterse', async () => {
    await curata();
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM offers WHERE lead_id = ${leadId}`;
    return n ? `${n} oferte rămase` : null;
  });
}

const allPass = tests.every((t) => t.pass);
console.log(JSON.stringify({ target: TARGET, allPass, tests }, null, 2));
process.exit(allPass ? 0 : 1);
