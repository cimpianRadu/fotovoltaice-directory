// Portalul firmei pe telefon, apăsat ca un om (29 dec 2026): bara de jos, oferta trimisă
// de pe card, ce vede clientul și ce află firma înapoi. Pe motorul Chrome și, dacă e
// instalat (`npx playwright install webkit`), pe cel Safari.
// DOAR LOCAL, pe baza de test: scrie în ea și în „Revendicări Probă”, apoi șterge.
//
//   TARGET_URL=http://localhost:3017 node scripts/e2e-portal-telefon.mjs [--poze <folder>]
import { chromium, webkit, devices } from 'playwright';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import { neon } from '@neondatabase/serverless';
import { del } from '@vercel/blob';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = (process.env.TARGET_URL || 'http://localhost:3000').replace(/\/$/, '');
const lines = readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n');
const env = (k) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^["']|["']$/g, '');
if (new URL(TARGET).hostname !== 'localhost') throw new Error('Doar pe localhost.');
if (!new URL(env('DATABASE_URL')).pathname.includes('test')) throw new Error('Doar pe baza de test (oferte_test).');
const POZE = process.argv.includes('--poze') ? process.argv[process.argv.indexOf('--poze') + 1] : null;
if (POZE) mkdirSync(POZE, { recursive: true });

const PROBA = 'radu.cimpian94@gmail.com';
const FARA_FISA = JSON.parse(readFileSync(path.join(ROOT, 'data/afm-baterii-instalatori.json'), 'utf8')).aprobati.find((a) => !a.slug).nume;
const sql = neon(env('DATABASE_URL'));
const t0 = Date.now();
const motoare = [['chrome', chromium], ['safari', webkit]].filter(([, tip]) => existsSync(tip.executablePath())).map(([nume, tip], i) => ({
  nume, tip,
  lead: new Date(t0 + i * 10).toISOString(),
  claim: new Date(t0 + i * 10 + 2).toISOString(),
  claimCvb: new Date(t0 + i * 10 + 1).toISOString(),
  client: `routine-test-telefon-${nume}@example.com`,
  contact: `Proba ${nume}`,
}));
const token = (p) => {
  const body = Buffer.from(JSON.stringify({ ...p, exp: Date.now() + 3_600_000 })).toString('base64url');
  return `${body}.${createHmac('sha256', env('PORTAL_SECRET')).update(body).digest('hex')}`;
};
const auth = new google.auth.JWT({
  email: env('GOOGLE_SERVICE_ACCOUNT_EMAIL'), key: env('GOOGLE_PRIVATE_KEY').replace(/\\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = env('GOOGLE_SHEETS_SPREADSHEET_ID');
const append = (tab, values) =>
  sheets.spreadsheets.values.append({ spreadsheetId, range: `${tab}!A:A`, valueInputOption: 'RAW', requestBody: { values } });

const tests = [];
async function check(m, name, fn) {
  const t = Date.now();
  let error;
  try { error = (await fn()) || null; } catch (e) { error = String(e?.message || e).split('\n').slice(0, 3).join(' '); }
  tests.push({ pass: !error });
  console.log(`${error ? '✗' : '✓'} [${m}] ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)${error ? `\n    ${error}` : ''}`);
}
const vizibil = (p, sel) => p.locator(sel).filter({ visible: true });

async function telefon(m, { accepta }) {
  const b = await m.tip.launch();
  const mk = async (cookies, opts = {}) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'ro-RO', timezoneId: 'Europe/Bucharest', ...opts });
    await ctx.addCookies(cookies.map(([name, value]) => ({ name, value, url: TARGET })));
    await ctx.route('**/*', (r) => {
      const h = new URL(r.request().url());
      // Fișierul ofertei pleacă direct din browser la Vercel Blob; restul (analytics) nu pleacă.
      const permis = h.hostname === 'localhost' || h.hostname === 'vercel.com' || h.hostname.endsWith('.blob.vercel-storage.com') || h.protocol === 'data:' || h.protocol === 'blob:';
      return permis ? r.continue() : r.abort();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12_000);
    p.erori = [];
    p.on('pageerror', (e) => p.erori.push(e.message));
    p.on('console', (c) => c.type() === 'error' && !/ERR_FAILED/.test(c.text()) && p.erori.push(`${new URL(p.url()).pathname}: ${c.text().split('\n').filter((l, i) => !i || /^[+-]\s/.test(l)).slice(0, 7).join(' ').slice(0, 500)}`));
    // Bulina de dezvoltare Next stă peste primul tab; pe site nu există.
    await p.addInitScript(() => {
      const css = new CSSStyleSheet();
      css.replaceSync('nextjs-portal{display:none!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
    });
    return p;
  };
  const poza = (p, n) => (POZE ? p.screenshot({ path: path.join(POZE, `${m.nume}-${n}.png`) }) : null);
  const firma = [['portal_session', token({ kind: 'session', email: PROBA })], ['portal_hint', '1']];
  const p = await mk(firma);
  const nav = p.locator('[data-portal-nav]');
  const tab = (n) => nav.getByRole('link', { name: new RegExp(n) });
  const lat = () => p.evaluate(() => document.documentElement.scrollWidth <= screen.width);
  try {
    await p.goto(`${TARGET}/portal`, { waitUntil: 'load', timeout: 60_000 });
    if (accepta) await check(m.nume, 'Condițiile noi: modalul spune ce s-a schimbat și se închide după bife', async () => {
      const d = p.getByRole('dialog').first();
      await d.waitFor({ timeout: 15_000 });
      if (!(await d.innerText()).includes('clientul vă poate scrie un mesaj')) return 'nu spune ce s-a schimbat';
      await poza(p, 'conditii');
      for (const c of await d.locator('input[type=checkbox]').all()) await c.check({ force: true });
      await d.getByRole('button').filter({ hasText: /accept|continu/i }).last().click();
      await d.waitFor({ state: 'hidden', timeout: 20_000 });
    });
    await nav.waitFor({ timeout: 20_000 });
    await p.waitForTimeout(1500);

    await check(m.nume, 'Cele 4 taburi se deschid și se aprind, fără ca pagina să se lățească', async () => {
      for (const [n, hash, text] of [['Alerte', '#alerte', 'Alerte pe județ'], ['Cont', '#cont', 'Utilizatorii firmei'], ['Clienții mei', '', 'De actualizat']]) {
        await tab(n).tap();
        await vizibil(p, `text=${text}`).first().waitFor({ timeout: 5_000 });
        if (new URL(p.url()).hash !== hash) return `${n}: adresa ${p.url()}`;
        if ((await tab(n).getAttribute('aria-current')) !== 'page') return `${n} nu se aprinde`;
        if (!(await lat())) return `${n}: pagina e mai lată decât ecranul`;
        await poza(p, `tab-${n.replace(/\W/g, '')}`);
      }
      await tab('Cereri noi').tap();
      await p.waitForURL('**/cereri**', { timeout: 30_000 });
      await vizibil(p, '[data-cerere]').first().waitFor({ timeout: 20_000 });
      const y = await vizibil(p, '[data-cerere]').first().evaluate((e) => e.getBoundingClientRect().top);
      if (y > 664 * 0.6) return `prima cerere începe abia la ${Math.round(y)}px`;
      await tab('Clienții mei').tap();
      await p.waitForURL('**/portal', { timeout: 30_000 });
    });

    await check(m.nume, 'Bara: ținte de minim 44px, iar bula Watt stă deasupra ei', async () => {
      const mici = await nav.locator('a').evaluateAll((a) => a.filter((e) => e.getBoundingClientRect().height < 44).length);
      if (mici) return `${mici} ținte prea mici`;
      return p.evaluate(() => {
        const n = document.querySelector('[data-portal-nav]').getBoundingClientRect();
        const peste = [...document.querySelectorAll('body *')].filter((e) => {
          const s = getComputedStyle(e), r = e.getBoundingClientRect();
          return s.position === 'fixed' && s.visibility !== 'hidden' && s.display !== 'none' && s.pointerEvents !== 'none' && r.width > 20 && r.height > 20 && r.height < 300 && !e.closest('[data-portal-nav]') && !e.closest('nextjs-portal') && r.bottom > n.top + 1 && r.top < n.bottom;
        });
        return peste.length ? `peste bară: ${peste[0].className.toString().slice(0, 60)}` : null;
      });
    });

    await check(m.nume, 'Al doilea tap pe „Clienții mei” urcă la căutare', async () => {
      await p.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }));
      await tab('Clienții mei').tap();
      await p.waitForFunction(() => scrollY < 5, null, { timeout: 4_000 });
    });

    const card = () => p.locator('li, article, div').filter({ hasText: m.contact }).filter({ has: p.getByRole('button', { name: 'Trimite oferta' }) }).last();
    await check(m.nume, 'Căutarea rămâne la vedere în josul listei și duce la rezultat', async () => {
      const el = p.locator('#portal-cauta');
      await p.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
      await p.waitForTimeout(400);
      const sus = await el.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + 60, r.top + r.height / 2) === e ? r.top : -1; });
      if (sus < 60 || sus > 90) return `căutarea e la ${Math.round(sus)}px`;
      const jos = await p.getByRole('group', { name: 'Filtrează după status' }).evaluate((e) => e.parentElement.getBoundingClientRect().bottom);
      if (jos > 175) return `antetul, căutarea și filtrele țin ${Math.round(jos)}px`;
      await poza(p, 'cautare-jos');
      await el.fill(m.contact);
      const card = vizibil(p, `text=${m.contact}`).first();
      await card.waitFor({ timeout: 5_000 });
      await p.waitForTimeout(400);
      const y = await card.evaluate((e) => e.getBoundingClientRect().top);
      await el.fill('');
      return y > jos && y < 500 ? null : `rezultatul e la ${Math.round(y)}px`;
    });

    await check(m.nume, 'Bara stă pe tot site-ul, dar nu pe formulare și pe pagina clientului', async () => {
      const s = await mk(firma);
      for (const [cale, cu] of [['/firme', 1], ['/ghid', 1], ['/pentru-instalatori', 1], ['/cere-oferta', 0], ['/listeaza-firma', 0], ['/portal/login', 0], ['/', 1]]) {
        await s.goto(`${TARGET}${cale}`, { waitUntil: 'load', timeout: 60_000 });
        if (cale === '/portal/login' && new URL(s.url()).pathname !== cale) continue;
        await s.waitForTimeout(700);
        const are = await vizibil(s, '[data-portal-nav]').count();
        if (are !== cu) return `${cale}: ${are ? 'apare' : 'lipsește'}`;
        if (!cu) continue;
        if (await s.locator('[data-portal-nav] [aria-current]').count()) return `${cale}: un tab e aprins`;
        await s.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
        await s.waitForTimeout(300);
        const acoperit = await s.evaluate(() => document.querySelector('[data-footer-site]').getBoundingClientRect().bottom - document.querySelector('[data-portal-nav]').getBoundingClientRect().top);
        if (acoperit > 1) return `${cale}: bara acoperă ${Math.round(acoperit)}px din footer`;
        if (!(await s.evaluate(() => document.documentElement.scrollWidth <= screen.width))) return `${cale}: pagina e mai lată decât ecranul`;
      }
      await s.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await s.waitForTimeout(1_800);
      await poza(s, 'prima-pagina');
      await s.locator('[data-portal-nav]').getByRole('link', { name: 'Clienții mei' }).tap();
      await s.waitForURL('**/portal', { timeout: 30_000 });
      await s.locator('#portal-cauta').waitFor({ timeout: 10_000 });
      return s.erori.join(' | ') || null;
    });

    await check(m.nume, 'Oferta de pe card: greșeli prinse, dublu tap, o singură ofertă', async () => {
      await p.locator('#portal-cauta').fill(m.contact);
      await p.getByRole('button', { name: 'Trimite oferta' }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
      await poza(p, 'card');
      await card().getByRole('button', { name: 'Trimite oferta' }).filter({ visible: true }).first().tap();
      const d = p.getByRole('dialog').filter({ hasText: 'Oferta pentru' });
      const trimite = d.getByRole('button', { name: 'Trimite clientului' });
      await trimite.tap();
      await d.getByText('Alege fișierul cu oferta.').waitFor({ timeout: 3_000 });
      await d.locator('input[type=file]').setInputFiles({ name: 'Oferta 10 kW.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
      await d.getByPlaceholder('31.500').fill('abc');
      await trimite.tap();
      await d.getByText('Scrie valoarea în lei').waitFor({ timeout: 3_000 });
      await d.getByPlaceholder('31.500').fill('31.500');
      await d.getByText('Clientul vede: 31.500 lei fără TVA').waitFor({ timeout: 3_000 });
      if (await d.getByText('Scrie valoarea în lei').count()) return 'eroarea rămâne pe ecran după corectare';
      const mic = await d.locator('input:not([type=file]), textarea').evaluateAll((e) => e.filter((x) => parseFloat(getComputedStyle(x).fontSize) < 16).length);
      if (mic) return `${mic} câmpuri sub 16px (Safari mărește pagina)`;
      await poza(p, 'modal');
      await trimite.dblclick();
      await p.getByText('Oferta e trimisă.').filter({ visible: true }).waitFor({ timeout: 30_000 });
      await poza(p, 'trimisa');
      const [{ n, v }] = await sql`SELECT count(*)::int AS n, max(valoare_fara_tva)::float AS v FROM offers WHERE lead_id = ${m.lead}`;
      return n === 1 && v === 31500 ? null : `${n} oferte, ${v} lei`;
    });

    const c = await mk([['cont_session', token({ kind: 'client-session', email: m.client })]]);
    await check(m.nume, 'Clientul vede oferta, o deschide și îi scrie firmei', async () => {
      for (let i = 0; i < 3; i++) {
        await c.goto(`${TARGET}/cont/cerere/${encodeURIComponent(m.lead)}`, { waitUntil: 'load', timeout: 60_000 });
        if (await c.getByText('Oferta-10-kW.pdf').count()) break;
        await c.waitForTimeout(5_000);
      }
      await c.getByText('Oferta-10-kW.pdf').first().scrollIntoViewIfNeeded();
      const href = await c.locator('a', { hasText: 'Oferta-10-kW.pdf' }).first().getAttribute('href');
      const id = new URL(href, TARGET).searchParams.get('id');
      // Două deschideri la o oră distanță: prima se mută în trecut, direct în baza de test.
      for (const inainte of [true, false]) {
        const r = await c.request.get(`${TARGET}${href}`);
        if (r.status() !== 200) return `fișierul: HTTP ${r.status()}`;
        await c.waitForTimeout(1_500);
        if (inainte) await sql`UPDATE offer_views SET at = at - interval '1 hour' WHERE offer_id = ${id}`;
      }
      await c.getByPlaceholder(/aș vrea și baterie/).fill('Vreau și baterie, sunați-mă după 17');
      await c.getByRole('button', { name: 'Trimiteți firmei' }).tap();
      await c.getByText('Firma vede mesajul în portal.').waitFor({ timeout: 10_000 });
      await poza(c, 'client-oferta');
      return (await c.evaluate(() => document.documentElement.scrollWidth <= screen.width)) ? null : 'pagina clientului e mai lată decât ecranul';
    });
    await check(m.nume, 'Eticheta Casa Verde apare doar la firma aprobată', async () => {
      const n = await c.getByText('instalator aprobat de AFM').count();
      if (n !== 1) return `apare de ${n} ori în loc de una`;
      await c.getByText('instalator aprobat de AFM').scrollIntoViewIfNeeded();
      await poza(c, 'client-eticheta');
      const li = await c.locator('li').filter({ hasText: 'instalator aprobat de AFM' }).last().innerText();
      return li.includes('Firma de probă') ? 'e pe firma greșită' : null;
    });

    await check(m.nume, 'Firma vede pe card că oferta a fost deschisă și mesajul', async () => {
      await p.reload({ waitUntil: 'load' });
      await nav.waitFor();
      await p.waitForTimeout(1500);
      await p.locator('#portal-cauta').fill(m.contact);
      await vizibil(p, 'text=Clientul a deschis oferta de 2 ori').first().waitFor({ timeout: 10_000 });
      await vizibil(p, 'text=ultima dată').first().waitFor({ timeout: 3_000 });
      await poza(p, 'card-deschideri');
      await vizibil(p, 'text=Un mesaj despre ofertă').first().waitFor({ timeout: 3_000 });
      await vizibil(p, 'text=Un mesaj despre ofertă').first().tap();
      await vizibil(p, 'text=Vreau și baterie, sunați-mă după 17').first().waitFor({ timeout: 5_000 });
      await poza(p, 'card-raspuns');
    });

    await check(m.nume, 'Vizitatorul fără cont nu vede bara, iar pe calculator taburile rămân sus', async () => {
      const v = await mk([]);
      await v.goto(`${TARGET}/cereri`, { waitUntil: 'load', timeout: 60_000 });
      await v.getByRole('heading', { name: 'Cereri active de la clienți' }).waitFor({ timeout: 10_000 });
      if (await v.locator('[data-portal-nav]').count()) return 'vizitatorul vede bara';
      await v.goto(`${TARGET}/`, { waitUntil: 'load', timeout: 60_000 });
      await v.waitForTimeout(700);
      if (await v.locator('[data-portal-nav]').count()) return 'vizitatorul vede bara pe prima pagină';
      const d = await mk(firma, { ...devices['Desktop Chrome'], defaultBrowserType: undefined, viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
      await d.goto(`${TARGET}/portal`, { waitUntil: 'load', timeout: 60_000 });
      await d.getByRole('tab', { name: /Cererile mele/ }).waitFor({ timeout: 10_000 });
      await poza(d, 'calculator');
      return (await d.locator('[data-portal-nav]').isVisible()) ? 'bara apare pe calculator' : null;
    });
    await check(m.nume, 'Nicio eroare JavaScript', async () => [...p.erori, ...c.erori].join(' | ') || null);
  } finally {
    await b.close();
  }
}

async function curata() {
  const leads = motoare.map((m) => m.lead);
  const [meta, got] = await Promise.all([
    sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(title,sheetId)' }),
    sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: ['Leads!A:D', 'Revendicări Probă!A:B'] }),
  ]);
  const id = Object.fromEntries(meta.data.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  const [l, r] = got.data.valueRanges.map((v) => v.values ?? []);
  const ale = new Set([...leads, ...l.filter((x) => /^routine-test-telefon-/.test(x[3] || '')).map((x) => x[0])]);
  const requests = [['Leads', l, 0], ['Revendicări Probă', r, 1]].flatMap(([t, rows, col]) =>
    rows.flatMap((x, i) => (ale.has(x[col]) ? [i] : [])).reverse()
      .map((i) => ({ deleteDimension: { range: { sheetId: id[t], dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } })));
  if (requests.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  const offers = await sql`SELECT id, files FROM offers WHERE lead_id = ANY(${[...ale]})`;
  const files = offers.flatMap((o) => o.files.map((f) => f.pathname));
  if (files.length) await del(files, { token: env('BLOB_READ_WRITE_TOKEN') });
  await sql`DELETE FROM offers WHERE id = ANY(${offers.map((o) => o.id)})`;
  return requests.length;
}

try {
  await sql`DELETE FROM acorduri_firme WHERE email = ${PROBA} AND versiune = '2026-12-29'`;
  await append('Leads', motoare.map((m) => [m.lead, '', m.contact, m.client, '0712345678', 'rezidential', 'Cluj', '', '10', '', 'e2e-telefon']));
  await append('Revendicări Probă', motoare.flatMap((m) => [
    [m.claimCvb, m.lead, FARA_FISA, 'TEST', '0700000098', 'discutii', '', 'self', 'test-cvb-e2e@example.com', '', '', '', m.claimCvb],
    [m.claim, m.lead, 'Firma de probă (Radu)', 'Radu', '0700000000', 'discutii', '', 'self', PROBA, '', '', '', m.claim],
  ]));
  await new Promise((r) => setTimeout(r, 6_000));
  if (!motoare.length) throw new Error('Niciun browser Playwright instalat.');
  for (const [i, m] of motoare.entries()) await telefon(m, { accepta: i === 0 });
} finally {
  await check('-', 'Rândurile și fișierele de test sunt șterse', async () => ((await curata()) >= motoare.length * 3 ? null : 'mai puține rânduri decât am scris'));
}
process.exit(tests.every((t) => t.pass) ? 0 : 1);
