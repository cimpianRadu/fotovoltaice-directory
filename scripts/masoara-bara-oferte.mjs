#!/usr/bin/env node
/**
 * Au ajutat bara de jos de pe telefon și ofertele prin portal? (din 29 dec 2026)
 * Pragurile și data citirii: docs/MASURARE_BARA_OFERTE.md. Doar citește.
 *
 *   node scripts/masoara-bara-oferte.mjs                                        ultimele 28 de zile
 *   node scripts/masoara-bara-oferte.mjs --de-la 2026-12-01 --pana-la 2026-12-28   un interval
 *   … --json                                                                    pentru comparat
 *
 * Bara există doar sub 640px, deci calculatorul e grupul de control: dacă și acolo
 * cifra se mișcă la fel, schimbarea vine din sezon, nu din bară.
 *
 * Unitatea e vizita (visitId din Umami) care a trecut prin /portal. Numitorul nu
 * folosește `portal_tab`, care nu exista înainte și ar strica comparația.
 * Umami e un minim (blocantele de reclame); ofertele se citesc din Neon.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://api.umami.is/v1/websites/49a078c7-23dc-4a96-9c37-73bb15e9b7ba';
const envFile = readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n');
const env = (k) =>
  process.env[k] || envFile.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^["']|["']$/g, '');
const opt = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : undefined);

const endAt = opt('--pana-la') ? Date.parse(`${opt('--pana-la')}T23:59:59+02:00`) : Date.now();
const startAt = opt('--de-la') ? Date.parse(`${opt('--de-la')}T00:00:00+02:00`) : endAt - 28 * 86_400_000;

async function page(search, n) {
  const url = new URL(`${SITE}/events`);
  for (const [k, v] of Object.entries({ startAt, endAt, search, page: n, pageSize: 500 })) url.searchParams.set(k, String(v));
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { 'x-umami-api-key': env('UMAMI_API_KEY'), accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status !== 429 || i >= 5) throw new Error(`Umami ${r.status}: ${await r.text()}`);
    await new Promise((d) => setTimeout(d, 1500 * (i + 1)));
  }
}
async function events(search) {
  const out = [];
  for (let n = 1; ; n++) {
    const r = await page(search, n);
    out.push(...r.data);
    if (!r.data.length || out.length >= r.count) return out;
  }
}

const all = new Map();
const [admin, ...liste] = await Promise.all(['/admin', '/portal', '/cereri', 'portal_', 'claim'].map(events));
// Telefoanele și calculatoarele care intră și în /admin sunt ale lui Radu, nu ale firmelor.
const aleNoastre = new Set(admin.filter((e) => e.urlPath?.startsWith('/admin')).map((e) => e.sessionId));
for (const list of liste) for (const e of list) if (!aleNoastre.has(e.sessionId)) all.set(e.id, e);

const visits = new Map();
for (const e of all.values()) {
  const v = visits.get(e.visitId) ?? { phone: e.device === 'mobile', session: e.sessionId, paths: new Set(), names: new Set() };
  if (e.eventName) v.names.add(e.eventName);
  else v.paths.add(e.urlPath);
  visits.set(e.visitId, v);
}
const ACTIUNI = ['portal_status_set', 'portal_note_added', 'portal_claim_released', 'portal_reserved_taken', 'portal_alerts_saved'];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

function grup(phone) {
  const list = [...visits.values()].filter((v) => v.phone === phone && v.paths.has('/portal'));
  const n = list.length;
  const count = (f) => list.filter(f).length;
  const cereri = count((v) => v.paths.has('/cereri'));
  const actiune = count((v) => ACTIUNI.some((a) => v.names.has(a)));
  const preluat = count((v) => [...v.names].some((x) => /claim.*(submit|success|complet)/.test(x)));
  return {
    vizite: n,
    oameni: new Set(list.map((v) => v.session)).size,
    siCereriNoi: cereri, siCereriNoiPct: pct(cereri, n),
    cuActiune: actiune, cuActiunePct: pct(actiune, n),
    cuPreluare: preluat, cuPreluarePct: pct(preluat, n),
    cuTabAtins: count((v) => v.names.has('portal_tab')),
  };
}

const sql = neon(env('DATABASE_URL'));
const [a, b] = [new Date(startAt).toISOString(), new Date(endAt).toISOString()];
const [oferte, marcate, pornite] = await Promise.all([
  sql`SELECT o.id, o.firm_name, o.created_at, o.valoare_fara_tva IS NOT NULL AS cu_valoare,
        (SELECT min(at) FROM offer_views v WHERE v.offer_id = o.id AND v.viewer = 'client') AS deschisa
      FROM offers o WHERE o.withdrawn_at IS NULL AND o.created_at BETWEEN ${a} AND ${b} ORDER BY o.created_at`,
  sql`SELECT count(DISTINCT claim_ts)::int AS n FROM lead_history
      WHERE field = 'stare_firma' AND to_value = 'ofertat' AND by = 'firma' AND at BETWEEN ${a} AND ${b}`,
  sql`SELECT count(*)::int AS n FROM offer_firms`.catch(() => [{ n: 0 }]),
]);
const mesaje = await sql`SELECT count(*)::int AS n FROM offer_notes WHERE created_at BETWEEN ${a} AND ${b}`.catch(() => [{ n: 0 }]);

const zi = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' });
const out = {
  interval: `${zi(startAt)} → ${zi(endAt)}`,
  evenimenteCuNume: [...new Set([...all.values()].map((e) => e.eventName).filter(Boolean))].sort(),
  telefon: grup(true),
  calculator: grup(false),
  oferte: {
    adresePornite: pornite[0].n,
    trimise: oferte.length,
    firme: [...new Set(oferte.map((o) => o.firm_name))],
    deschiseDeClient: oferte.filter((o) => o.deschisa).length,
    cuValoare: oferte.filter((o) => o.cu_valoare).length,
    mesajeClient: mesaje[0].n,
    lucrariMarcateOfertat: marcate[0].n,
  },
};
if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`Interval: ${out.interval}\n`);
  console.table({ telefon: out.telefon, 'calculator (control)': out.calculator });
  console.log('Oferte prin portal:', out.oferte);
  console.log('Evenimente văzute:', out.evenimenteCuNume.join(', '));
}
