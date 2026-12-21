import {
  LEAD_STATUSES,
  CONTACT_STATES,
  CLAIM_SOURCES,
  FIRM_STATUSES,
  clearsOfferMark,
  deriveClaimStatus,
  isLeadClosed,
  isSameClient,
  isSameFirm,
  joinRequestedFirms,
  parseRequestedFirms,
  type LeadStatus,
  type ContactState,
  type LeadNote,
  type ClaimSource,
  type ClaimStatus,
  type FirmStatus,
} from './sheets-shared';
import { google } from 'googleapis';
import type { Attribution } from './attribution';
import { logLeadChange, type LeadChangeBy } from './lead-history';
import { isProgramata } from './programare-shared';
import { isProbaAccount } from './portal-auth';

function getAuth() {
  return new google.auth.GoogleAuth({
    credentials: {
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_SPREADSHEET_ID!;

/**
 * Sheets limitează cererile la 60 de citiri pe minut per utilizator, iar noi
 * consumăm 3 la fiecare încărcare de /admin/crm (care e force-dynamic, deci
 * fiecare click pe un filtru e o încărcare nouă). Peste limită, API-ul răspunde
 * 429 și pagina rămânea cu o bandă roșie în loc de date. Un 429 nu e o eroare
 * de aplicație, e „mai încearcă", deci îl tratăm ca atare în loc să-l arătăm.
 */
async function withRetry<T>(op: () => Promise<T>, label: string): Promise<T> {
  const DELAYS_MS = [400, 1200, 3000];
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await op();
      // Orice scriere golește memoria scurtă a citirilor (readRows), ca pagina de
      // după o modificare să nu arate datele de dinainte.
      if (!label.startsWith('read ')) clearReadCache();
      return result;
    } catch (err) {
      const status = (err as { code?: number; status?: number }).code
        ?? (err as { status?: number }).status;
      const retriable = status === 429 || status === 503;
      if (retriable) logQuotaEvent(label, status, attempt, attempt >= DELAYS_MS.length);
      if (!retriable || attempt >= DELAYS_MS.length) throw err;
      console.warn(`[sheets] ${label}: ${status}, reîncerc în ${DELAYS_MS[attempt]}ms`);
      await new Promise((r) => setTimeout(r, DELAYS_MS[attempt]));
    }
  }
}

/**
 * Notează în Neon fiecare 429/503 (24 oct 2026), ca să știm cât de des lovim
 * limita pe site înainte să mutăm cererile din Sheets. Fără să aștepte și fără
 * să arunce: măsurătoarea nu are voie să încetinească sau să strice citirea.
 * Local nu scrie nimic: scripturile și `next dev` ar amesteca cifrele.
 */
function logQuotaEvent(label: string, status: number, attempt: number, final: boolean) {
  if (!process.env.VERCEL || !process.env.DATABASE_URL) return;
  void import('./db')
    .then(({ db }) => db()`
      INSERT INTO sheets_quota_events (label, status, attempt, final)
      VALUES (${label}, ${status}, ${attempt}, ${final})
    `)
    .catch(() => {});
}

async function appendRow(sheetName: string, values: string[]) {
  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });

  await withRetry(() => sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `${sheetName}!A:A`,
    // RAW (not USER_ENTERED): keep submitted text verbatim — phone numbers keep
    // their leading 0, and values starting with '=' can't become spreadsheet formulas.
    valueInputOption: 'RAW',
    requestBody: {
      values: [values],
    },
  }), `append ${sheetName}`);
}

/**
 * Memoria scurtă a citirilor (24 oct 2026). Limita Google e de 60 de citiri pe
 * minut, comună pentru site, admin, cronuri și scripturile locale, iar o singură
 * pagină citea același tab de mai multe ori (portalul, o revendicare, un răspuns
 * din email). Acum, în aceeași instanță, citirile aceluiași tab din 5 secunde
 * împart o singură cerere spre Google, iar cele simultane așteaptă aceeași.
 *
 * Funcțiile care citesc ca să scrie pe un rând anume (findLeadRow, findClaimRow,
 * upsert-urile) folosesc readRowsFresh: un rând mutat între timp ar însemna
 * scrierea în rândul greșit. Orice scriere golește memoria (withRetry).
 */
const READ_CACHE_MS = 5_000;
const readCache = new Map<string, { at: number; rows: Promise<string[][]> }>();

function clearReadCache() {
  readCache.clear();
}

async function readRows(sheetName: string): Promise<string[][]> {
  const hit = readCache.get(sheetName);
  const pending =
    hit && Date.now() - hit.at < READ_CACHE_MS
      ? hit.rows
      : (() => {
          const rows = readRowsFresh(sheetName);
          readCache.set(sheetName, { at: Date.now(), rows });
          rows.catch(() => readCache.delete(sheetName));
          return rows;
        })();
  // Copie pentru fiecare apelant: unele funcții modifică rândurile primite.
  return (await pending).map((r) => r.slice());
}

async function readRowsFresh(sheetName: string): Promise<string[][]> {
  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });

  const res = await withRetry(
    () =>
      sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        // Range lat deliberat, cu rezervă peste ultima coloană folosită (BJ).
        // Când s-au adăugat AH-AJ (atribuirea) range-ul a rămas la A:AG, așa că
        // acele coloane se scriau dar se citeau mereu goale. Celelalte taburi au
        // mai puține coloane, un range mai lat nu le afectează: rândurile vin
        // pur și simplu mai scurte.
        range: `${sheetName}!A:BM`,
      }),
    `read ${sheetName}`,
  );

  return (res.data.values as string[][] | undefined) ?? [];
}

/**
 * Indexul singurului rând (după header) pe care se potrivește cheia, -1 dacă
 * nu e niciunul. Timestamp-ul din coloana A e cheia rândului peste tot, dar
 * Sheets nu-l ține unic: pe 5 aug 2026 un script scris de mână a dat aceeași
 * oră la două fișe din CRM Firme și la două revendicări pe aceeași cerere, iar
 * findIndex scria mereu pe prima. La două potriviri refuzăm: altfel statusul
 * sau nota ajung în fișa altei firme.
 */
function findUniqueRow(rows: string[][], match: (r: string[]) => boolean, sheetName: string): number {
  let index = -1;
  for (let i = 1; i < rows.length; i++) {
    if (!match(rows[i])) continue;
    if (index !== -1) {
      throw new Error(
        `Rândurile ${index + 1} și ${i + 1} din tabul ${sheetName} au aceeași cheie (${rows[i][0]}). ` +
          'Dă-le timestamp-uri diferite în Sheet, apoi încearcă din nou.',
      );
    }
    index = i;
  }
  return index;
}

export async function saveLeadToSheet(lead: {
  numeCompanie?: string;
  numeContact: string;
  email: string;
  telefon: string;
  tipProiect: string;
  judet: string;
  suprafata?: string;
  putere?: string;
  mesaj?: string;
  sourcePage?: string;
  /** Firmele cerute explicit de client, 0..MAX_REQUESTED_FIRMS. Coloana L. */
  firmeSolicitate?: string[];
  segment?: string;
  gdprConsent?: string;
  tipAcoperis?: string;
  fazare?: string;
  consumLunar?: string;
  finantare?: string;
  localitate?: string;
  stocare?: string;
  wallbox?: string;
  termen?: string;
  bransament?: string;
  canal?: string;
  campanie?: string;
  paginaIntrare?: string;
  intervalApel?: string;
  tipLucrare?: string;
  capacitateBaterie?: string;
  buget?: string;
  dependentaFinantare?: string;
  invertorTip?: string;
  invertorModel?: string;
  /** „AAAA-LL”, doar la termenul „peste 3 luni” (16 dec 2026). */
  lunaMontaj?: string;
}): Promise<string> {
  const timestamp = new Date().toISOString();
  await appendRow('Leads', [
    timestamp,
    lead.numeCompanie || '',
    lead.numeContact,
    lead.email,
    lead.telefon,
    lead.tipProiect,
    lead.judet,
    lead.suprafata || '',
    lead.putere || '',
    lead.mesaj || '',
    lead.sourcePage || 'cere-oferta',
    // L — firmele cerute de client, „; " între ele (vezi parseRequestedFirms).
    // Până pe 21 aug 2026 aici intra o singură firmă, cea de pe pagina de start.
    joinRequestedFirms(lead.firmeSolicitate || []),
    'Nou', // coloana Status
    lead.segment || 'comercial', // N — Segment (trailing — nu mută coloanele existente)
    '', // O — „Email trimis", marcaj rezervat scripts/outreach.mjs. NU scrie aici:
    //     orice text non-gol face scriptul să creadă că leadul e deja procesat.
    '', // P — Mesaj ascuns (completat separat, vezi getLeadsSince)
    '', // Q — Duplicat al: timestamp-ul cererii canonice, scris de
    //     scripts/merge-leads.mjs când rândul e o retrimitere a aceleiași
    //     cereri. Non-gol = rândul nu se mai arată nicăieri (vezi isLeadHidden).
    lead.gdprConsent || '', // R — Consimțământ GDPR
    lead.tipAcoperis || '',  // S — Tip acoperiș
    lead.fazare || '',       // T — Alimentare (mono/trifazat)
    lead.consumLunar || '',  // U — Consum lunar declarat
    '', // V — Status CRM: gol = „Nouă" (vezi readCrmFields). Se scrie din /admin/crm.
    '', // W — Note CRM
    '', // X — Contactat de o firmă
    lead.finantare || '',    // Y — Ruta de finanțare declarată de client
    lead.localitate || '',   // Z — Localitatea (aug 2026). NU apare în feedul public.
    lead.stocare || '',      // AA — Baterie de stocare (da/nu/nu-stiu)
    lead.wallbox || '',      // AB — Stație de încărcare auto (da/nu/nu-stiu)
    lead.termen || '',       // AC — Termen dorit de instalare
    '', // AD — Poze: completat manual (pozele vin pe email, după ref din
    //     subiect). Rândul trece prin ea doar ca să ajungă la coloanele de după.
    '', // AE — Prioritar până la: scris de fluxul de abonament, după salvare
    '', // AF — Alerte firme: scris după ce pleacă alertele pe județ
    lead.bransament || '',   // AG — Branșament electric la locul instalării
    // AH-AJ — atribuirea pe canal, first-touch (vezi lib/attribution.ts). Coloana
    // K răspunde la „ce pagină a produs cererea", astea la „de unde a venit omul
    // pe site". Sunt lucruri diferite: un ghid poate produce cererea, dar omul să
    // fi ajuns la el din bio de Instagram.
    lead.canal || '',          // AH — Canal de intrare (utm_source / referrer)
    lead.campanie || '',       // AI — utm_campaign, separă plătit de organic
    lead.paginaIntrare || '',  // AJ — Prima pagină din sesiune
    // AK — intervalul în care clientul vrea să fie sunat. Spre deosebire de
    // atribuire, ASTA merge în feedul public: e exact informația de care are
    // nevoie firma înainte să revendice, nu după.
    lead.intervalApel || '',   // AK — Interval preferat pentru apel
    // AL — ce lucrare vrea: sistem nou, doar baterie sau extindere (25 aug 2026).
    // Fără ea, un prosumator care voia doar o baterie n-avea unde să spună asta
    // și scria o cifră inventată în „Putere", iar feedul o arăta ca sistem nou.
    lead.tipLucrare || '',     // AL — Tip lucrare
    // AM — capacitatea de baterie cerută de client, în kWh. Separată de „Putere"
    // fiindcă la retrofit sunt două numere diferite: ce are montat și ce vrea.
    // Până acum încăpea unul singur, iar clientul scria bateria în câmpul de
    // putere ca să aibă unde („15" al prosumatorului din București).
    lead.capacitateBaterie || '', // AM — Capacitate baterie (kWh)
    // AN-AV — fluxul „mă informez" (14 sept 2026), toate scrise DUPĂ salvare:
    // AN blocaj (răspunsul de la pasul 5), AO detalii, AP emailul de întâmpinare
    // trimis, AQ reactivată la, AR/AS check-in-uri (contor, ultimul), AT răspunsul
    // clientului, AU alertele de reactivare trimise, AV anunțul de program. Vezi NewLead.
    // Rămân goale aici ca rândul să ajungă până la AW.
    '', '', '', '', '', '', '', '', '',
    // AW — bugetul orientativ ales de client (16 sept 2026), slug din
    // BUDGET_REZIDENTIAL / BUDGET_COMERCIAL. Grila trebuie să aibă 49 de
    // coloane (scripts/setup-buget.mjs), altfel append-ul pierde tot rândul.
    lead.buget || '',          // AW — Buget orientativ
    // AX-BC — scrise după salvare (scop la pasul 6, apoi emailurile de
    // verificare); goale aici ca rândul să ajungă la BD.
    '', '', '', '', '', '',
    // BD — „Cât depinde proiectul de finanțare?” (16 nov 2026): oricum /
    // doar-cu / nehotarat, doar la finanțarea prin program. Grila are 56 de
    // coloane (A:BD), deci încape fără lărgire.
    lead.dependentaFinantare || '', // BD — Dependență de finanțare
    // BE-BG — invertorul pe care îl are deja, doar la „doar baterie” și
    // extindere (19 nov 2026): tipul (hibrid / nu-hibrid / nu-stiu / fara), marca și
    // modelul, și sursa. Watt AI le poate completa după trimitere (setLeadInvertor).
    // Grila trebuie să aibă 59 de coloane (scripts/setup-invertor.mjs).
    lead.invertorTip || '',   // BE — Invertor (tip)
    lead.invertorModel || '', // BF — Invertor (marcă și model)
    lead.invertorTip || lead.invertorModel ? 'formular' : '', // BG — Invertor (sursa)
    // BH — luna montajului la „peste 3 luni” (16 dec 2026, lib/programare-shared).
    // BI (intrată în feed la) și BJ (ultimul „rămâne luna?”) se scriu după salvare.
    // Grila trebuie să aibă 62 de coloane (scripts/setup-programate.mjs).
    lead.lunaMontaj || '', // BH — Luna montaj
  ]);
  return timestamp;
}

// Detaliile pe care nu le mai cerem înainte de trimitere (vezi app/api/leads),
// completate ulterior de pe ecranul de confirmare. Cheia = numele câmpului din
// formular, valoarea = coloana din tabul Leads. Aceleași coloane pe care le-ar
// fi scris saveLeadToSheet, ca să nu existe două adevăruri.
const LEAD_ENRICH_COLUMNS = {
  suprafata: 'H',
  putere: 'I',
  // J — mesajul liber. Din 24 aug 2026 se scrie la pasul 5, după trimitere,
  // împreună cu consumul; în POST-ul inițial pleacă gol.
  mesaj: 'J',
  tipAcoperis: 'S',
  fazare: 'T',
  consumLunar: 'U',
  capacitateBaterie: 'AM',
  finantare: 'Y',
  localitate: 'Z',
  stocare: 'AA',
  wallbox: 'AB',
  termen: 'AC',
  // Pasul 5, doar la „mă informez": ce îl oprește (slug din BLOCAJ_OPTIONS) și,
  // opțional, în cuvintele lui.
  blocaj: 'AN',
  blocajDetalii: 'AO',
  // Pasul 5, obligatoriu pentru toți (17 sept 2026): ce vrea să rezolve, sluguri
  // din SCOP_OPTIONS separate cu „; ", plus textul de la „Altceva".
  scop: 'AX',
  scopDetalii: 'AY',
} as const;

export type LeadEnrichField = keyof typeof LEAD_ENRICH_COLUMNS;

export const LEAD_ENRICH_FIELDS = Object.keys(LEAD_ENRICH_COLUMNS) as LeadEnrichField[];

/**
 * Completează detaliile opționale pe o cerere deja salvată, identificată prin
 * timestamp. Scrie doar câmpurile primite cu valoare: nimic din ce trimite
 * clientul nu poate goli o celulă completată, ca un al doilea submit parțial
 * (revenire pe pagină, dublu click) să nu șteargă ce s-a strâns înainte.
 * Întoarce lista câmpurilor chiar scrise.
 */
export async function enrichLeadInSheet(
  timestamp: string,
  fields: Partial<Record<LeadEnrichField, string>>,
): Promise<LeadEnrichField[]> {
  const { sheetRow } = await findLeadRow(timestamp);

  const data: { range: string; values: string[][] }[] = [];
  const written: LeadEnrichField[] = [];

  for (const field of LEAD_ENRICH_FIELDS) {
    const value = (fields[field] || '').trim();
    if (!value) continue;
    data.push({ range: `Leads!${LEAD_ENRICH_COLUMNS[field]}${sheetRow}`, values: [[value]] });
    written.push(field);
  }

  if (!data.length) return [];

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data },
      }),
    'enrich lead',
  );

  return written;
}

/**
 * Invertorul confirmat de client în conversația cu Watt AI (19 nov 2026), scris
 * în BE-BG ca să apară pe card ca și cel din formular. Un „nu știe” din
 * conversație nu șterge un tip dat în formular; marca și modelul se scriu doar
 * când există. Întoarce true dacă s-a scris ceva.
 */
export async function setLeadInvertor(
  timestamp: string,
  inv: { tip?: string; model?: string },
  existent: { tip: string; model: string },
): Promise<boolean> {
  const cells: Record<string, string> = {};
  const tip = (inv.tip || '').trim();
  const model = (inv.model || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (tip && tip !== existent.tip && (tip !== 'nu-stiu' || !existent.tip)) cells.BE = tip;
  if (model && model !== existent.model) cells.BF = model;
  if (!Object.keys(cells).length) return false;
  cells.BG = 'watt';
  await setLeadCells(timestamp, cells);
  return true;
}

/** Coloanele scrise de fluxurile automate (alerte, „mă informez"), pe cerere deja salvată. */
async function setLeadCell(timestamp: string, column: string, value: string) {
  await setLeadCells(timestamp, { [column]: value });
}

/**
 * Paginile ISR care citesc din Sheets (/cereri, prima pagină,
 * /pentru-instalatori) prind eroarea ca să meargă și fără credențiale (build
 * local, preview). Cu credențiale însă, o eroare trecătoare (429 de la Google)
 * salva pagina goală pentru 5 minute: pe 12 oct 2026 /cereri a arătat „Nicio
 * cerere activă". Cu credențiale eroarea urcă, iar Next păstrează ultima
 * versiune bună a paginii.
 */
export function rethrowIfSheetsConfigured(err: unknown): void {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL) throw err;
}

/** Mai multe celule ale aceleiași cereri, într-un singur apel. */
async function setLeadCells(timestamp: string, cells: Record<string, string>) {
  const { sheetRow } = await findLeadRow(timestamp);
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  const data = Object.entries(cells).map(([column, value]) => ({
    range: `Leads!${column}${sheetRow}`,
    values: [[value]],
  }));
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data },
      }),
    `update lead ${Object.keys(cells).join(',')}`,
  );
}

// ── Fluxul „mă informez" (14 sept 2026) ────────────────────────────────────
// Clientul care bifează „deocamdată mă informez" nu primește trei telefoane,
// primește un email de la platformă cu ce a cerut de fapt (preț orientativ,
// ghidul programului), apoi un check-in la 30 și la 60 de zile. Când e gata,
// își actualizează cererea de pe pagina din email și cererea reintră în feed
// ca proaspătă. Firmele nu revendică între timp, „urmăresc" (tabul Urmăriri)
// și primesc primele vestea la reactivare.

/** AP — emailul de întâmpinare a plecat. Idempotență: cronul reia rândurile fără marcaj. */
export async function markInformezWelcomeSent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'AP', at);
}

/** AR + AS — al câtelea check-in a plecat și când. */
export async function markInformezCheckin(timestamp: string, count: number, at = new Date().toISOString()) {
  await setLeadCells(timestamp, { AR: String(count), AS: at });
}

/**
 * AT — ce a apăsat clientul în check-in. „astept" repornește ceasul (AR la 0,
 * AS acum), ca următorul check-in să vină peste 30 de zile, nu mâine.
 */
export async function recordClientResponse(
  timestamp: string,
  response: string,
  at = new Date().toISOString(),
) {
  const cells: Record<string, string> = { AT: `${response} ${at}` };
  if (response === 'astept') {
    cells.AR = '0';
    cells.AS = at;
  }
  await setLeadCells(timestamp, cells);
}

/**
 * Clientul și-a actualizat cererea și a spus că e gata: AQ ține data de la
 * care cererea e „proaspătă" în feed, AU se golește ca alertele de reactivare
 * să plece prin cron. Câmpurile goale nu se scriu, ca la enrich.
 */
export async function reactivateLeadFromClient(
  timestamp: string,
  fields: { termen: string; finantare?: string; putere?: string; mesaj?: string },
  at = new Date().toISOString(),
) {
  const cells: Record<string, string> = { AC: fields.termen, AQ: at, AU: '', AT: `gata ${at}` };
  if (fields.finantare) cells.Y = fields.finantare;
  if (fields.putere) cells.I = fields.putere;
  if (fields.mesaj) cells.J = fields.mesaj;
  await setLeadCells(timestamp, cells);
}

/** AC — termenul nou, dat de client când confirmă că încă vrea oferte (12 oct 2026). */
export async function updateLeadTermen(timestamp: string, termen: string) {
  await setLeadCells(timestamp, { AC: termen });
}

/** AU — alertele către firmele cu județul bifat au plecat pentru reactivarea asta. */
export async function markReactivationAlertsSent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'AU', at);
}

/** AZ — emailul „mai e activă cererea?" a plecat prima dată. */
export async function markActiveCheckSent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'AZ', at);
}

/** BC — același email, a doua și ultima oară, la cine n-a răspuns. */
export async function markActiveCheckResent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'BC', at);
}

/** BB — „Ați găsit o ofertă bună?" a plecat; nu se retrimite. */
export async function markStatusCheckSent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'BB', at);
}

/** BA + AT — clientul a confirmat că încă vrea oferte: cererea urcă în feed de la `at`. */
export async function markLeadConfirmedActive(timestamp: string, at = new Date().toISOString()) {
  await setLeadCells(timestamp, { BA: at, AT: `activa ${at}` });
}

// ── Cererile programate (16 dec 2026, lib/programare-shared) ──────────────

/** BH — clientul a mutat luna montajului; cererea rămâne (sau revine) în „Programate”. */
export async function setLeadLunaMontaj(timestamp: string, luna: string, at = new Date().toISOString()) {
  await setLeadCells(timestamp, { BH: luna, BI: '', AT: `luna:${luna} ${at}` });
}

/** BI — cererea programată a intrat în feed (cronul, la data intrării). */
export async function markProgramataInFeed(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'BI', at);
}

/** BJ — a plecat emailul „rămâne luna?”. */
export async function markProgramataCheckin(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'BJ', at);
}

/** AV — anunțul de deschidere a programului a plecat; nu se retrimite. */
export async function markProgramAnnounced(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'AV', at);
}

/** Rezervă cererea pentru abonatul pe județ, până la ISO-ul dat. */
export async function markLeadPriorityUntil(timestamp: string, until: string) {
  await setLeadCell(timestamp, 'AE', until);
}

/** Marchează că alertele către firmele cu județul bifat au plecat. */
export async function markLeadAlertsSent(timestamp: string, at = new Date().toISOString()) {
  await setLeadCell(timestamp, 'AF', at);
}

export async function saveListingToSheet(listing: {
  numeFirma: string;
  cui: string;
  numeContact: string;
  email: string;
  telefon: string;
  judet: string;
  functie?: string;
  website?: string;
  specializare?: string;
  segment?: string;
  descriere?: string;
  anreFirmName?: string;
  anreCerts?: string;
  anreStatus?: string;
  /** Canalul sesiunii (first-touch), vezi lib/attribution.ts. */
  attribution?: Attribution;
  /** Răspunsul firmei la „cum ați aflat de noi?", vezi FIRM_SOURCE_OPTIONS. */
  cumAflat?: string;
  /** V — a bifat „vreau și oferta Premium" în formularul de listare. */
  interesPremium?: boolean;
}) {
  await appendRow('Listări', [
    new Date().toISOString(),
    listing.numeFirma,
    listing.cui,
    listing.numeContact,
    listing.functie || '',
    listing.email,
    listing.telefon,
    listing.judet,
    listing.website || '',
    listing.specializare || '',
    listing.descriere || '',
    'Nou', // coloana Status
    listing.anreStatus || '',
    listing.anreFirmName || '',
    listing.anreCerts || '',
    listing.segment || 'comercial', // P — Segment
    '', // Q — marcaj „Email trimis", rezervat scripts/outreach.mjs; NU se scrie de aici
    // R-U (din 7 sept 2026): de unde a venit firma. Pe 7 sept, 8 din 19 firme
    // listate ajunseseră să revendice cereri, cel mai bun canal de firme pe
    // care îl avem, și nu știam de unde vin. Vezi project_funnel_diagnosis_2026_09_07.
    listing.attribution?.canal || '', // R — Canal (first-touch)
    listing.attribution?.campanie || '', // S — Campanie (utm_campaign)
    listing.attribution?.paginaIntrare || '', // T — Pagină intrare
    listing.cumAflat || '', // U — Cum a aflat (răspunsul firmei)
    listing.interesPremium ? 'da' : '', // V — Interes Premium (bifa din formular)
  ]);
}

export interface NewLead {
  timestamp: string;
  numeCompanie: string;
  numeContact: string;
  email: string;
  telefon: string;
  tipProiect: string;
  judet: string;
  suprafata: string;
  putere: string;
  mesaj: string;
  sourcePage: string;
  // L — firmele cerute explicit de client, „; " între ele; citește cu
  // parseRequestedFirms. O singură firmă pe cererile de dinainte de 21 aug 2026.
  preselectedCompany: string;
  status: string;
  segment: string;
  // Coloana P din sheet: orice valoare non-goală scoate mesajul din feedul
  // public /cereri (fără să ascundă cererea) — override manual pentru mesaje
  // cu date personale pe care redactarea automată nu le prinde.
  mesajAscuns: string;
  // Coloana Q: timestamp-ul cererii canonice când rândul ăsta e o retrimitere
  // comasată (scripts/merge-leads.mjs). Non-gol = rândul iese din toate listele,
  // firmele lui cerute s-au mutat pe cererea canonică. Gol pe cererile normale.
  duplicatAl: string;
  // S/T/U — detalii de ofertare cerute de instalatori (iulie 2026). Goale pe
  // toate cererile de dinainte de adăugarea câmpurilor în formular.
  tipAcoperis: string;
  fazare: string;
  consumLunar: string;
  // V/W/X — pipeline-ul de CRM, scrise doar din /admin/crm. Vezi updateLeadCrm.
  crmStatus: LeadStatus;
  notes: LeadNote[];
  contactedByFirm: ContactState;
  // Y — ruta de finanțare, adăugată în formular pe 29 iulie 2026. Goală pe
  // cererile anterioare. Vezi FINANCING_* din lib/utils-shared.
  finantare: string;
  // Z–AC — câmpurile de ofertare din aug 2026 (localitate, baterie, wallbox,
  // termen). Goale pe cererile anterioare. Localitatea NU se publică pe /cereri.
  localitate: string;
  stocare: string;
  wallbox: string;
  termen: string;
  // AD — pozele trimise de client pe email (legate după ref din subiect). Se
  // completează manual: ideal linkul Drive, dar orice marcaj („da") aprinde
  // semnalul de pe /cereri până apuci să le urci. Vezi `isPozeLink`: doar un URL
  // ajunge link în portal, restul rămâne doar semnal. Gol = fără poze.
  poze: string;
  // AE — ISO până când cererea e rezervată abonatului pe județ: nu apare pe
  // /cereri și nu poate fi revendicată de altcineva. Gol = fără rezervare.
  // Golirea celulei eliberează cererea imediat, e pârghia manuală.
  prioritarPanaLa: string;
  // AF — ISO când au plecat alertele către firmele cu județul bifat. Marcajul
  // ține alertele idempotente: cererile rezervate îl primesc abia după ce
  // expiră fereastra, prin cronul zilnic.
  alerteTrimise: string;
  // AG — branșament electric la locul instalării (da/nu/nu-stiu), obligatoriu
  // din 18 aug 2026. Fără branșament nu se racordează nimic, deci firma vrea
  // să știe înainte de primul telefon, nu după deplasare.
  bransament: string;
  // AH-AJ — atribuirea pe canal, first-touch (lib/attribution.ts). NU se pun în
  // PublicLead: firma care revendică n-are ce face cu ele, iar feedul public e
  // singurul loc unde o scăpare de date chiar se vede.
  canal: string;
  campanie: string;
  paginaIntrare: string;
  // AK — intervalul preferat pentru apel (aug 2026).
  intervalApel: string;
  // AL — sistem nou / doar baterie / extindere (25 aug 2026).
  tipLucrare: string;
  // AM — capacitatea de baterie cerută, în kWh. Cifra clientului, nu una calculată.
  capacitateBaterie: string;
  // AW — bugetul orientativ, slug din BUDGET_* (16 sept 2026). Gol înainte.
  buget: string;
  /** BD — cât depinde proiectul de finanțarea prin program (16 nov 2026): oricum / doar-cu / nehotarat. */
  dependentaFinantare: string;
  /** BE — invertorul existent, la retrofit (19 nov 2026): hibrid / nu-hibrid / nu-stiu / fara. */
  invertorTip: string;
  /** BF — marca și modelul invertorului, cum le-a scris clientul. */
  invertorModel: string;
  /** BG — de unde vine invertorul: „formular” sau „watt” (confirmat în conversația cu Watt AI). */
  invertorSursa: string;
  /**
   * BH — luna montajului, „AAAA-LL”, la termenul „peste 3 luni” (16 dec 2026).
   * Cererile vechi au primit luna cererii + 3 (scripts/programate-migrare.mjs).
   */
  lunaMontaj: string;
  /** BI — ISO: cererea programată a intrat în feed și la alerte. Gol = încă în „Programate”. */
  programataInFeedLa: string;
  /** BJ — ISO: ultimul email „rămâne luna?” către client. */
  programataCheckinLa: string;
  /** AX — ce vrea să rezolve, sluguri din SCOP_OPTIONS cu „; " (17 sept 2026). */
  scop: string;
  /** AY — textul de la „Altceva". Privat: nu intră în PublicLead. */
  scopDetalii: string;
  // AN-AU — fluxul „mă informez" (14 sept 2026). Goale pe orice cerere care
  // n-a bifat termenul ăsta. Vezi markInformez* / reactivateLeadFromClient.
  /** AN — ce îl oprește (slug din BLOCAJ_OPTIONS), răspuns la pasul 5. */
  blocaj: string;
  /** AO — același lucru, în cuvintele lui (opțional). */
  blocajDetalii: string;
  /** AP — ISO când a plecat emailul de întâmpinare al platformei. */
  emailClientLa: string;
  /** AQ — ISO când clientul a spus „sunt gata" și și-a actualizat cererea. Data „proaspătă" din feed. */
  reactivataLa: string;
  /** AR — câte check-in-uri au plecat (0, 1, 2). */
  checkinTrimise: number;
  /** AS — ISO al ultimului check-in (sau al ultimului „încă aștept"). */
  checkinLa: string;
  /**
   * AT — ultimul răspuns al clientului: „gata|astept|renunt|activa|aleasa <ISO>",
   * iar din 6 oct și „semnat|decid|altafirma|necontactat <ISO>"; la „semnat"
   * urmează și numele firmei, după ISO.
   */
  raspunsClient: string;
  /** AU — ISO când au plecat alertele de reactivare către firmele cu județul bifat. */
  alerteReactivareLa: string;
  /** AV — ISO când i-a plecat anunțul de deschidere a programului (din /admin/informez). */
  anuntProgramLa: string;
  // AZ-BA — verificarea „mai e activă cererea?" (21 sept 2026), pe cererile
  // care NU se informează. Vezi lib/confirmare-activa.
  /** AZ — ISO când a plecat emailul de verificare prima dată. */
  verificareTrimisaLa: string;
  /** BA — ISO când clientul a confirmat că încă vrea oferte. Data „proaspătă" din feed. */
  confirmataLa: string;
  /**
   * BB — ISO când a plecat „Ați găsit o ofertă bună?" (6 oct 2026), pe cererile
   * cu firme declarate în discuții/ofertă. Nu se retrimite. Vezi lib/verificare-status.
   */
  verificareStatusLa: string;
  /**
   * BC — ISO când „mai căutați oferte?" a plecat a doua oară (7 oct 2026), la
   * cine n-a răspuns primului. Ultima dată: a treia nu există.
   */
  verificareRetrimisaLa: string;
}

export interface NewListing {
  timestamp: string;
  numeFirma: string;
  cui: string;
  numeContact: string;
  functie: string;
  email: string;
  telefon: string;
  judet: string;
  website: string;
  specializare: string;
  descriere: string;
  status: string;
  anreStatus: string;
  anreFirmName: string;
  anreCerts: string;
  segment: string;
  /** R-U, din 7 sept 2026. Goale pe rândurile mai vechi. */
  canal: string;
  campanie: string;
  paginaIntrare: string;
  cumAflat: string;
  /** V, din 9 sept 2026. Gol pe rândurile mai vechi. */
  interesPremium: string;
}

// A row's first cell holds an ISO timestamp. Header rows / blanks won't parse —
// that doubles as the "skip the header" filter.
function isAfter(row: string[], cutoff: Date): boolean {
  const t = Date.parse(row[0] || '');
  return Number.isFinite(t) && t >= cutoff.getTime();
}

export async function getLeadsSince(cutoff: Date): Promise<NewLead[]> {
  const rows = await readRows('Leads');
  return rows.filter((r) => isAfter(r, cutoff)).map((r) => ({
    timestamp: r[0] || '',
    numeCompanie: r[1] || '',
    numeContact: r[2] || '',
    email: r[3] || '',
    telefon: r[4] || '',
    tipProiect: r[5] || '',
    judet: r[6] || '',
    suprafata: r[7] || '',
    putere: r[8] || '',
    mesaj: r[9] || '',
    sourcePage: r[10] || '',
    preselectedCompany: r[11] || '',
    status: r[12] || '',
    segment: r[13] || 'comercial',
    // r[14] = marcaj „Email trimis" (scripts/outreach.mjs), r[17] = consimțământ GDPR
    mesajAscuns: r[15] || '',
    duplicatAl: r[16] || '',
    tipAcoperis: r[18] || '',
    fazare: r[19] || '',
    consumLunar: r[20] || '',
    finantare: r[24] || '',
    localitate: r[25] || '',
    stocare: r[26] || '',
    wallbox: r[27] || '',
    termen: r[28] || '',
    poze: r[29] || '',
    prioritarPanaLa: r[30] || '',
    alerteTrimise: r[31] || '',
    bransament: r[32] || '',
    canal: r[33] || '',
    campanie: r[34] || '',
    paginaIntrare: r[35] || '',
    intervalApel: r[36] || '',
    tipLucrare: r[37] || '',
    capacitateBaterie: r[38] || '',
    blocaj: r[39] || '',
    blocajDetalii: r[40] || '',
    emailClientLa: r[41] || '',
    reactivataLa: r[42] || '',
    checkinTrimise: Number(r[43]) || 0,
    checkinLa: r[44] || '',
    raspunsClient: r[45] || '',
    alerteReactivareLa: r[46] || '',
    buget: r[48] || '',
    scop: r[49] || '',
    scopDetalii: r[50] || '',
    anuntProgramLa: r[47] || '',
    verificareTrimisaLa: r[51] || '',
    confirmataLa: r[52] || '',
    verificareStatusLa: r[53] || '',
    verificareRetrimisaLa: r[54] || '',
    dependentaFinantare: r[55] || '',
    invertorTip: r[56] || '',
    invertorModel: r[57] || '',
    invertorSursa: r[58] || '',
    lunaMontaj: r[59] || '',
    programataInFeedLa: r[60] || '',
    programataCheckinLa: r[61] || '',
    ...readCrmFields(r),
  }));
}

/**
 * Cererea e în modul „se informează": clientul a bifat termenul ăsta și încă
 * nu a apăsat „sunt gata". Firmele o urmăresc în loc s-o revendice, alertele
 * pe județ pleacă cu prefix, iar cronul îi trimite clientului check-in-uri.
 */
export function isLeadInformez(l: Pick<NewLead, 'termen' | 'reactivataLa'>): boolean {
  return l.termen === 'ma-informez' && !l.reactivataLa;
}

/**
 * Data de la care cererea e „proaspătă" în feed: cea mai recentă dintre
 * trimitere, reactivare („sunt gata") și confirmarea „încă vreau oferte".
 */
export function leadFreshSince(
  l: Pick<NewLead, 'timestamp' | 'reactivataLa' | 'confirmataLa'> & { programataInFeedLa?: string },
): string {
  // Și intrarea în feed a cererii programate (16 dec 2026): pentru firmă e o cerere de azi.
  return [l.timestamp, l.reactivataLa, l.confirmataLa, l.programataInFeedLa].filter(Boolean).sort().at(-1) || l.timestamp;
}

export async function getListingsSince(cutoff: Date): Promise<NewListing[]> {
  const rows = await readRows('Listări');
  return rows.filter((r) => isAfter(r, cutoff)).map((r) => ({
    timestamp: r[0] || '',
    numeFirma: r[1] || '',
    cui: r[2] || '',
    numeContact: r[3] || '',
    functie: r[4] || '',
    email: r[5] || '',
    telefon: r[6] || '',
    judet: r[7] || '',
    website: r[8] || '',
    specializare: r[9] || '',
    descriere: r[10] || '',
    status: r[11] || '',
    anreStatus: r[12] || '',
    anreFirmName: r[13] || '',
    anreCerts: r[14] || '',
    segment: r[15] || 'comercial',
    // r[16] = marcaj outreach (Q)
    canal: r[17] || '',
    campanie: r[18] || '',
    paginaIntrare: r[19] || '',
    cumAflat: r[20] || '',
    interesPremium: r[21] || '',
  }));
}

// --- Cereri publice (/cereri) + revendicări ---

// Anonimizat prin construcție: tipul nu conține nume, email, telefon sau
// companie. Mesajul apare DOAR trecut prin sanitizeMesajPublic (redactare +
// trunchiere) și poate fi retras per lead prin coloana MesajAscuns.
export interface PublicLead {
  id: string; // ISO timestamp al rândului — unic, folosit ca referință la revendicare
  tipProiect: string;
  judet: string;
  suprafata: string;
  putere: string;
  segment: string;
  mesaj: string;
  /**
   * Mesajul întreg, curățat la fel, doar când `mesaj` e trunchiat; altfel gol.
   * Firma îl deschide din card (hover sau tap).
   */
  mesajComplet: string;
  // Detalii de ofertare. Publice intenționat: nu identifică persoana, dar sunt
  // exact ce decide o firmă dacă merită să revendice. Contactul rămâne privat.
  tipAcoperis: string;
  fazare: string;
  consumLunar: string;
  // Public intenționat: e câmpul care decide dacă o firmă sună azi sau nu.
  finantare: string;
  // Aug 2026, tot detalii de ofertare. Localitatea lipsește INTENȚIONAT:
  // localitate mică + detalii de proiect pot identifica persoana; județul e
  // destul pentru decizia de revendicare, localitatea vine cu contactul.
  stocare: string;
  wallbox: string;
  termen: string;
  // Public intenționat, ca fazarea: nu identifică pe nimeni, dar decide dacă
  // proiectul e de azi sau de peste șase luni.
  bransament: string;
  /**
   * Sistem nou, doar baterie sau extindere. Public: schimbă complet ce ofertează
   * firma, iar fără el o cerere de retrofit arăta identic cu una de sistem nou.
   */
  tipLucrare: string;
  /** kWh ceruți de client. Bate orice estimare: e singurul lucru pe care l-a spus el. */
  capacitateBaterie: string;
  // Doar semnal (există/nu există) — pozele în sine se trimit firmei, nu public.
  arePoze: boolean;
  /**
   * Câte poze a urcat clientul, din rezumatul coloanei AD („3 poze"). 0 când AD
   * zice doar „da" (a promis poze, nu le-a urcat): atunci nu există nici
   * miniatura estompată de pe card.
   */
  nrPoze: number;
  /**
   * Am vorbit noi cu clientul la telefon și cererea stă în picioare. E singurul
   * lucru pe care o firmă nu poate să-l afle uitându-se la card, și exact ce
   * lipsea din propunerea de valoare: până acum feedul arăta la fel o cerere
   * verificată și una intrată acum zece minute. Vine din coloana V.
   */
  verificata: boolean;
  // Public intenționat: firma decide dacă revendică și în funcție de faptul că
  // omul poate vorbi abia seara. Nu identifică pe nimeni.
  intervalApel: string;
  // Public intenționat: banda de buget nu identifică pe nimeni, dar e primul
  // lucru pe care îl întreabă firma. Vezi BUDGET_* în lib/utils-shared.
  buget: string;
  /** Public: „face și fără finanțare” e exact ce caută firma (16 nov 2026). */
  dependentaFinantare: string;
  /** Public (19 nov 2026): invertorul existent schimbă prețul ofertei, nu identifică pe nimeni. */
  invertorTip: string;
  invertorModel: string;
  invertorSursa: string;
  /** Ce vrea să rezolve (sluguri). Public: fără textul liber de la „Altceva". */
  scop: string;
  /**
   * Clientul a bifat „Deocamdată mă informez" la termen. Cardul arată „Urmărește"
   * în loc de „Revendică", iar `blocaj` spune de ce (vezi BLOCAJ_OPTIONS).
   */
  seInformeaza: boolean;
  blocaj: string;
  /** ISO — clientul a revenit cu „sunt gata"; cardul se datează de aici și poartă badge. */
  reactivataLa: string;
  /** ISO — clientul a confirmat pe email că încă vrea oferte; cardul urcă și poartă badge. */
  confirmataLa: string;
  /** „AAAA-LL” la „peste 3 luni” (16 dec 2026). Public: luna nu identifică pe nimeni. */
  lunaMontaj: string;
  /** Stă în lista „Programate”, nu în feed (lib/programare-shared). */
  programata: boolean;
  /** ISO — cererea programată a intrat în feed; cardul se datează de aici. */
  programataInFeedLa: string;
}

// Redactare pentru afișarea publică a mesajului: emailuri, URL-uri, șiruri de
// 8+ cifre (telefoane, CNP), coordonate geografice și numele clientului.
// Trunchierea la 200 de caractere rămâne, dar NU e o măsură de confidențialitate:
// ce nu vrem public trebuie scos, nu împins după puncte-puncte — cererea din
// 25 aug 2026 avea numele firmei în primele 200 de caractere.
const MESAJ_PUBLIC_MAX = 200;

const REDACT_PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  /(?:https?:\/\/|www\.)\S+/gi,
  // Coordonatele intră ÎNAINTEA tiparului de telefon: „45.7912 N / 22.9180 E"
  // n-are 8 cifre legate, deci tiparul de telefon îl rata, iar un punct pe
  // hartă identifică hala la fel de exact ca numele scris pe ea.
  /\d{1,3}\s*°\s*\d{1,2}\s*['′][^,;/]{0,12}?[NSEWVnsewv]/g,
  /\d{1,3}[.,]\d{3,}\s*°?\s*[NSns]?\s*[,;/]\s*\d{1,3}[.,]\d{3,}\s*°?\s*[EWVewv]?/g,
  /\+?\d(?:[\s.\-()]*\d){7,}/g,
];

/**
 * Cuvintele care apar în sute de denumiri de firme românești. Fără lista asta,
 * o cerere de la „Solar Energy SRL" ar rămâne fără cuvântul „solar" în tot
 * mesajul. Redactăm doar ce e distinctiv, adică marca.
 */
const GENERIC_NAME_WORDS = new Set([
  'srl', 'srls', 'sa', 'pfa', 'ii', 'if', 'snc', 'scs', 'societatea', 'company',
  'solar', 'solaris', 'energy', 'energie', 'energia', 'energo', 'power', 'electric',
  'electro', 'electrica', 'instal', 'instalatii', 'construct', 'constructii',
  'proiect', 'proiectare', 'montaj', 'montage', 'service', 'servicii', 'tehnic',
  'tehnica', 'technic', 'sistem', 'sisteme', 'system', 'systems', 'grup', 'group',
  'invest', 'investment', 'prod', 'product', 'com', 'comert', 'trans', 'impex',
  'panouri', 'fotovoltaice', 'romania', 'roman', 'romana', 'international',
  'industrial', 'industriale', 'green', 'eco', 'total', 'general', 'expert',
]);

export interface MesajIdentity {
  numeCompanie: string;
  numeContact: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Numele pe care clientul le-a scris singur în mesaj. Tiparele de mai sus nu
 * au cum să le prindă (nu au formă), dar le știm din coloanele B și C ale
 * ACELEIAȘI cereri, deci le scoatem după valoare. Cererea din 25 aug 2026 a
 * arătat de ce: omul a semnat „(Vibroblast Hunedoara)" în mesaj, iar feedul
 * public spunea oricui pe cine să sune direct.
 *
 * Rămâne descoperit cazul în care clientul scrie un nume pe care nu-l avem în
 * rând (o firmă-soră, un vecin). Pentru el există în continuare coloana P.
 */
function identityTokens(identity: MesajIdentity): string[] {
  const raw = `${identity.numeCompanie} ${identity.numeContact}`;
  return [
    ...new Set(
      raw
        .split(/[^\p{L}\p{N}]+/u)
        .map((w) => w.trim())
        .filter((w) => w.length >= 4)
        .filter((w) => !GENERIC_NAME_WORDS.has(w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))),
    ),
  ];
}

/**
 * `complet` (23 nov 2026): același text curățat, fără trunchiere și cu
 * rândurile păstrate, pentru mesajul întreg pe care firma îl deschide din card.
 * Redactarea e aceeași, deci nu iese public nimic în plus față de primele 200
 * de caractere decât restul cererii.
 */
export function sanitizeMesajPublic(
  mesaj: string,
  identity?: MesajIdentity,
  { complet = false }: { complet?: boolean } = {},
): string {
  let out = mesaj;
  for (const p of REDACT_PATTERNS) out = out.replace(p, '[eliminat]');
  if (identity) {
    for (const token of identityTokens(identity)) {
      out = out.replace(new RegExp(escapeRegExp(token), 'gi'), '[eliminat]');
    }
  }
  if (complet) {
    return out
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  out = out.replace(/\s+/g, ' ').trim();
  if (out.length > MESAJ_PUBLIC_MAX) {
    out = `${out.slice(0, MESAJ_PUBLIC_MAX).replace(/\s+\S*$/, '')}…`;
  }
  return out;
}

/**
 * Rândul nu mai reprezintă o cerere de dat: status „Ascuns" în coloana M (scos
 * manual: vândut exclusiv, spam, test) sau retrimitere comasată în alta
 * (coloana Q). Un singur loc pentru regulă, ca feedul public, portalul, adminul
 * și cronurile să ascundă aceleași rânduri.
 */
export function isLeadHidden(l: Pick<NewLead, 'status' | 'duplicatAl'>): boolean {
  return l.status === 'Ascuns' || l.duplicatAl.trim() !== '';
}

function isPubliclyVisible(l: NewLead): boolean {
  return !isLeadHidden(l);
}

// Vizibil ȘI încă de dat: statusul de CRM (coloana V) scoate din feed cererile
// pe care clientul nu le mai are — vezi LEAD_CLOSED_STATUSES.
function isOpenForClaims(l: NewLead): boolean {
  return isPubliclyVisible(l) && !isLeadClosed(l.crmStatus);
}

/**
 * Ce vede feedul public: cererile deschise, MINUS cele aflate în fereastra de
 * prioritate a unui abonat. Obligație contractuală, nu preferință de produs —
 * în fereastra aia cererea nu se publică și nu se dă nimănui altcuiva.
 */
export function isPubliclyClaimable(l: NewLead): boolean {
  return isOpenForClaims(l) && !isPriorityHeld(l) && !isTestLead(l);
}

/**
 * Cererile de test (testele E2E, contul de client de probă) au emailul cu
 * „routine-test-”. Nu primesc alerte, iar din 23 oct 2026 nici nu apar pe
 * /cereri: o firmă reală putea apăsa „Vreau această cerere” pe una falsă în
 * minutele dintre trimitere și ștergere.
 */
export function isTestLead(l: Pick<NewLead, 'email'>): boolean {
  return (l.email || '').trim().toLowerCase().startsWith('routine-test-');
}

function mesajePublice(l: NewLead): { mesaj: string; mesajComplet: string } {
  if (l.mesajAscuns) return { mesaj: '', mesajComplet: '' };
  const mesaj = sanitizeMesajPublic(l.mesaj, l);
  const complet = sanitizeMesajPublic(l.mesaj, l, { complet: true });
  return { mesaj, mesajComplet: mesaj.endsWith('…') ? complet : '' };
}

// Toate cererile, indiferent de vechime — la volumul actual feedul afișează
// istoricul complet, cu filtru de vechime în UI. De restrâns când crește volumul.
export async function getPublicLeads(): Promise<PublicLead[]> {
  const leads = await getLeadsSince(new Date(0));
  return leads
    .filter(isPubliclyClaimable)
    .map((l) => ({
      id: l.timestamp,
      tipProiect: l.tipProiect,
      judet: l.judet,
      suprafata: l.suprafata,
      putere: l.putere,
      segment: l.segment,
      ...mesajePublice(l),
      tipAcoperis: l.tipAcoperis,
      fazare: l.fazare,
      consumLunar: l.consumLunar,
      finantare: l.finantare,
      stocare: l.stocare,
      wallbox: l.wallbox,
      termen: l.termen,
      bransament: l.bransament,
      tipLucrare: l.tipLucrare,
      capacitateBaterie: l.capacitateBaterie,
      arePoze: Boolean(l.poze.trim()),
      nrPoze: Number(l.poze.match(/\d+/)?.[0]) || 0,
      // „ofertare" înseamnă tot că am vorbit cu el; stările închise nu ajung
      // până aici, sunt filtrate de `isOpenForClaims`.
      verificata: l.crmStatus === 'valida' || l.crmStatus === 'ofertare',
      intervalApel: l.intervalApel,
      buget: l.buget,
      dependentaFinantare: l.dependentaFinantare,
      invertorTip: l.invertorTip,
      invertorModel: l.invertorModel,
      invertorSursa: l.invertorSursa,
      scop: l.scop,
      seInformeaza: isLeadInformez(l),
      blocaj: l.blocaj,
      reactivataLa: l.reactivataLa,
      confirmataLa: l.confirmataLa,
      lunaMontaj: l.lunaMontaj,
      programata: isProgramata(l),
      programataInFeedLa: l.programataInFeedLa,
    }))
    .reverse(); // cele mai noi primele
}

// Lead-ul complet (cu date de contact) pentru un id din feedul public — folosit
// DOAR server-side, pentru notificarea de revendicare. Nu ajunge în client.
export async function getFullLeadById(id: string): Promise<NewLead | undefined> {
  const leads = await getLeadsSince(new Date(0));
  return leads.find((l) => l.timestamp === id && isPubliclyVisible(l));
}

const CLAIMS_SHEET = 'Revendicări';
/**
 * Revendicările contului de probă (`isProbaAccount`), cu aceleași coloane. Tab
 * separat, nu un marcaj în „Revendicări”: `getClaims` și scripturile citesc tot
 * tabul, iar un rând de probă de acolo ar ocupa locuri și ar ajunge la client.
 */
const PROBA_CLAIMS_SHEET = 'Revendicări Probă';

export interface LeadClaim {
  /** Rând din „Revendicări Probă”. Îl pun doar `getProbaClaims`. */
  proba?: boolean;
  timestamp: string;
  leadId: string;
  numeFirma: string;
  numeContact: string;
  telefon: string;
  /** Coloana G: data la care s-a confirmat că firma a sunat clientul. Gol = slot ocupat. */
  contactedAt: string;
  /**
   * Coloana H (adăugată 30 iul 2026): cum a intrat revendicarea.
   * `self` = firma a apăsat pe /cereri, `manual` = am marcat noi în /admin/crm
   * după apel telefonic. Rândurile vechi (fără valoare) sunt tratate ca `self`.
   */
  source: ClaimSource;
  /**
   * Coloana I (portal, aug 2026): emailul firmei = identitatea ei în /portal.
   * Rândurile de dinainte n-au email — apar în portal abia după ce completăm
   * manual celula cu emailul firmei.
   */
  email: string;
  /** Coloana J: ISO — firma a renunțat din portal. Eliberează și slotul firmei, și locul cererii. */
  releasedAt: string;
  /** Coloana K: motivul renunțării, obligatoriu la renunț — ne spune de ce mor lead-urile. */
  releaseReason: string;
  /** Coloana L: jurnalul firmei din portal (format parseNotes), vizibil și în /admin/crm. */
  firmNotes: LeadNote[];
  /**
   * Coloana M: ISO — revendicarea a fost aprobată (după apelul nostru de
   * confirmare) și datele clientului sunt vizibile firmei în portal. Gate-ul
   * telefonic rămâne: fără aprobarea din /admin/crm, portalul arată doar
   * detaliile de proiect, nu contactul clientului.
   */
  approvedAt: string;
  /** Coloana N: ISO — firma a marcat din /portal că a trimis oferta clientului. */
  offeredAt: string;
  /**
   * Coloana O: ISO — când i-a plecat firmei ultimul email „mai ești interesat?"
   * pentru cererea asta. Cronul rulează zilnic, iar o cerere neatinsă rămâne
   * neatinsă, deci fără marcaj ar pleca același email în fiecare dimineață.
   * Împreună cu `reminderCount` dă cadența din `claimReminderDue`.
   */
  remindedAt: string;
  /** Coloana P: câte remindere au plecat. Plafonat la CLAIM_REMINDER_MAX. */
  reminderCount: number;
  /**
   * Coloanele Q-S (din 7 sept 2026): canalul sesiunii în care s-a făcut
   * revendicarea, first-touch, ca la cereri (AH-AJ din Leads). Goale pe
   * rândurile vechi și pe cele `manual`. Motivul: pe 7 sept Umami arăta că
   * sesiunile din Google nu fac nicio revendicare iar cele din Facebook fac,
   * dar la nivel de firmă nu se putea spune nimic.
   */
  canal: string;
  campanie: string;
  paginaIntrare: string;
  /** Coloana T: răspunsul firmei la „cum ai aflat de noi?" (FIRM_SOURCE_OPTIONS), opțional. */
  cumAflat: string;
  /**
   * Coloana F: unde e FIRMA cu cererea asta, după propria ei declarație din
   * /portal. Coloana exista de la început cu 'Nou' scris la creare, dar nimeni
   * nu o citea; din aug 2026 ține statusul real. Rândurile vechi îl primesc
   * dedus (vezi deriveClaimStatus) — auto-raportat, deci semnal, nu adevăr:
   * apelul nostru de verificare rămâne sursa.
   */
  firmStatus: ClaimStatus;
}

function readClaimRow(r: string[]): LeadClaim {
  const raw = (r[7] || '').trim().toLowerCase();
  // Rândurile de dinainte de coloana H sunt goale — le tratăm ca `self`,
  // singurul flux existent atunci.
  const source: ClaimSource = (CLAIM_SOURCES as readonly string[]).includes(raw)
    ? (raw as ClaimSource)
    : 'self';
  const releasedAt = r[9] || '';
  const offeredAt = r[13] || '';
  return {
    timestamp: r[0] || '',
    leadId: r[1] || '',
    numeFirma: r[2] || '',
    numeContact: r[3] || '',
    telefon: r[4] || '',
    contactedAt: r[6] || '',
    source,
    email: (r[8] || '').trim().toLowerCase(),
    releasedAt,
    releaseReason: r[10] || '',
    firmNotes: parseNotes(r[11] || ''),
    approvedAt: r[12] || '',
    offeredAt,
    remindedAt: r[14] || '',
    // Rândurile de dinainte de coloana P au marcajul din O dar nu și contorul —
    // un reminder plecat înseamnă cel puțin unul trimis, altfel cadența ar
    // reporni de la zero pentru ele.
    reminderCount: Number(r[15]) || (r[14] ? 1 : 0),
    firmStatus: deriveClaimStatus(r[5] || '', { offeredAt, releasedAt }),
    canal: r[16] || '',
    campanie: r[17] || '',
    paginaIntrare: r[18] || '',
    cumAflat: r[19] || '',
  };
}

export async function getClaims(): Promise<LeadClaim[]> {
  let rows: string[][];
  try {
    rows = await readRows(CLAIMS_SHEET);
  } catch {
    // Tabul nu există încă (prima revendicare îl creează) — nicio revendicare.
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map(readClaimRow);
}

export async function getProbaClaims(): Promise<LeadClaim[]> {
  let rows: string[][];
  try {
    rows = await readRows(PROBA_CLAIMS_SHEET);
  } catch {
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map((r) => ({ ...readClaimRow(r), proba: true }));
}

/**
 * Revendicările așa cum le vede contul logat: pentru contul de probă se adaugă
 * rândurile lui. Doar pentru ce vede și face firma în propriul cont; restul
 * aplicației rămâne pe `getClaims`, ca să nu afle de ele.
 */
export async function getClaimsForAccount(email: string): Promise<LeadClaim[]> {
  if (!isProbaAccount(email)) return getClaims();
  const [claims, proba] = await Promise.all([getClaims(), getProbaClaims()]);
  return [...claims, ...proba];
}

/**
 * Revendicările pe care le vede clientul unei cereri. Rândurile de probă apar doar
 * la cererile de test (`isTestLead`): un client real nu le vede niciodată.
 */
export async function getClaimsForLeadView(lead: Pick<NewLead, 'email'>): Promise<LeadClaim[]> {
  if (!isTestLead(lead)) return getClaims();
  const [claims, proba] = await Promise.all([getClaims(), getProbaClaims()]);
  return [...claims, ...proba];
}

async function createSheetTab(title: string) {
  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title } } }] },
  });
}

/** Întoarce timestampul rândului scris — cheia lui, alături de leadId. */
/**
 * Datele firmei așa cum le-a declarat ultima dată la revendicare: nume,
 * persoană de contact, telefon. Pe /cereri, firma cu cont nu le mai tastează —
 * le luăm de aici, iar `email` rămâne adresa din sesiune. Cea mai recentă
 * revendicare cu nume și telefon, pe oricare din adresele legate ale firmei.
 * Null dacă firma n-a revendicat niciodată (a intrat doar pentru alerte).
 */
export function latestClaimIdentity(
  claims: LeadClaim[],
  emails: string[],
): { numeFirma: string; numeContact: string; telefon: string } | null {
  const mine = new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const latest = claims
    .filter((c) => mine.has(c.email) && c.numeFirma.trim() && c.telefon.trim())
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
  if (!latest) return null;
  return {
    numeFirma: latest.numeFirma.trim(),
    numeContact: latest.numeContact.trim(),
    telefon: latest.telefon.trim(),
  };
}

export async function saveClaimToSheet(claim: {
  leadId: string;
  numeFirma: string;
  numeContact: string;
  telefon: string;
  source: ClaimSource;
  email?: string;
  /** Doar la `self`: canalul sesiunii, first-touch. Vezi lib/attribution.ts. */
  attribution?: Attribution;
  /** Doar la `self`: răspunsul firmei la „cum ai aflat de noi?". */
  cumAflat?: string;
  /**
   * ISO, scris direct în coloana M: firma a mai trecut o dată prin apelul de
   * confirmare, deci datele clientului i se deblochează în aceeași secundă în
   * care revendică. Vezi `firmIsConfirmed`. Gol la prima revendicare a unei
   * firme noi, care așteaptă apelul.
   */
  approvedAt?: string;
  /** Contul de probă: rândul merge în „Revendicări Probă”. */
  proba?: boolean;
}): Promise<string> {
  const sheet = claim.proba ? PROBA_CLAIMS_SHEET : CLAIMS_SHEET;
  const timestamp = new Date().toISOString();
  const values = [
    timestamp,
    claim.leadId,
    claim.numeFirma,
    claim.numeContact,
    claim.telefon,
    'de_sunat', // F — Statusul firmei pe cerere, scris apoi din /portal
    '',    // G — Contactat la: se completează din /admin/crm, eliberează slotul firmei
    claim.source, // H — Sursă: `self` (public /cereri) sau `manual` (marcat din CRM)
    (claim.email || '').trim().toLowerCase(), // I — Email: identitatea firmei în /portal
    '', // J — Renunțat la: ISO, scris din /portal la renunț
    '', // K — Motiv renunțare: obligatoriu la renunț, scris din /portal
    '', // L — Note firmă: jurnalul firmei din /portal (format parseNotes)
    claim.approvedAt || '', // M — Aprobat la: automat la firmele confirmate, altfel din /admin/crm după apel
    '', // N — Ofertat la: firma marchează din /portal că a trimis oferta
    '', // O — Ultimul reminder la: emailul „mai ești interesat?"
    '', // P — Remindere trimise: contorul de cadență (max CLAIM_REMINDER_MAX)
    claim.attribution?.canal || '', // Q — Canal (first-touch al sesiunii)
    claim.attribution?.campanie || '', // R — Campanie (utm_campaign)
    claim.attribution?.paginaIntrare || '', // S — Pagină intrare
    claim.cumAflat || '', // T — Cum a aflat (răspunsul firmei, opțional)
  ];
  try {
    await appendRow(sheet, values);
  } catch {
    // Tabul „Revendicări" nu există încă — îl creăm cu header și reîncercăm o dată.
    await createSheetTab(sheet);
    await appendRow(sheet, CLAIMS_HEADER);
    await appendRow(sheet, values);
  }
  return timestamp;
}

const CLAIMS_HEADER = [
  'Timestamp',
  'Lead ID',
  'Firmă',
  'Contact',
  'Telefon',
  'Status firmă', // F — unde e firma cu cererea, după declarația ei din /portal
  'Contactat la',
  'Sursă',
  'Email', // I — identitatea firmei în /portal
  'Renunțat la', // J — scris din /portal; eliberează slotul firmei + locul cererii
  'Motiv renunțare', // K — obligatoriu la renunț
  'Note firmă', // L — jurnal datat, scris de firmă din /portal
  'Aprobat la', // M — scris din /admin/crm; deblochează datele clientului în portal
  'Ofertat la', // N — firma marchează din /portal că a trimis oferta clientului
  'Ultimul reminder la', // O — emailul „mai ești interesat?", ultima trimitere
  'Remindere trimise', // P — contorul de cadență (2 zile lucrătoare, apoi la 4)
  'Canal', // Q — first-touch al sesiunii (google/facebook/direct/...), din 7 sept 2026
  'Campanie', // R — utm_campaign, ca să se lege revendicarea de o postare anume
  'Pagină intrare', // S — prima pagină din sesiune
  'Cum a aflat', // T — răspunsul firmei (FIRM_SOURCE_OPTIONS), opțional
];

/**
 * Marchează (sau demarchează) apelul confirmat pe o revendicare. Cheia e perechea
 * timestamp + lead: un timestamp singur nu e unic, cele 20 de revendicări din
 * 24 iulie 2026 au fost scrise direct în sheet și au toate aceeași valoare.
 */
export async function markClaimContacted(
  claimTimestamp: string,
  leadId: string,
  contactedAt: string,
): Promise<LeadClaim> {
  const { row, sheetRow } = await findClaimRow(claimTimestamp, leadId);
  await updateClaimCells(`${CLAIMS_SHEET}!G${sheetRow}`, [[contactedAt]]);
  row[6] = contactedAt;
  return readClaimRow(row);
}

async function findClaimRow(
  claimTimestamp: string,
  leadId: string,
  sheet: string = CLAIMS_SHEET,
): Promise<{ row: string[]; sheetRow: number }> {
  const rows = await readRowsFresh(sheet);
  const index = findUniqueRow(rows, (r) => r[0] === claimTimestamp && r[1] === leadId, sheet);
  if (index === -1) throw new Error(`Revendicarea nu există în tabul ${sheet}.`);
  return { row: rows[index], sheetRow: index + 1 };
}

async function updateClaimCells(range: string, values: string[][]) {
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range,
        valueInputOption: 'RAW',
        requestBody: { values },
      }),
    'update revendicare',
  );
}

/**
 * Renunțarea firmei, din /portal. Scrie J (data) + K (motivul) dintr-un singur
 * update — o renunțare fără motiv n-are voie să existe, regula e a userului:
 * „renunț doar după ce a discutat și a lăsat notițe cu motivul".
 */
export async function releaseClaim(
  claimTimestamp: string,
  leadId: string,
  reason: string,
  proba = false,
  /** `client`: cererea închisă de client scoate revendicarea singură din lucru. */
  by: 'firma' | 'client' = 'firma',
): Promise<LeadClaim> {
  const sheet = proba ? PROBA_CLAIMS_SHEET : CLAIMS_SHEET;
  const { row, sheetRow } = await findClaimRow(claimTimestamp, leadId, sheet);
  const before = readClaimRow(row).firmStatus;
  const releasedAt = new Date().toISOString();
  await updateClaimCells(`${sheet}!J${sheetRow}:K${sheetRow}`, [[releasedAt, reason]]);
  // Renunțarea E statusul „pierdut" — dacă F ar rămâne pe altceva, aceeași
  // revendicare ar spune două lucruri diferite în portal și în CRM.
  await updateClaimCells(`${sheet}!F${sheetRow}`, [['pierdut']]);
  if (!proba) {
    await logLeadChange({
      leadId,
      claimTs: claimTimestamp,
      field: 'stare_firma',
      from: before,
      to: 'pierdut',
      by,
      detail: by === 'client' ? reason : `a renunțat: ${reason}`,
    });
  }
  row[5] = 'pierdut';
  row[9] = releasedAt;
  row[10] = reason;
  return readClaimRow(row);
}

/**
 * Statusul firmei pe revendicare (coloana F), scris din /portal. Coloana N o
 * urmează: „ofertă trimisă" o setează, întoarcerea la un status de dinaintea
 * ofertei o golește, iar `castigat`/`pierdut` o lasă cum era (oferta chiar a
 * plecat). `pierdut` NU se scrie de aici — renunțarea trece prin releaseClaim,
 * care eliberează și locul, și cere motivul.
 */
export async function setClaimFirmStatus(
  claimTimestamp: string,
  leadId: string,
  status: ClaimStatus,
  proba = false,
  by: 'firma' | 'client' = 'firma',
): Promise<LeadClaim> {
  const sheet = proba ? PROBA_CLAIMS_SHEET : CLAIMS_SHEET;
  const { row, sheetRow } = await findClaimRow(claimTimestamp, leadId, sheet);
  const before = readClaimRow(row).firmStatus;
  await updateClaimCells(`${sheet}!F${sheetRow}`, [[status]]);
  await logLeadChange({
    leadId,
    claimTs: claimTimestamp,
    field: 'stare_firma',
    from: before,
    to: status,
    by: proba ? 'proba' : by,
  });
  row[5] = status;

  const currentOffer = row[13] || '';
  const nextOffer = clearsOfferMark(status)
    ? ''
    : status === 'ofertat'
      ? currentOffer || new Date().toISOString()
      : currentOffer;
  if (nextOffer !== currentOffer) {
    await updateClaimCells(`${sheet}!N${sheetRow}`, [[nextOffer]]);
    row[13] = nextOffer;
  }

  return readClaimRow(row);
}

/** Adaugă o notă datată în jurnalul firmei (coloana L), cele noi primele — ca la updateLeadCrm. */
export async function addClaimNote(
  claimTimestamp: string,
  leadId: string,
  text: string,
  today: string,
  time?: string,
  proba = false,
): Promise<LeadClaim> {
  const sheet = proba ? PROBA_CLAIMS_SHEET : CLAIMS_SHEET;
  const { row, sheetRow } = await findClaimRow(claimTimestamp, leadId, sheet);
  const existing = parseNotes(row[11] || '');
  const next: LeadNote[] = [
    { date: today, ...(time ? { time } : {}), text: text.trim() },
    ...existing,
  ];
  const serialized = serializeNotes(next);
  await updateClaimCells(`${sheet}!L${sheetRow}`, [[serialized]]);
  row[11] = serialized;
  return readClaimRow(row);
}

/**
 * Aprobarea din /admin/crm, după apelul de confirmare cu firma: deblochează
 * datele clientului în portal. `approvedAt` gol retrage aprobarea.
 */
export async function setClaimApproved(
  claimTimestamp: string,
  leadId: string,
  approvedAt: string,
): Promise<LeadClaim> {
  const { row, sheetRow } = await findClaimRow(claimTimestamp, leadId);
  await updateClaimCells(`${CLAIMS_SHEET}!M${sheetRow}`, [[approvedAt]]);
  row[12] = approvedAt;
  return readClaimRow(row);
}

/**
 * Marchează că firmei i-a plecat un reminder pe revendicarea asta: data ultimei
 * trimiteri (O) și al câtelea a fost (P). Se scrie DUPĂ trimitere: dacă emailul
 * pică, marcajul lipsește și cronul de mâine reîncearcă — mai bine o reîncercare
 * decât o tăcere definitivă. Contorul e cel care oprește seria la
 * CLAIM_REMINDER_MAX.
 */
export async function markClaimReminded(
  claimTimestamp: string,
  leadId: string,
  remindedAt: string,
  reminderCount: number,
): Promise<void> {
  const { sheetRow } = await findClaimRow(claimTimestamp, leadId);
  await updateClaimCells(`${CLAIMS_SHEET}!O${sheetRow}:P${sheetRow}`, [
    [remindedAt, String(reminderCount)],
  ]);
}

// ── Portal: cine cere acces și cine chiar intră ─────────────────────────────
// Jurnal append-only, o linie per eveniment:
//   `cerut`  — pasul 1, emailul cu link + cod a plecat;
//   `intrat` — pasul 2, link sau cod acceptat;
//   `vazut`  — firma a deschis portalul cu o sesiune deja validă.
// Al treilea e cel care face jurnalul să răspundă la „intră lumea pe portal?".
// Sesiunea ține 90 de zile, deci loginurile sunt rare prin construcție: o firmă
// care intră zilnic produce un singur `intrat` la trei luni. Fără `vazut`, jurnalul
// măsura autentificările, nu folosirea.
// ── Urmăriri ────────────────────────────────────────────────────────────────
// Firma „urmărește" o cerere pe care clientul se informează: nu consumă un loc
// din cele 3, nu cere ofertă, dar primește prima emailul când cererea devine
// activă. E răspunsul la nemulțumirea instalatorilor cu cererile „mă informez"
// (sept 2026): în loc să le revendice și să oferteze degeaba, își pun un semn.

const WATCHES_SHEET = 'Urmăriri';

const WATCHES_HEADER = [
  'Timestamp',
  'Lead ID',
  'Firmă',
  'Email', // D — identitatea firmei în /portal, aici pleacă vestea reactivării
  'Anunțat la', // E — ISO când i-a plecat emailul de reactivare
];

export interface LeadWatch {
  timestamp: string;
  leadId: string;
  numeFirma: string;
  email: string;
  notifiedAt: string;
}

export async function getWatches(): Promise<LeadWatch[]> {
  let rows: string[][];
  try {
    rows = await readRows(WATCHES_SHEET);
  } catch {
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map((r) => ({
      timestamp: r[0] || '',
      leadId: r[1] || '',
      numeFirma: r[2] || '',
      email: (r[3] || '').trim().toLowerCase(),
      notifiedAt: r[4] || '',
    }));
}

export async function saveWatchToSheet(watch: { leadId: string; numeFirma: string; email: string }) {
  const values = [
    new Date().toISOString(),
    watch.leadId,
    watch.numeFirma,
    watch.email.trim().toLowerCase(),
    '',
  ];
  try {
    await appendRow(WATCHES_SHEET, values);
  } catch {
    await createSheetTab(WATCHES_SHEET);
    await appendRow(WATCHES_SHEET, WATCHES_HEADER);
    await appendRow(WATCHES_SHEET, values);
  }
}

// ── Feedback după concretizare ──────────────────────────────────────────────
// Două taburi, create lazy la primul răspuns: clientul care a semnat și firma
// cu care a semnat. Linkurile le scoate scripts/feedback-links.mjs, nu apar pe
// site. Un rând per trimitere; pagina nu mai arată formularul dacă există deja
// un rând pentru aceeași cerere (și aceeași firmă, pe tabul firmelor).
// Părerea generală a unei firme despre platformă (/feedback/platforma) intră
// tot în „Feedback firme", cu Lead ID = PLATFORM_FEEDBACK_ID și coloanele
// legate de cerere goale.

const FEEDBACK_CLIENT_SHEET = 'Feedback clienți';
const FEEDBACK_FIRM_SHEET = 'Feedback firme';
export const PLATFORM_FEEDBACK_ID = 'platforma';

const FEEDBACK_CLIENT_HEADER = [
  'Timestamp',
  'Lead ID',
  'Client',
  'Județ',
  'Oferte primite',
  'Primul contact',
  'Firma cu care a semnat',
  'Satisfacție (1-5)',
  'Experiență',
  'Îmbunătățiri',
  'Testimonial',
  'Recomandare',
];

const FEEDBACK_FIRM_HEADER = [
  'Timestamp',
  'Lead ID',
  'Firmă',
  'Județ',
  'Putere (kW)',
  'Date corecte',
  'Date utile',
  'Ce a lipsit',
  'Satisfacție (1-5)',
  'Experiență',
  'Îmbunătățiri',
  'Testimonial',
  'Recomandare',
];

export interface ClientFeedback {
  leadId: string;
  client: string;
  judet: string;
  oferte: string;
  primulContact: string;
  firmaSemnata: string;
  satisfactie: string;
  experienta: string;
  imbunatatiri: string;
  /**
   * Acordul de publicare. Din 29 oct 2026: „da" / „da-fara-nume" (cum semnăm)
   * când clientul a scris o recomandare, „nu" altfel.
   */
  testimonial: string;
  /** Textul scris de client anume pentru site; singurul care se publică. */
  recomandare: string;
}

export interface FirmFeedback {
  leadId: string;
  firma: string;
  judet: string;
  putere: string;
  dateCorecte: string;
  /** Ce a putut face cu datele: oferta-direct / sunat-detalii / vizita. */
  dateUtile: string;
  /** Ce a lipsit din cerere, sluguri separate prin virgulă. */
  dateLipsa: string;
  satisfactie: string;
  experienta: string;
  imbunatatiri: string;
  /**
   * Acordul de publicare. Din 28 oct 2026: „da" când firma a scris o
   * recomandare, „nu" altfel. Rândurile vechi: da / da-fara-nume / nu.
   */
  testimonial: string;
  /** Textul scris de firmă anume pentru site; singurul care se publică. */
  recomandare: string;
}

async function appendWithHeader(sheetName: string, header: string[], values: string[]) {
  try {
    await appendRow(sheetName, values);
  } catch {
    await createSheetTab(sheetName);
    await appendRow(sheetName, header);
    await appendRow(sheetName, values);
  }
}

export async function saveClientFeedback(f: ClientFeedback) {
  await appendWithHeader(FEEDBACK_CLIENT_SHEET, FEEDBACK_CLIENT_HEADER, [
    new Date().toISOString(),
    f.leadId,
    f.client,
    f.judet,
    f.oferte,
    f.primulContact,
    f.firmaSemnata,
    f.satisfactie,
    f.experienta,
    f.imbunatatiri,
    f.testimonial,
    f.recomandare,
  ]);
}

export async function saveFirmFeedback(f: FirmFeedback) {
  await appendWithHeader(FEEDBACK_FIRM_SHEET, FEEDBACK_FIRM_HEADER, [
    new Date().toISOString(),
    f.leadId,
    f.firma,
    f.judet,
    f.putere,
    f.dateCorecte,
    f.dateUtile,
    f.dateLipsa,
    f.satisfactie,
    f.experienta,
    f.imbunatatiri,
    f.testimonial,
    f.recomandare,
  ]);
}

export interface ClientFeedbackRow {
  timestamp: string;
  leadId: string;
  oferte: string;
  primulContact: string;
  firmaSemnata: string;
  satisfactie: string;
  experienta: string;
  imbunatatiri: string;
  testimonial: string;
  recomandare: string;
}

/** Răspunsurile din „Feedback clienți", pentru /admin/emailuri. Tab inexistent = niciunul. */
export async function getClientFeedbacks(): Promise<ClientFeedbackRow[]> {
  let rows: string[][];
  try {
    rows = await readRows(FEEDBACK_CLIENT_SHEET);
  } catch {
    return [];
  }
  return rows.slice(1).filter((r) => r[1]).map((r) => ({
    timestamp: r[0] || '',
    leadId: r[1] || '',
    oferte: r[4] || '',
    primulContact: r[5] || '',
    firmaSemnata: r[6] || '',
    satisfactie: r[7] || '',
    experienta: r[8] || '',
    imbunatatiri: r[9] || '',
    testimonial: r[10] || '',
    recomandare: r[11] || '',
  }));
}

/**
 * Există deja un răspuns pentru cererea asta (și firma asta, pe tabul firmelor)?
 *
 * La client nu se numără răspunsurile cu „nu” la publicare (coloana K), din
 * 20 nov 2026: omul care a răspuns „nu” înainte de montaj poate fi întrebat
 * din nou după, iar linkul nou trebuie să-i deschidă formularul, nu „Mulțumim”.
 */
export async function hasFeedback(role: 'client' | 'firma', leadId: string, firma = ''): Promise<boolean> {
  let rows: string[][];
  try {
    rows = await readRows(role === 'client' ? FEEDBACK_CLIENT_SHEET : FEEDBACK_FIRM_SHEET);
  } catch {
    return false;
  }
  return rows.some(
    (r, i) =>
      i > 0 &&
      r[1] === leadId &&
      (role === 'client' ? (r[10] || '').trim() !== 'nu' : (r[2] || '').trim() === firma.trim()),
  );
}

/** Marchează (coloana E) toate urmăririle cererii ca anunțate. */
export async function markWatchersNotified(leadId: string, at = new Date().toISOString()) {
  const rows = await readRowsFresh(WATCHES_SHEET);
  const data = rows
    .map((r, i) => (i > 0 && r[1] === leadId && !r[4] ? { range: `${WATCHES_SHEET}!E${i + 1}`, values: [[at]] } : null))
    .filter((d): d is { range: string; values: string[][] } => d !== null);
  if (!data.length) return;
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data },
      }),
    'mark watchers notified',
  );
}

const PORTAL_SHEET = 'Portal Acces';

// E-G din 7 sept 2026: canalul sesiunii la `cerut` (prima intrare = cont nou).
// Loginul e singurul moment în care o firmă nouă trece obligatoriu prin site,
// deci e locul unde se vede de unde a venit, chiar dacă n-a revendicat nimic.
const PORTAL_HEADER = ['Timestamp', 'Email', 'Eveniment', 'Metodă', 'Canal', 'Campanie', 'Pagină intrare'];

export const PORTAL_EVENTS = ['cerut', 'intrat', 'vazut'] as const;
export type PortalEventKind = (typeof PORTAL_EVENTS)[number];

export interface PortalAccessEvent {
  /** ISO. */
  timestamp: string;
  email: string;
  event: PortalEventKind;
  /** Doar pe `intrat`: pe unde a intrat. Gol pe restul. */
  method: 'link' | 'cod' | '';
  /** Doar pe `cerut`, din 7 sept 2026: canalul sesiunii (first-touch). Gol pe restul. */
  canal: string;
  campanie: string;
  paginaIntrare: string;
}

/**
 * Cât timp o vizită mai e „aceeași vizită". O firmă care dă refresh de zece ori
 * nu e zece vizite, iar Sheets are 60 de scrieri pe minut — un rând per
 * încărcare de pagină ar arde cota și ar face istoricul ilizibil. Contorul e
 * per instanță de server, deci în cel mai rău caz apar câteva rânduri în plus
 * pe zi; pentru „când a fost ultima dată în portal" e destul.
 */
const VISIT_THROTTLE_MS = 60 * 60_000;
const visitLoggedAt = new Map<string, number>();

/** Jurnalizează o vizită în portal, cel mult una pe oră per email. */
export async function logPortalVisit(email: string) {
  const key = email.trim().toLowerCase();
  if (!key) return;
  const now = Date.now();
  const prev = visitLoggedAt.get(key);
  if (prev && now - prev < VISIT_THROTTLE_MS) return;
  // Marcat înainte de scriere: două cereri paralele n-au voie să scrie două
  // rânduri. La eroare îl scoatem, ca următoarea vizită să reîncerce.
  visitLoggedAt.set(key, now);
  try {
    await savePortalAccessEvent({ email: key, event: 'vazut' });
  } catch (err) {
    visitLoggedAt.delete(key);
    throw err;
  }
}

export async function savePortalAccessEvent(e: {
  email: string;
  event: PortalEventKind;
  method?: 'link' | 'cod';
  attribution?: Attribution;
}) {
  const values = [
    new Date().toISOString(),
    e.email.trim().toLowerCase(),
    e.event,
    e.method ?? '',
    e.attribution?.canal || '', // E
    e.attribution?.campanie || '', // F
    e.attribution?.paginaIntrare || '', // G
  ];
  try {
    await appendRow(PORTAL_SHEET, values);
  } catch {
    // Tabul nu există încă — îl creăm cu header și reîncercăm o dată.
    await createSheetTab(PORTAL_SHEET);
    await appendRow(PORTAL_SHEET, PORTAL_HEADER);
    await appendRow(PORTAL_SHEET, values);
  }
}

export async function getPortalAccessEvents(): Promise<PortalAccessEvent[]> {
  let rows: string[][];
  try {
    rows = await readRows(PORTAL_SHEET);
  } catch {
    // Tabul nu există încă (prima cerere de acces îl creează).
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map((r) => {
      const method = (r[3] || '').trim().toLowerCase();
      const event = (r[2] || '').trim().toLowerCase();
      return {
        timestamp: r[0] || '',
        email: (r[1] || '').trim().toLowerCase(),
        event: (PORTAL_EVENTS as readonly string[]).includes(event)
          ? (event as PortalEventKind)
          : 'cerut',
        method: method === 'link' || method === 'cod' ? method : '',
        canal: r[4] || '',
        campanie: r[5] || '',
        paginaIntrare: r[6] || '',
      } satisfies PortalAccessEvent;
    });
}

/**
 * Câte evenimente de fiecare fel are adresa în jurnal.
 *
 * Chemat DUPĂ scrierea rândului, `intrat === 1` înseamnă „prima autentificare
 * reușită", adică firma tocmai și-a făcut cont. Numărătoarea se face pe jurnal,
 * nu pe un flag separat, ca să rămână adevărată și după ștergerea rândurilor de
 * test (sesiunile forjate lasă urme, iar ele se șterg din „Portal Acces").
 */
export async function getPortalEventCounts(
  email: string,
): Promise<Record<PortalEventKind, number>> {
  const key = email.trim().toLowerCase();
  const counts: Record<PortalEventKind, number> = { cerut: 0, intrat: 0, vazut: 0 };
  for (const e of await getPortalAccessEvents()) {
    if (e.email === key) counts[e.event] += 1;
  }
  return counts;
}

/**
 * Adresele care au cont în portal: au măcar un `intrat` în jurnalul „Portal
 * Acces". Din 15 sept 2026 asta decide dacă firma primește apelul nostru de
 * confirmare după revendicare — cine are cont nu mai e sunat, doar aprobat.
 *
 * Grupul de emailuri intră în calcul: dacă firma s-a logat cu contact@ și
 * revendică de pe adrian.b@ (adrese legate din /admin/portal), tot are cont.
 *
 * Jurnalul, nu un flag: rândurile de test se șterg din „Portal Acces", deci
 * răspunsul rămâne adevărat și după curățenie. Vezi `getPortalEventCounts`.
 */
export async function getPortalAccountEmails(): Promise<Set<string>> {
  const [events, links] = await Promise.all([
    getPortalAccessEvents(),
    getFirmEmailLinks().catch(() => [] as FirmEmailLink[]),
  ]);
  const accounts = new Set<string>();
  for (const e of events) {
    if (e.event !== 'intrat' || !e.email) continue;
    for (const address of resolveEmailGroup(links, e.email)) accounts.add(address);
    accounts.add(e.email);
  }
  return accounts;
}

/** Firma care revendică de pe adresa asta are deja cont în portal? */
export async function hasPortalAccount(email: string): Promise<boolean> {
  const key = email.trim().toLowerCase();
  if (!key) return false;
  try {
    return (await getPortalAccountEmails()).has(key);
  } catch (err) {
    // Fail-open pe „nu are cont": consecința e un apel în plus, nu date de
    // client trimise cuiva pe care nu l-am verificat.
    console.error('[portal] conturi:', err);
    return false;
  }
}

// ── Conturi dezactivate ─────────────────────────────────────────────────────
// Un cont de portal nu se șterge: revendicările lui stau pe cereri reale, iar
// jurnalul spune cine a văzut datele clienților. Din 17 sept 2026 se poate
// DEZACTIVA din /admin/portal: firma nu mai intră (sesiunea deschisă nu mai e
// recunoscută, codul nu se mai trimite), nu mai primește alerte pe județ, iar
// cardul iese din listele de lucru. Reactivarea readuce totul, datele n-au
// plecat nicăieri.
//
// Un rând per ADRESĂ, nu per firmă: la dezactivare se scriu toate adresele
// legate ale contului, ca verificarea de la login să nu aibă nevoie de
// „Emailuri Firmă" (o citire de Sheets în plus la fiecare pagină de portal).
//
// Din 21 dec 2026 același tab ține și conturile OPRITE PÂNĂ LA PLATĂ (coloana C
// = „plata"): firma se loghează, dar pe /portal și /cereri vede doar modalul
// despre facturile restante, nu poate revendica și nu primește alerte.

const DEACTIVATED_SHEET = 'Conturi Dezactivate';

const DEACTIVATED_HEADER = [
  'Actualizat', // A — ISO
  'Email', // B — o adresă a contului
  'Dezactivat', // C — „da" / „plata" / „nu"; rândul rămâne ca istoric la reactivare
  'Notă', // D — de ce, scris din admin
];

export interface DeactivatedAccount {
  email: string;
  /** ISO — când a fost dezactivat sau oprit până la plată. */
  at: string;
  note: string;
}

/** „da" = dezactivat, „plata" = oprit până la achitarea facturilor restante. */
export type AccountStop = 'da' | 'plata';

export async function getStoppedAccounts(): Promise<(DeactivatedAccount & { stop: AccountStop })[]> {
  let rows: string[][];
  try {
    rows = await readRows(DEACTIVATED_SHEET);
  } catch {
    // Tabul nu există încă — prima dezactivare îl creează.
    return [];
  }
  return rows.flatMap((r) => {
    const stop = (r[2] || '').trim().toLowerCase();
    if (!(r[1] || '').includes('@') || (stop !== 'da' && stop !== 'plata')) return [];
    return [{ at: r[0] || '', email: r[1].trim().toLowerCase(), note: r[3] || '', stop }];
  });
}

export async function getDeactivatedAccounts(): Promise<DeactivatedAccount[]> {
  return (await getStoppedAccounts()).filter((a) => a.stop === 'da');
}

/** Oprește adresele date (dezactivate sau până la plată) ori, cu `null`, le redă accesul. Upsert pe email, rândurile nu se șterg. */
export async function setAccountsStop(
  emails: string[],
  stop: AccountStop | null,
  note = '',
): Promise<void> {
  const keys = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
  if (!keys.length) return;
  const now = new Date().toISOString();
  const valuesFor = (email: string) => [now, email, stop ?? 'nu', note];

  let rows: string[][];
  try {
    rows = await readRowsFresh(DEACTIVATED_SHEET);
  } catch {
    if (!stop) return;
    await createSheetTab(DEACTIVATED_SHEET);
    await appendRow(DEACTIVATED_SHEET, DEACTIVATED_HEADER);
    rows = [DEACTIVATED_HEADER];
  }

  const data: { range: string; values: string[][] }[] = [];
  for (const email of keys) {
    const index = rows.findIndex((r) => (r[1] || '').trim().toLowerCase() === email);
    if (index !== -1) {
      data.push({ range: `${DEACTIVATED_SHEET}!A${index + 1}:D${index + 1}`, values: [valuesFor(email)] });
    } else if (stop) {
      await appendRow(DEACTIVATED_SHEET, valuesFor(email));
    }
  }
  if (data.length) {
    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    await withRetry(
      () =>
        sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data },
        }),
      'update conturi dezactivate',
    );
  }
  stoppedCache = null;
}

/**
 * Lista ține un minut per instanță: verificarea stă pe fiecare pagină și rută
 * de portal, iar Sheets are 60 de citiri pe minut. O dezactivare ajunge deci
 * pe celelalte instanțe în cel mult un minut.
 */
const DEACTIVATED_CACHE_MS = 60_000;
let stoppedCache: { at: number; emails: Map<string, AccountStop> } | null = null;

async function getStoppedEmails(): Promise<Map<string, AccountStop>> {
  if (stoppedCache && Date.now() - stoppedCache.at < DEACTIVATED_CACHE_MS) {
    return stoppedCache.emails;
  }
  const emails = new Map((await getStoppedAccounts()).map((a) => [a.email, a.stop]));
  stoppedCache = { at: Date.now(), emails };
  return emails;
}

/**
 * Adresa e a unui cont dezactivat? Fail-open: un tab picat n-are voie să
 * scoată din portal toate firmele, în cel mai rău caz un cont dezactivat mai
 * intră până revine Sheets.
 */
export async function isPortalEmailDeactivated(email: string): Promise<boolean> {
  const key = email.trim().toLowerCase();
  if (!key) return false;
  try {
    return (await getStoppedEmails()).get(key) === 'da';
  } catch (err) {
    console.error('[portal] conturi dezactivate:', err);
    return false;
  }
}

/** Contul e oprit până la achitarea facturilor restante? Aceeași listă, tot fail-open. */
export async function isAccountPaymentBlocked(email: string): Promise<boolean> {
  try {
    return (await getStoppedEmails()).get(email.trim().toLowerCase()) === 'plata';
  } catch (err) {
    console.error('[portal] conturi oprite până la plată:', err);
    return false;
  }
}

/**
 * Aceeași întrebare pentru formularul fără cont de pe /cereri: firma oprită nu
 * trece cu altă adresă, dacă telefonul sau numele apar pe revendicările ei.
 */
export async function isFirmPaymentBlocked(
  claims: LeadClaim[],
  firm: { email: string; numeFirma: string; telefon: string },
): Promise<boolean> {
  if (await isAccountPaymentBlocked(firm.email)) return true;
  try {
    const stopped = await getStoppedEmails();
    return claims.some(
      (c) => stopped.get(c.email.trim().toLowerCase()) === 'plata' && isSameFirm(c, firm),
    );
  } catch (err) {
    console.error('[portal] firme oprite până la plată:', err);
    return false;
  }
}

/** Pentru alerte: conturile dezactivate și cele oprite până la plată, fail-open pe „nimeni". */
export async function getDeactivatedEmailsForAlerts(): Promise<string[]> {
  try {
    return [...(await getStoppedEmails()).keys()];
  } catch (err) {
    console.error('[alerte] conturi dezactivate:', err);
    return [];
  }
}

// ── Emailuri legate (o firmă, mai multe adrese) ────────────────────────────
// Identitatea în portal e emailul, iar firmele revendică de pe adrese diferite:
// pe 1 sept 2026 Green Seiro avea trei revendicări pe contact@ și una pe
// adrian.b@, iar contul logat n-o vedea pe a patra. Tabul leagă adresele
// aceleiași firme, ca oricare dintre ele să vadă tot ce a revendicat firma.
//
// Din 17 sept 2026 firma își adaugă și își scoate singură adresele din portal
// (lib/portal-firm-emails.ts), fără confirmare prin cod, ca să fie ușor. Riscul
// acceptat: o adresă greșit tastată vede datele clienților firmei. Plasele de
// siguranță sunt acolo (fără adrese care au deja cont sau cereri, nota „din
// portal" pe rând, email către noi); /admin/portal corectează orice.

const FIRM_EMAILS_SHEET = 'Emailuri Firmă';

const FIRM_EMAILS_HEADER = [
  'Adăugat la', // A — ISO
  'Cont principal', // B — adresa cu care firma intră de obicei în portal
  'Email suplimentar', // C — a doua adresă a aceleiași firme
  'Firmă', // D — doar ca să se citească rândul fără să deschizi portalul
  'Activ', // E — „nu" = legătură ruptă; rândul rămâne ca istoric
  'Notă', // F
];

/**
 * Greșeală de completare (adresă invalidă, deja legată, legătură inexistentă),
 * nu defecțiune: ruta o întoarce cu 400 și mesajul ei, nu cu 500.
 */
export class FirmEmailInputError extends Error {}

export interface FirmEmailLink {
  /** ISO. */
  addedAt: string;
  primary: string;
  alias: string;
  firma: string;
  /** Gol = activ: un rând scris de mână, fără coloana E, trebuie să meargă. */
  active: boolean;
  note: string;
}

export async function getFirmEmailLinks(): Promise<FirmEmailLink[]> {
  let rows: string[][];
  try {
    rows = await readRows(FIRM_EMAILS_SHEET);
  } catch {
    // Tabul nu există încă (prima legătură din /admin îl creează).
    return [];
  }
  return rows
    // Header-ul cade singur: n-are „@" în niciuna din cele două coloane.
    .filter((r) => (r[1] || '').includes('@') && (r[2] || '').includes('@'))
    .map((r) => ({
      addedAt: r[0] || '',
      primary: (r[1] || '').trim().toLowerCase(),
      alias: (r[2] || '').trim().toLowerCase(),
      firma: r[3] || '',
      active: (r[4] || '').trim().toLowerCase() !== 'nu',
      note: r[5] || '',
    }));
}

/**
 * Toate adresele aceleiași firme, pornind de la una dintre ele. Legătura e
 * bidirecțională (intri cu oricare și vezi tot) și tranzitivă (A-B plus B-C dă
 * un singur grup de trei), ca să nu conteze pe ce rând a nimerit adresa.
 *
 * Primul element e „contul principal": prima adresă din coloana B a grupului.
 * Un email fără nicio legătură se întoarce singur, deci apelantul poate folosi
 * mereu lista, fără caz special.
 */
export function resolveEmailGroup(links: FirmEmailLink[], email: string): string[] {
  const key = email.trim().toLowerCase();
  if (!key) return [];

  const active = links.filter((l) => l.active && l.primary && l.alias && l.primary !== l.alias);
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const l of active) {
    link(l.primary, l.alias);
    link(l.alias, l.primary);
  }

  const group = new Set([key]);
  const queue = [key];
  while (queue.length) {
    for (const next of neighbours.get(queue.shift() as string) ?? []) {
      if (!group.has(next)) {
        group.add(next);
        queue.push(next);
      }
    }
  }
  if (group.size === 1) return [key];

  const primary = active.find((l) => group.has(l.primary))?.primary;
  const rest = [...group].filter((e) => e !== primary).sort();
  return primary ? [primary, ...rest] : rest;
}

/**
 * Adresele firmei logate: cea din sesiune plus cele legate de ea. Fail-open —
 * un tab picat n-are voie să scoată firma din propriile revendicări, așa că în
 * cel mai rău caz portalul se poartă ca înainte de legături.
 */
export async function getFirmEmailGroup(email: string): Promise<string[]> {
  const key = email.trim().toLowerCase();
  if (!key) return [];
  try {
    return resolveEmailGroup(await getFirmEmailLinks(), key);
  } catch (err) {
    console.error('[portal] emailuri legate:', err);
    return [key];
  }
}

/** Rândul care leagă cele două adrese, în orice ordine ar fi scris. */
function findFirmEmailRow(
  rows: string[][],
  a: string,
  b: string,
): { index: number } | null {
  const index = rows.findIndex((r) => {
    const primary = (r[1] || '').trim().toLowerCase();
    const alias = (r[2] || '').trim().toLowerCase();
    return (primary === a && alias === b) || (primary === b && alias === a);
  });
  return index === -1 ? null : { index };
}

/** Leagă două adrese. Perechea existentă se reactivează, nu se dublează. */
export async function addFirmEmailLink(input: {
  primary: string;
  alias: string;
  firma?: string;
  note?: string;
}): Promise<void> {
  const primary = input.primary.trim().toLowerCase();
  const alias = input.alias.trim().toLowerCase();
  if (!primary.includes('@') || !alias.includes('@')) {
    throw new FirmEmailInputError('Ambele adrese trebuie să fie emailuri valide.');
  }
  if (primary === alias) {
    throw new FirmEmailInputError('Cele două adrese sunt identice.');
  }

  const values = [
    new Date().toISOString(),
    primary,
    alias,
    (input.firma || '').trim(),
    'da',
    (input.note || '').trim(),
  ];

  let rows: string[][];
  try {
    rows = await readRowsFresh(FIRM_EMAILS_SHEET);
  } catch {
    await createSheetTab(FIRM_EMAILS_SHEET);
    await appendRow(FIRM_EMAILS_SHEET, FIRM_EMAILS_HEADER);
    await appendRow(FIRM_EMAILS_SHEET, values);
    return;
  }

  const existing = findFirmEmailRow(rows, primary, alias);
  if (!existing) {
    await appendRow(FIRM_EMAILS_SHEET, values);
    return;
  }

  // Reactivare, nu rând nou: păstrăm ce era scris pe rând (data primei legături,
  // firma, nota) când apelul nu aduce altceva — o relegare n-are voie să șteargă
  // tăcut nota de ce s-au legat adresele.
  const previous = rows[existing.index];
  values[0] = previous[0] || values[0];
  values[3] = values[3] || previous[3] || '';
  values[5] = values[5] || previous[5] || '';

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${FIRM_EMAILS_SHEET}!A${existing.index + 1}:F${existing.index + 1}`,
        valueInputOption: 'RAW',
        requestBody: { values: [values] },
      }),
    'update email legat',
  );
}

/**
 * Schimbă adresa legată pe același cont (o corectură de tastare, o adresă
 * schimbată la firmă). Rândul rămâne același, cu data și nota lui — altfel
 * o corectură ar arăta ca o legătură nouă.
 */
export async function renameFirmEmailAlias(
  primary: string,
  oldAlias: string,
  newAlias: string,
): Promise<void> {
  const account = primary.trim().toLowerCase();
  const previous = oldAlias.trim().toLowerCase();
  const next = newAlias.trim().toLowerCase();
  if (!next.includes('@')) throw new FirmEmailInputError('Adresa nouă nu e un email valid.');
  if (next === account) throw new FirmEmailInputError('Adresa nouă e chiar contul principal.');
  if (next === previous) return;

  const rows = await readRowsFresh(FIRM_EMAILS_SHEET);
  if (findFirmEmailRow(rows, account, next)) {
    throw new FirmEmailInputError('Adresa asta e deja pe cont.');
  }
  const found = findFirmEmailRow(rows, account, previous);
  if (!found) throw new FirmEmailInputError('Legătura nu există.');

  const row = rows[found.index];
  const values = [
    row[0] || new Date().toISOString(),
    account,
    next,
    row[3] || '',
    'da',
    row[5] || '',
  ];

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${FIRM_EMAILS_SHEET}!A${found.index + 1}:F${found.index + 1}`,
        valueInputOption: 'RAW',
        requestBody: { values: [values] },
      }),
    'rename email legat',
  );
}

/**
 * Rupe legătura (coloana E), fără să șteargă rândul: rămâne istoricul. `note`
 * se adaugă după nota existentă (F), ca să se vadă cine a rupt-o din portal.
 */
export async function unlinkFirmEmail(a: string, b: string, note?: string): Promise<void> {
  const first = a.trim().toLowerCase();
  const second = b.trim().toLowerCase();
  const rows = await readRowsFresh(FIRM_EMAILS_SHEET);
  const found = findFirmEmailRow(rows, first, second);
  if (!found) throw new FirmEmailInputError('Legătura nu există.');

  const previousNote = (rows[found.index][5] || '').trim();
  const nextNote = note ? [previousNote, note.trim()].filter(Boolean).join(' · ') : previousNote;

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${FIRM_EMAILS_SHEET}!E${found.index + 1}:F${found.index + 1}`,
        valueInputOption: 'RAW',
        requestBody: { values: [['nu', nextNote]] },
      }),
    'rupe email legat',
  );
}

/**
 * Mută pe altă adresă toate rândurile unei adrese dintr-o coloană de email
 * (revendicări, urmăriri). Folosit când firma își scoate o adresă din portal:
 * fără mutare, cererile revendicate de pe ea ar dispărea din contul firmei.
 * Întoarce câte rânduri a mutat.
 */
async function reassignEmailColumn(
  sheet: string,
  column: string,
  columnIndex: number,
  from: string,
  to: string,
  label: string,
): Promise<number> {
  const source = from.trim().toLowerCase();
  const target = to.trim().toLowerCase();
  if (!source || !target || source === target) return 0;

  let rows: string[][];
  try {
    rows = await readRowsFresh(sheet);
  } catch {
    return 0; // Tabul nu există, deci n-are ce muta.
  }
  const data = rows.flatMap((r, i) =>
    (r[columnIndex] || '').trim().toLowerCase() === source
      ? [{ range: `${sheet}!${column}${i + 1}`, values: [[target]] }]
      : [],
  );
  if (!data.length) return 0;

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data },
      }),
    label,
  );
  return data.length;
}

/** Revendicările adresei (coloana I) trec pe altă adresă a aceleiași firme. */
export function reassignClaimsEmail(from: string, to: string): Promise<number> {
  return reassignEmailColumn(CLAIMS_SHEET, 'I', 8, from, to, 'mută revendicări pe altă adresă');
}

/** Urmăririle adresei (coloana D) trec pe altă adresă a aceleiași firme. */
export function reassignWatchesEmail(from: string, to: string): Promise<number> {
  return reassignEmailColumn(WATCHES_SHEET, 'D', 3, from, to, 'mută urmăriri pe altă adresă');
}

// ── Profilul firmei (datele de revendicare) ───────────────────────────────
// Numele firmei, persoana de contact și telefonul, completate o dată în portal
// (17 sept 2026). Până atunci se luau din ultima revendicare a firmei, deci o
// firmă fără revendicări completa formularul la fiecare cerere, iar colegul nou
// revendica cu numele și telefonul celui care revendicase ultimul.
//
// Un rând per adresă (upsert). Profilul e al FIRMEI: se citește rândul cel mai
// nou de pe oricare adresă legată, ca la alertele pe județ.

const FIRM_PROFILE_SHEET = 'Profil Firmă';

const FIRM_PROFILE_HEADER = [
  'Actualizat', // A — ISO
  'Email', // B — adresa de pe care s-a salvat
  'Nume firmă', // C
  'Persoană contact', // D
  'Telefon', // E
];

export interface FirmProfile {
  updatedAt: string;
  email: string;
  numeFirma: string;
  numeContact: string;
  telefon: string;
}

export async function getFirmProfiles(): Promise<FirmProfile[]> {
  let rows: string[][];
  try {
    rows = await readRows(FIRM_PROFILE_SHEET);
  } catch {
    return []; // Tabul se creează la prima salvare.
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')) && (r[1] || '').includes('@'))
    .map((r) => ({
      updatedAt: r[0] || '',
      email: (r[1] || '').trim().toLowerCase(),
      numeFirma: (r[2] || '').trim(),
      numeContact: (r[3] || '').trim(),
      telefon: (r[4] || '').trim(),
    }));
}

/** Profilul complet cel mai nou de pe adresele grupului. */
export function resolveGroupProfile(profiles: FirmProfile[], group: string[]): FirmProfile | null {
  const members = new Set(group);
  let latest: FirmProfile | null = null;
  for (const p of profiles) {
    if (!members.has(p.email) || !p.numeFirma || !p.telefon) continue;
    if (!latest || p.updatedAt.localeCompare(latest.updatedAt) > 0) latest = p;
  }
  return latest;
}

export async function saveFirmProfile(
  email: string,
  profile: { numeFirma: string; numeContact: string; telefon: string },
): Promise<void> {
  const key = email.trim().toLowerCase();
  if (!key) return;
  const values = [
    new Date().toISOString(),
    key,
    profile.numeFirma.trim(),
    profile.numeContact.trim(),
    profile.telefon.trim(),
  ];

  let rows: string[][];
  try {
    rows = await readRowsFresh(FIRM_PROFILE_SHEET);
  } catch {
    await createSheetTab(FIRM_PROFILE_SHEET);
    await appendRow(FIRM_PROFILE_SHEET, FIRM_PROFILE_HEADER);
    await appendRow(FIRM_PROFILE_SHEET, values);
    return;
  }

  const index = rows.findIndex((r) => (r[1] || '').trim().toLowerCase() === key);
  if (index === -1) {
    await appendRow(FIRM_PROFILE_SHEET, values);
    return;
  }
  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${FIRM_PROFILE_SHEET}!A${index + 1}:E${index + 1}`,
        valueInputOption: 'RAW',
        requestBody: { values: [values] },
      }),
    'update profil firmă',
  );
}

/**
 * Telefonul dat la logare (23 nov 2026), pus în „Profil Firmă” doar dacă adresa
 * n-are încă unul. Un profil complet nu se atinge: rândul e unul pe adresă, iar
 * `saveFirmProfile` l-ar suprascrie cu nume goale.
 */
export async function saveFirmLoginPhone(email: string, telefon: string): Promise<void> {
  const key = email.trim().toLowerCase();
  if (!key || !telefon) return;
  let rows: string[][];
  try {
    rows = await readRowsFresh(FIRM_PROFILE_SHEET);
  } catch {
    await saveFirmProfile(key, { numeFirma: '', numeContact: '', telefon });
    return;
  }
  const row = rows.find((r) => (r[1] || '').trim().toLowerCase() === key);
  if (row && (row[4] || '').trim()) return;
  await saveFirmProfile(key, {
    numeFirma: row?.[2] || '',
    numeContact: row?.[3] || '',
    telefon,
  });
}

/** Cel mai nou telefon de pe adresele grupului, și din profilurile încă necompletate. */
export function groupPhone(profiles: FirmProfile[], group: string[]): string {
  const members = new Set(group);
  let latest: FirmProfile | null = null;
  for (const p of profiles) {
    if (!members.has(p.email) || !p.telefon) continue;
    if (!latest || p.updatedAt.localeCompare(latest.updatedAt) > 0) latest = p;
  }
  return latest?.telefon || '';
}

/**
 * Cu ce date revendică firma logată: profilul salvat în portal, altfel ultima
 * revendicare a firmei (cum era înainte de profil). Null = n-avem nume și
 * telefon, deci revendicarea trece prin formular.
 */
export async function getFirmIdentity(
  email: string,
): Promise<{ numeFirma: string; numeContact: string; telefon: string; fromProfile: boolean } | null> {
  const [claims, group, profiles] = await Promise.all([
    getClaimsForAccount(email),
    getFirmEmailGroup(email),
    getFirmProfiles(),
  ]);
  const profile = resolveGroupProfile(profiles, group);
  if (profile) {
    return {
      numeFirma: profile.numeFirma,
      numeContact: profile.numeContact,
      telefon: profile.telefon,
      fromProfile: true,
    };
  }
  const fromClaims = latestClaimIdentity(claims, group);
  return fromClaims ? { ...fromClaims, fromProfile: false } : null;
}

// ── Abonamente pe județ (distribuție prioritară) ───────────────────────────
// Firma abonată primește cererile din județele ei înaintea tuturor, iar cererea
// stă rezervată o fereastră de ore: nu se publică pe /cereri și nu poate fi
// revendicată de altcineva. NU e exclusivitate — după fereastră cererea intră
// în feed ca oricare alta și o poate lua orice firmă.
//
// Tab editabil de mână, fără deploy: adaugi un rând, abonamentul e activ de la
// următoarea cerere. Fereastra se scrie în ore ca să poată fi coborâtă (48 → 24)
// fără cod, dacă ține prea mult cererile departe de restul firmelor.

const SUBSCRIPTIONS_SHEET = 'Abonamente';

const SUBSCRIPTIONS_HEADER = [
  'Firmă', // A — cum apare în revendicare
  'Email', // B — contul de portal care primește cererile
  'Contact', // C — persoana, pentru revendicarea creată din portal
  'Telefon', // D — idem; fără el revendicarea n-ar avea pe cine suna
  'Județe', // E — separate prin virgulă
  'Ore fereastră', // F — cât stă cererea rezervată; gol = 48
  'Activ', // G — „nu" oprește abonamentul fără să șteargă rândul
  'De la', // H — YYYY-MM-DD, gol = fără început
  'Până la', // I — YYYY-MM-DD inclusiv, gol = fără sfârșit
  'Note', // J
];

export const DEFAULT_PRIORITY_WINDOW_HOURS = 48;

export interface LeadSubscription {
  firma: string;
  email: string;
  contact: string;
  telefon: string;
  counties: string[];
  windowHours: number;
  active: boolean;
  from: string;
  until: string;
}

export async function getLeadSubscriptions(): Promise<LeadSubscription[]> {
  let rows: string[][];
  try {
    rows = await readRows(SUBSCRIPTIONS_SHEET);
  } catch {
    // Tabul nu există încă — niciun abonament, deci nicio rezervare.
    return [];
  }
  return rows
    .filter((r) => (r[1] || '').includes('@'))
    .map((r) => ({
      firma: (r[0] || '').trim(),
      email: (r[1] || '').trim().toLowerCase(),
      contact: (r[2] || '').trim(),
      telefon: (r[3] || '').trim(),
      counties: (r[4] || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      windowHours: Number((r[5] || '').trim()) || DEFAULT_PRIORITY_WINDOW_HOURS,
      active: (r[6] || '').trim().toLowerCase() !== 'nu',
      from: (r[7] || '').trim(),
      until: (r[8] || '').trim(),
    }));
}

/**
 * Abonamentul care acoperă județul cererii, dacă există. Perioada se compară pe
 * zi calendaristică: „Până la" e inclusiv, ca într-un contract, nu ca într-un
 * interval de cod.
 */
export function findSubscriptionForCounty(
  subs: LeadSubscription[],
  judet: string,
  today = new Date().toISOString().slice(0, 10),
): LeadSubscription | null {
  const key = countyKey(judet || '');
  if (!key) return null;
  return (
    subs.find(
      (s) =>
        s.active &&
        (!s.from || s.from <= today) &&
        (!s.until || s.until >= today) &&
        s.counties.some((c) => countyKey(c) === key),
    ) ?? null
  );
}

/** Cererea e încă rezervată abonatului? Gol sau dată trecută = liberă. */
export function isPriorityHeld(lead: { prioritarPanaLa: string }, now = Date.now()): boolean {
  const until = Date.parse(lead.prioritarPanaLa || '');
  return Number.isFinite(until) && until > now;
}

// ── Alerte pe județ ────────────────────────────────────────────────────────
// Firma bifează în /portal județele în care lucrează, iar la fiecare cerere
// nouă de acolo primește email cu detaliile ei. Filtrul e DOAR pe județ,
// deliberat: din 19 cereri intrate după 4 august, 10 aveau termenul „mă
// informez", deci un filtru pe urgență ar fi stins mai mult de jumătate din
// alerte. Termenul, puterea și finanțarea se văd în email, nu decid cine
// primește emailul.
//
// Un rând per email (upsert, nu jurnal): preferințele sunt starea curentă, iar
// un istoric de bifări n-ar folosi nimănui.
//
// Alertele sunt ale FIRMEI, nu ale adresei (17 sept 2026): adresele legate în
// „Emailuri Firmă" primesc toate aceleași alerte. O adresă nouă adăugată unei
// firme le primește fără să intre în portal, iar o firmă care își schimbă
// emailul nu le pierde.

const ALERTS_SHEET = 'Alerte Județe';

const ALERTS_HEADER = [
  'Actualizat', // A — ISO
  'Email', // B — identitatea firmei în portal
  'Județe', // C — separate prin virgulă, scrise ca în data/counties.json
  'Activ', // D — „nu" = oprit fără să piardă lista bifată
];

export interface CountyAlertPref {
  email: string;
  counties: string[];
  active: boolean;
  /** ISO. */
  updatedAt: string;
}

/** Comparație de județe tolerantă la diacritice și spații, ca în lib/lead-match. */
function countyKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export async function getCountyAlertPrefs(): Promise<CountyAlertPref[]> {
  let rows: string[][];
  try {
    rows = await readRows(ALERTS_SHEET);
  } catch {
    // Tabul nu există încă — prima salvare din portal îl creează.
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')) && (r[1] || '').trim())
    .map((r) => ({
      updatedAt: r[0] || '',
      email: (r[1] || '').trim().toLowerCase(),
      counties: (r[2] || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      // Gol = activ: un rând scris de mână, fără coloana D, tot trebuie să meargă.
      active: (r[3] || '').trim().toLowerCase() !== 'nu',
    }));
}

/**
 * Lista valabilă a firmei: rândul salvat cel mai recent de pe oricare din
 * adresele ei. Ultima salvare câștigă, deci oprirea alertelor de pe o adresă le
 * oprește pentru toată firma, la fel ca bifarea unui județ.
 */
export function resolveGroupAlertPref(
  prefs: CountyAlertPref[],
  group: string[],
): CountyAlertPref | null {
  const members = new Set(group);
  let latest: CountyAlertPref | null = null;
  for (const p of prefs) {
    if (!members.has(p.email)) continue;
    if (!latest || p.updatedAt.localeCompare(latest.updatedAt) > 0) latest = p;
  }
  return latest;
}

/** Câte adrese ale unei firme primesc emailurile automate (25 nov 2026). */
export const MAX_ALERT_ADDRESSES = 2;

/**
 * Adresele la care pleacă emailurile automate ale firmei: cel mult două, nu
 * toate adresele legate (25 nov 2026, Radu: „putem lăsa 2”). Green Seiro primea
 * aceeași alertă pe patru adrese: risipă din cota Resend și arată a spam.
 *
 * Primesc ultimele adrese ale firmei care au salvat județele (fiecare are rândul
 * ei în „Alerte Județe”), cea mai recentă prima. Un coleg le ia din portal cu
 * „Trimite-le și la mine” (salvează aceleași județe de pe adresa lui), iar cea
 * mai veche iese. Fără niciun rând salvat: adresa cu ultima intrare în portal,
 * apoi contul principal.
 */
export function firmAlertAddresses(
  group: string[],
  prefs: CountyAlertPref[],
  events: PortalAccessEvent[] = [],
): string[] {
  const members = new Set(group);
  const saved = prefs
    .filter((p) => members.has(p.email))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((p) => p.email);
  const unique = [...new Set(saved)].slice(0, MAX_ALERT_ADDRESSES);
  if (unique.length) return unique;

  let best = '';
  let bestAt = '';
  for (const e of events) {
    if (e.event !== 'intrat' || !members.has(e.email)) continue;
    if (e.timestamp.localeCompare(bestAt) > 0) {
      best = e.email;
      bestAt = e.timestamp;
    }
  }
  const one = best || group[0];
  return one ? [one] : [];
}

/** Alertele firmei din care face parte adresa, inclusiv cele bifate de pe altă adresă a ei. */
export async function getCountyAlertPref(email: string): Promise<CountyAlertPref | null> {
  const [prefs, group] = await Promise.all([getCountyAlertPrefs(), getFirmEmailGroup(email)]);
  return resolveGroupAlertPref(prefs, group);
}

/**
 * Upsert pe email. Lista goală = alerte oprite, dar rândul rămâne. Rândul scris
 * e cel mai nou din grup, deci devine lista valabilă pentru toată firma.
 */
export async function saveCountyAlertPrefs(email: string, counties: string[]): Promise<void> {
  const key = email.trim().toLowerCase();
  if (!key) return;
  const values = [
    new Date().toISOString(),
    key,
    counties.join(', '),
    counties.length ? 'da' : 'nu',
  ];

  let rows: string[][];
  try {
    rows = await readRowsFresh(ALERTS_SHEET);
  } catch {
    await createSheetTab(ALERTS_SHEET);
    await appendRow(ALERTS_SHEET, ALERTS_HEADER);
    await appendRow(ALERTS_SHEET, values);
    return;
  }

  const index = rows.findIndex((r) => (r[1] || '').trim().toLowerCase() === key);
  if (index === -1) {
    await appendRow(ALERTS_SHEET, values);
    return;
  }

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${ALERTS_SHEET}!A${index + 1}:D${index + 1}`,
        valueInputOption: 'RAW',
        requestBody: { values: [values] },
      }),
    'update alerte judet',
  );
}

/**
 * Adresele care primesc alerta pentru județ, dintr-o listă deja citită (pentru
 * cron). Decizia se ia pe firmă: lista ei valabilă (`resolveGroupAlertPref`)
 * trebuie să conțină județul, iar atunci primesc cel mult două adrese ale firmei
 * (`firmAlertAddresses`, din 25 nov 2026; înainte primeau toate adresele legate).
 *
 * `exclude` scoate firma întreagă, nu doar adresa: abonatul sau cine urmărea
 * cererea a primit deja emailul lui, iar colegul lui nu trebuie să mai
 * primească încă unul despre aceeași cerere.
 */
export function filterCountyAlertRecipients(
  prefs: CountyAlertPref[],
  judet: string,
  links: FirmEmailLink[] = [],
  exclude: Iterable<string> = [],
): string[] {
  const key = countyKey(judet || '');
  if (!key) return [];
  const excluded = new Set([...exclude].map((e) => (e || '').trim().toLowerCase()).filter(Boolean));

  const recipients = new Set<string>();
  const seenGroups = new Set<string>();
  for (const p of prefs) {
    const group = resolveEmailGroup(links, p.email);
    if (!group.length || seenGroups.has(group[0])) continue;
    seenGroups.add(group[0]);

    const pref = resolveGroupAlertPref(prefs, group);
    if (!pref?.active || !pref.counties.some((c) => countyKey(c) === key)) continue;
    if (group.some((e) => excluded.has(e))) continue;
    for (const e of firmAlertAddresses(group, prefs)) recipients.add(e);
  }
  return [...recipients];
}

/**
 * Pauza alertelor (20 nov 2026, Radu): firma care n-a mai intrat în portal de
 * ALERT_PAUSE_DAYS zile nu mai primește alerte pe email (cerere nouă, încă vrea
 * oferte, reactivată, deblocată de la abonat, retrimisă). Le-am anunțat pe
 * WhatsApp; la prima intrare pornesc singure, fără nicio bifă. Rezumatul de
 * luni rămâne, ca să aibă după ce reveni.
 *
 * Activitate = intrare sau vizită în portal („Portal Acces”, `intrat`/`vazut`),
 * o revendicare făcută de ea (nu cele date de noi) sau salvarea listei de județe, pe oricare adresă a firmei.
 * Primele 9 firme oprite așa primeau ~17 alerte pe zi fără să le deschidă.
 */
export const ALERT_PAUSE_DAYS = 14;

/** Ultima mișcare a firmei (ISO) și dacă alertele ei sunt pe pauză. Pur, pentru teste și /admin/portal. */
export function alertActivity(
  group: string[],
  data: { events: PortalAccessEvent[]; claims: LeadClaim[]; prefs: CountyAlertPref[] },
  now = Date.now(),
): { lastActive: string; paused: boolean } {
  const members = new Set(group);
  let lastActive = '';
  const bump = (at: string) => {
    if (at && Number.isFinite(Date.parse(at)) && at.localeCompare(lastActive) > 0) lastActive = at;
  };
  for (const e of data.events) {
    if ((e.event === 'intrat' || e.event === 'vazut') && members.has(e.email)) bump(e.timestamp);
  }
  for (const c of data.claims) {
    // Cererea dată de noi din /admin nu e o mișcare a firmei.
    if (c.source !== 'manual' && members.has((c.email || '').trim().toLowerCase())) bump(c.timestamp);
  }
  for (const p of data.prefs) if (members.has(p.email)) bump(p.updatedAt);
  // Fără nicio urmă nu oprim nimic: un rând scris de mână tot trebuie să meargă.
  const paused = Boolean(lastActive) && now - Date.parse(lastActive) >= ALERT_PAUSE_DAYS * 864e5;
  return { lastActive, paused };
}

/** Toate adresele firmelor cu alertele pe pauză, gata de pus la `exclude`. */
export function pausedAlertEmails(
  data: { events: PortalAccessEvent[]; claims: LeadClaim[]; prefs: CountyAlertPref[] },
  links: FirmEmailLink[],
  now = Date.now(),
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of data.prefs) {
    const group = resolveEmailGroup(links, p.email);
    if (!group.length || seen.has(group[0])) continue;
    seen.add(group[0]);
    if (alertActivity(group, data, now).paused) out.push(...group);
  }
  return out;
}

/**
 * Pentru trimiterea alertelor. Fail-open ca restul: un tab picat trimite ca
 * înainte, nu oprește alertele tuturor.
 */
export async function getPausedAlertEmails(links?: FirmEmailLink[]): Promise<string[]> {
  try {
    const [events, claims, prefs, resolvedLinks] = await Promise.all([
      getPortalAccessEvents(),
      getClaims(),
      getCountyAlertPrefs(),
      links ?? getFirmEmailLinksForAlerts(),
    ]);
    return pausedAlertEmails({ events, claims, prefs }, resolvedLinks);
  } catch (err) {
    console.error('[alerte] pauză firme inactive:', err);
    return [];
  }
}

/**
 * Legăturile dintre adrese pentru alerte. Fail-open ca `getFirmEmailGroup`: un
 * tab picat nu oprește alertele, doar le trimite ca înainte, pe adresa care a bifat.
 */
export async function getFirmEmailLinksForAlerts(): Promise<FirmEmailLink[]> {
  try {
    return await getFirmEmailLinks();
  } catch (err) {
    console.error('[alerte] emailuri legate:', err);
    return [];
  }
}

/** Adresele care primesc alerta pentru județul cererii. Listele sunt mici, se citesc la fiecare cerere. */
export async function getCountyAlertRecipients(judet: string): Promise<string[]> {
  if (!judet.trim()) return [];
  const [prefs, links, deactivated] = await Promise.all([
    getCountyAlertPrefs(),
    getFirmEmailLinksForAlerts(),
    getDeactivatedEmailsForAlerts(),
  ]);
  const paused = await getPausedAlertEmails(links);
  return filterCountyAlertRecipients(prefs, judet, links, [...deactivated, ...paused]);
}

export async function saveWaitlistToSheet(email: string) {
  await appendRow('Waitlist', [
    new Date().toISOString(),
    email,
  ]);
}

/**
 * Înscriere „anunță-mă când se deschide Casa Verde Baterii". Capacitatea și
 * invertorul sunt opționale, dar pre-califică tehnic lead-ul: compatibilitatea
 * invertor-baterie decide ce firme pot oferta când începe programul.
 * Tabul se creează cu scripts/create-alerte-cvb-sheet.mjs.
 */
export async function saveCvbAlertToSheet(alert: {
  email: string;
  capacitate?: string;
  invertor?: string;
  sursa?: string;
}) {
  await appendRow('AlerteCVB', [
    new Date().toISOString(),
    alert.email,
    alert.capacitate || '',
    alert.invertor || '',
    alert.sursa || '',
    '', // status: gol = de notificat la deschiderea sesiunii
  ]);
}

export async function saveAdInquiryToSheet(inquiry: {
  tier: string;
  numeFirma: string;
  cui?: string;
  numeContact: string;
  email: string;
  telefon: string;
  judet?: string;
  website?: string;
  mesaj?: string;
}) {
  await appendRow('Publicitate', [
    new Date().toISOString(),
    inquiry.tier,
    inquiry.numeFirma,
    inquiry.cui || '',
    inquiry.numeContact,
    inquiry.email,
    inquiry.telefon,
    inquiry.judet || '',
    inquiry.website || '',
    inquiry.mesaj || '',
    'Nou',
  ]);
}

// ── Poze pe cerere ─────────────────────────────────────────────────────────
// Fișierele stau în Vercel Blob (store privat); aici ține evidența lor: ce
// poză, a cui cerere, cât de mare. Un rând per fișier, niciodată binar în
// Sheet. Coloana AD din Leads rămâne rezumatul citit de feed și de CRM, ca
// /cereri să nu fie nevoit să deschidă tabul ăsta la fiecare randare.

const PHOTOS_SHEET = 'Poze';

const PHOTOS_HEADER = [
  'Încărcat', // A — ISO
  'Lead ID', // B — timestampul cererii, cheia din tabul Leads
  'Cale', // C — pathname-ul din Blob, cu care se cere fișierul
  'Nume fișier', // D — cum se numea la client, doar ca să se recunoască
  'Tip', // E — content type
  'Mărime', // F — bytes
];

export interface LeadPhoto {
  uploadedAt: string;
  leadId: string;
  pathname: string;
  fileName: string;
  contentType: string;
  size: number;
}

export async function getLeadPhotos(): Promise<LeadPhoto[]> {
  let rows: string[][];
  try {
    rows = await readRows(PHOTOS_SHEET);
  } catch {
    // Tabul nu există încă — prima încărcare îl creează.
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')) && (r[2] || '').trim())
    .map((r) => ({
      uploadedAt: r[0] || '',
      leadId: (r[1] || '').trim(),
      pathname: (r[2] || '').trim(),
      fileName: r[3] || '',
      contentType: r[4] || '',
      size: Number(r[5]) || 0,
    }));
}

/** Pozele unei singure cereri, în ordinea încărcării. */
export async function getPhotosForLead(leadId: string): Promise<LeadPhoto[]> {
  return (await getLeadPhotos()).filter((p) => p.leadId === leadId);
}

/**
 * Înregistrează o poză urcată și actualizează rezumatul din coloana AD.
 * Întoarce câte poze are cererea după adăugare, ca ruta să poată răspunde cu
 * numărul real, nu cu unul numărat în browser.
 */
export async function addLeadPhoto(photo: Omit<LeadPhoto, 'uploadedAt'>): Promise<number> {
  const values = [
    new Date().toISOString(),
    photo.leadId,
    photo.pathname,
    photo.fileName,
    photo.contentType,
    String(photo.size),
  ];

  try {
    await readRowsFresh(PHOTOS_SHEET);
    await appendRow(PHOTOS_SHEET, values);
  } catch {
    await createSheetTab(PHOTOS_SHEET);
    await appendRow(PHOTOS_SHEET, PHOTOS_HEADER);
    await appendRow(PHOTOS_SHEET, values);
  }

  const count = (await getPhotosForLead(photo.leadId)).length;
  // Rezumatul, nu un link: pozele private n-au URL public, iar `isPozeLink`
  // trebuie să rămână fals ca portalul să arate galeria, nu o legătură moartă.
  await setLeadCell(photo.leadId, 'AD', `${count} ${count === 1 ? 'poză' : 'poze'}`);
  return count;
}

// ── Social: pipeline de postări ────────────────────────────────────────────
// Sursa a fost `data/social-schedule.json`, mutată în Sheets pe 2026-07-28 ca
// să poată fi editată fără deploy (fișierele din repo sunt read-only pe Vercel).

const SOCIAL_SHEET = 'Social';

/** Ordinea coloanelor din tab. Indexul = poziția în rând. */
const SOCIAL_COLS = [
  'id', 'tema', 'folder', 'format', 'status', 'programat', 'postat', 'cta', 'nota',
  'facebook', 'instagram', 'youtube', 'tiktok',
] as const;

export const SOCIAL_PLATFORMS = ['facebook', 'instagram', 'youtube', 'tiktok'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export interface SocialPost {
  id: number;
  tema: string;
  folder?: string;
  format?: string;
  status?: string;
  programat?: string;
  postat?: string;
  cta?: string;
  nota?: string;
  /** Valoare = dată ISO (postat) / 'programat' / 'sarit'. Absent = nedistribuit. */
  platforme: Partial<Record<SocialPlatform, string>>;
}

/** 0 → A, 25 → Z, 26 → AA: Leads trece de Z (comasarea scrie până în AM), Social nu. */
function colLetter(index: number): string {
  const high = Math.floor(index / 26);
  return (high ? String.fromCharCode(64 + high) : '') + String.fromCharCode(65 + (index % 26));
}

export async function getSocialPosts(): Promise<SocialPost[]> {
  const rows = await readRows(SOCIAL_SHEET);
  return rows
    .slice(1)
    .filter((r) => Number.isFinite(Number(r[0])))
    .map((r) => {
      const get = (name: (typeof SOCIAL_COLS)[number]) => r[SOCIAL_COLS.indexOf(name)]?.trim() || '';
      const platforme: SocialPost['platforme'] = {};
      for (const p of SOCIAL_PLATFORMS) {
        const v = get(p);
        if (v) platforme[p] = v;
      }
      return {
        id: Number(r[0]),
        tema: get('tema'),
        folder: get('folder'),
        format: get('format'),
        status: get('status'),
        programat: get('programat'),
        postat: get('postat'),
        cta: get('cta'),
        nota: get('nota'),
        platforme,
      };
    });
}

/** O valoare de platformă e „postat" doar dacă e o dată, nu 'programat'/'sarit'. */
function isPostedValue(v: string | undefined): boolean {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/**
 * Comută o platformă între „postat azi" și „nedistribuit".
 * `postat` la nivel de postare urmează platformele: se setează la prima
 * platformă marcată și se golește când nu mai rămâne niciuna.
 */
export async function toggleSocialPlatform(
  id: number,
  platform: SocialPlatform,
  today: string,
): Promise<SocialPost[]> {
  const rows = await readRowsFresh(SOCIAL_SHEET);
  const rowIndex = rows.findIndex((r, i) => i > 0 && Number(r[0]) === id);
  if (rowIndex === -1) throw new Error(`Postarea #${id} nu există în tabul ${SOCIAL_SHEET}.`);

  const row = rows[rowIndex];
  const platformIdx = SOCIAL_COLS.indexOf(platform);
  const nextValue = isPostedValue(row[platformIdx]) ? '' : today;

  const remaining = SOCIAL_PLATFORMS.some((p) =>
    p === platform ? !!nextValue : isPostedValue(row[SOCIAL_COLS.indexOf(p)]),
  );

  const sheetRow = rowIndex + 1; // A1 e 1-indexat
  const updates = [
    { range: `${SOCIAL_SHEET}!${colLetter(platformIdx)}${sheetRow}`, values: [[nextValue]] },
    {
      range: `${SOCIAL_SHEET}!${colLetter(SOCIAL_COLS.indexOf('postat'))}${sheetRow}`,
      values: [[remaining ? row[SOCIAL_COLS.indexOf('postat')] || today : '']],
    },
  ];

  const auth = getAuth();
  const sheets = google.sheets({ version: 'v4', auth });
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data: updates },
      }),
    'update social',
  );

  return getSocialPosts();
}

// ── CRM: status de pipeline + jurnal de note pe cerere ─────────────────────
// Coloana M („Status") NU se atinge: ține vizibilitatea în feedul public
// ('Ascuns') și text liber scris manual de-a lungul timpului. Statusul de
// pipeline și notele primesc coloane proprii, la finalul rândului.
// Vezi contractul de coloane din memorie înainte să muți ceva aici.

const LEAD_CRM_STATUS_COL = 21; // V
const LEAD_NOTES_COL = 22; // W
const LEAD_CONTACTED_COL = 23; // X
// AD, singura coloană din afara blocului V-X scrisă tot din /admin/crm: pozele
// vin pe email, deci cineva trebuie să le lege de cerere cu mâna.
const LEAD_POZE_COL = 29; // AD

export {
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_HINTS,
  LEAD_CLOSED_STATUSES,
  CONTACT_STATES,
  MAX_ACTIVE_CLAIMS_PER_FIRM,
  MAX_CLAIMS_PER_LEAD,
  maxClaimsForLead,
  CLAIM_SOURCES,
  CLAIM_STATUSES,
  CLAIM_STATUS_LABELS,
  CLAIM_STATUS_HINTS,
  FIRM_STATUSES,
  FIRM_STATUS_LABELS,
  FIRM_STATUS_HINTS,
  CLAIM_REMINDER_FIRST_DAYS,
  CLAIM_REMINDER_REPEAT_DAYS,
  CLAIM_REMINDER_MAX,
  businessDaysBetween,
  bucharestDay,
  isBusinessDay,
  claimIdleBusinessDays,
  claimIdleCalendarDays,
  claimLastActivity,
  claimHoldsFirmSlot,
  claimOccupiesLeadSlot,
  claimReminderDue,
  claimRemindersExhausted,
  claimStaleDays,
  claimsHeldForLead,
  countActiveClaimsForFirm,
  isClaimStale,
  isClaimStatusUnproven,
  isClaimUntouched,
  firmIsConfirmed,
  firmMentionedIn,
  isLeadClosed,
  isSameFirm,
  normalizePhone,
  type LeadStatus,
  type ContactState,
  type LeadNote,
  type ClaimSource,
  type ClaimStatus,
  type FirmStatus,
} from './sheets-shared';

/**
 * Jurnalul e text simplu în celulă: fiecare intrare începe cu `[YYYY-MM-DD] `
 * sau, de la introducerea orei, cu `[YYYY-MM-DD HH:MM] ` (ora României).
 */
export function parseNotes(raw: string): LeadNote[] {
  if (!raw.trim()) return [];
  const notes: LeadNote[] = [];
  for (const line of raw.split('\n')) {
    const m = line.match(/^\[(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?\]\s?(.*)$/);
    if (m) notes.push({ date: m[1], ...(m[2] ? { time: m[2] } : {}), text: m[3] });
    else if (notes.length) notes[notes.length - 1].text += `\n${line}`;
    else if (line.trim()) notes.push({ date: '', text: line });
  }
  return notes.map((n) => ({ ...n, text: n.text.trim() }));
}

function serializeNotes(notes: LeadNote[]): string {
  // Notele vechi, dinainte de jurnal, n-au dată. `[] text` nu s-ar mai citi
  // înapoi ca notă separată, deci le scriem fără prefix, cum au venit.
  return notes
    .map((n) => (n.date ? `[${n.date}${n.time ? ` ${n.time}` : ''}] ${n.text}` : n.text))
    .join('\n');
}

async function findLeadRow(timestamp: string): Promise<{ row: string[]; sheetRow: number }> {
  const rows = await readRowsFresh('Leads');
  const index = findUniqueRow(rows, (r) => r[0] === timestamp, 'Leads');
  if (index === -1) throw new Error('Cererea nu există în tabul Leads.');
  return { row: rows[index], sheetRow: index + 1 };
}

export interface LeadCrmFields {
  crmStatus: LeadStatus;
  notes: LeadNote[];
  /** A contactat-o vreo firmă? Gol = încă neverificat cu clientul. */
  contactedByFirm: ContactState;
}

export function readCrmFields(row: string[]): LeadCrmFields {
  const status = (row[LEAD_CRM_STATUS_COL] || '').trim().toLowerCase();
  const contacted = (row[LEAD_CONTACTED_COL] || '').trim().toLowerCase();
  return {
    crmStatus: (LEAD_STATUSES as readonly string[]).includes(status)
      ? (status as LeadStatus)
      : 'noua',
    notes: parseNotes(row[LEAD_NOTES_COL] || ''),
    contactedByFirm: (CONTACT_STATES as readonly string[]).includes(contacted)
      ? (contacted as ContactState)
      : '',
  };
}

/** O notă existentă, identificată prin poziție + textul pe care îl avea clientul. */
export interface NoteRef {
  index: number;
  /** Textul văzut de client. Dacă nu mai e ăsta, altcineva a scris între timp. */
  expected: string;
}

/**
 * Setează statusul, marcajul de contactare, legătura către poze și/sau operează
 * pe jurnalul de note: adaugă o notă datată (cele noi primele, ca să se
 * citească fără scroll în celulă), editează sau șterge una existentă.
 */
export async function updateLeadCrm(
  timestamp: string,
  changes: {
    status?: LeadStatus;
    contacted?: ContactState;
    /** AD. Șirul gol e o valoare validă: șterge legătura pusă din greșeală. */
    poze?: string;
    note?: string;
    editNote?: NoteRef & { text: string };
    deleteNote?: NoteRef;
    today?: string;
    /** HH:MM, ora României — se scrie doar pe notele nou adăugate. */
    time?: string;
    /** Cine schimbă starea, pentru jurnalul din /admin/cereri. Cronurile nu-l dau. */
    by?: LeadChangeBy;
  },
): Promise<LeadCrmFields & { poze: string }> {
  const { row, sheetRow } = await findLeadRow(timestamp);
  const before = readCrmFields(row);
  const data: { range: string; values: string[][] }[] = [];

  if (changes.status) {
    data.push({ range: `Leads!V${sheetRow}`, values: [[changes.status]] });
    row[LEAD_CRM_STATUS_COL] = changes.status;
  }

  if (changes.contacted !== undefined) {
    data.push({ range: `Leads!X${sheetRow}`, values: [[changes.contacted]] });
    row[LEAD_CONTACTED_COL] = changes.contacted;
  }

  if (changes.poze !== undefined) {
    const poze = changes.poze.trim();
    data.push({ range: `Leads!AD${sheetRow}`, values: [[poze]] });
    row[LEAD_POZE_COL] = poze;
  }

  const note = changes.note?.trim();
  const { editNote, deleteNote } = changes;

  if (note || editNote || deleteNote) {
    const existing = parseNotes(row[LEAD_NOTES_COL] || '');
    let next: LeadNote[];

    if (note) {
      const date = changes.today || new Date().toISOString().slice(0, 10);
      next = [{ date, ...(changes.time ? { time: changes.time } : {}), text: note }, ...existing];
    } else {
      // Editarea și ștergerea merg pe poziție, dar poziția singură minte dacă
      // altcineva a adăugat o notă între citire și click. Textul e martorul.
      const ref = (editNote || deleteNote) as NoteRef;
      const target = existing[ref.index];
      if (!target || target.text !== ref.expected) {
        throw new Error('Nota s-a schimbat între timp. Reîmprospătează pagina și încearcă din nou.');
      }
      const text = editNote?.text.trim();
      next = [...existing];
      // Editare care golește nota = ștergere. Altfel ar rămâne o dată fără text.
      if (editNote && text) next[ref.index] = { ...target, text };
      else next.splice(ref.index, 1);
    }

    const serialized = serializeNotes(next);
    data.push({ range: `Leads!W${sheetRow}`, values: [[serialized]] });
    row[LEAD_NOTES_COL] = serialized;
  }

  if (data.length) {
    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    await withRetry(
      () =>
        sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data },
        }),
      'update CRM',
    );
  }

  const by = changes.by ?? 'automat';
  if (changes.status) {
    await logLeadChange({ leadId: timestamp, field: 'stare', from: before.crmStatus, to: changes.status, by });
  }
  if (changes.contacted !== undefined) {
    await logLeadChange({
      leadId: timestamp,
      field: 'contactat',
      from: before.contactedByFirm,
      to: changes.contacted,
      by,
    });
  }

  return { ...readCrmFields(row), poze: row[LEAD_POZE_COL] || '' };
}

// ── Comasarea retrimiterilor ───────────────────────────────────────────────
// Același om apasă „Trimite" de mai multe ori (câte o pagină de firmă, cazul
// Sibiu din 21 aug 2026) și ies trei cereri identice: trei carduri, trei
// alerte, o singură cerere reală. Comasarea păstrează un rând canonic și
// ascunde restul. Aceeași logică rula doar din scripts/merge-leads.mjs; butonul
// din /admin/crm o cheamă de aici, ca decizia să se poată lua în fața cardului.
// Nu se șterge niciun rând: reversibil de mână (golești Q, pui M înapoi).

/**
 * Celulele completate pe canonic din retrimiteri, când canonicul le are goale:
 * exact ce strânge formularul + enrich, nimic din ce scriu CRM-ul sau cronurile.
 * Nimic completat nu se suprascrie.
 */
const LEAD_MERGE_FILL_COLS: Record<number, string> = {
  7: 'Suprafață',
  8: 'Putere',
  9: 'Mesaj',
  18: 'Tip acoperiș',
  19: 'Alimentare',
  20: 'Consum lunar',
  24: 'Finanțare',
  25: 'Localitate',
  26: 'Baterie',
  27: 'Stație încărcare',
  28: 'Termen',
  32: 'Branșament',
  36: 'Interval apel',
  37: 'Tip lucrare',
  38: 'Capacitate baterie',
};

const LEAD_FIRMS_COL = 11; // L
const LEAD_STATUS_COL = 12; // M
const LEAD_DUPLICAT_COL = 16; // Q

function roDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ro-RO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Bucharest',
  });
}

/**
 * Refuz pe care îl poate trece un om cu `force` (revendicare pe retrimitere,
 * telefoane diferite) — spre deosebire de un refuz de structură (rând
 * inexistent), care rămâne refuz.
 */
export class LeadMergeError extends Error {
  readonly forceable: boolean;
  constructor(message: string, forceable = false) {
    super(message);
    this.forceable = forceable;
  }
}

export interface LeadMergeResult {
  canonical: string;
  merged: string[];
  /** Firmele cerute, reunite din toate rândurile. */
  firms: string;
  /** Etichetele celulelor completate pe canonic din retrimiteri. */
  filled: string[];
}

/**
 * Comasează una sau mai multe retrimiteri în cererea canonică:
 *   - L: reuniunea firmelor cerute din toate rândurile
 *   - celulele goale ale canonicului se completează din retrimiteri
 *   - W: o notă datată pe canonic + una pe fiecare retrimitere
 *   - retrimiterile primesc M = „Ascuns" și Q = timestampul canonicului, deci
 *     ies din /cereri, din alerte și din listele din /admin/crm (isLeadHidden)
 */
export async function mergeLeads(
  canonicalId: string,
  duplicateIds: string[],
  opts: { force?: boolean; today?: string; time?: string } = {},
): Promise<LeadMergeResult> {
  if (!duplicateIds.length) throw new LeadMergeError('Nicio retrimitere de comasat.');
  if (duplicateIds.includes(canonicalId)) {
    throw new LeadMergeError('Cererea păstrată nu poate fi și retrimitere.');
  }

  const rows = await readRowsFresh('Leads');
  const byId = new Map<string, { row: string[]; sheetRow: number }>();
  rows.forEach((r, i) => {
    if (i > 0 && Number.isFinite(Date.parse(r[0] || ''))) byId.set(r[0], { row: r, sheetRow: i + 1 });
  });

  const canon = byId.get(canonicalId);
  if (!canon) throw new LeadMergeError('Cererea păstrată nu există în tabul Leads.');
  if ((canon.row[LEAD_DUPLICAT_COL] || '').trim()) {
    throw new LeadMergeError('Cererea păstrată e ea însăși o retrimitere deja comasată.');
  }

  const dups = duplicateIds.map((id) => {
    const d = byId.get(id);
    if (!d) throw new LeadMergeError(`Cererea ${id} nu există în tabul Leads.`);
    if ((d.row[LEAD_DUPLICAT_COL] || '').trim()) {
      throw new LeadMergeError(`Cererea din ${roDateTime(id)} e deja comasată în alta.`);
    }
    if (
      !opts.force &&
      !isSameClient(
        { telefon: canon.row[4] || '', email: canon.row[3] || '' },
        { telefon: d.row[4] || '', email: d.row[3] || '' },
      )
    ) {
      throw new LeadMergeError(
        `Cererea din ${roDateTime(id)} n-are același telefon/email cu cea păstrată.`,
        true,
      );
    }
    return d;
  });

  // Revendicările se leagă de cerere prin timestamp: una rămasă pe o retrimitere
  // ar atârna de un rând ascuns, iar firma n-ar mai vedea cererea în portal.
  if (!opts.force) {
    const claims = await getClaims();
    const stuck = claims.filter((c) => duplicateIds.includes(c.leadId));
    if (stuck.length) {
      const names = [...new Set(stuck.map((c) => c.numeFirma).filter(Boolean))].join(', ');
      throw new LeadMergeError(
        `Retrimiterile au revendicări (${names || stuck.length}). Mută-le pe cererea păstrată, apoi forțează.`,
        true,
      );
    }
  }

  const firms = joinRequestedFirms([
    ...parseRequestedFirms(canon.row[LEAD_FIRMS_COL]),
    ...dups.flatMap((d) => parseRequestedFirms(d.row[LEAD_FIRMS_COL])),
  ]);

  const data: { range: string; values: string[][] }[] = [];
  const cell = (sheetRow: number, index: number, value: string) =>
    data.push({ range: `Leads!${colLetter(index)}${sheetRow}`, values: [[value]] });

  if (firms !== (canon.row[LEAD_FIRMS_COL] || '')) cell(canon.sheetRow, LEAD_FIRMS_COL, firms);

  const filled: string[] = [];
  for (const [key, label] of Object.entries(LEAD_MERGE_FILL_COLS)) {
    const index = Number(key);
    if ((canon.row[index] || '').trim()) continue;
    const src = dups.find((d) => (d.row[index] || '').trim());
    if (!src) continue;
    cell(canon.sheetRow, index, src.row[index].trim());
    filled.push(label);
  }

  const date = opts.today || new Date().toISOString().slice(0, 10);
  const stamp = (text: string, existing: string) =>
    serializeNotes([{ date, ...(opts.time ? { time: opts.time } : {}), text }, ...parseNotes(existing || '')]);

  const when = dups.map((d) => roDateTime(d.row[0])).join(', ');
  const canonNote =
    `Comasată: ${dups.length === 1 ? 'o retrimitere' : `${dups.length} retrimiteri`}` +
    ` ale aceleiași cereri (${when})${firms ? `; firme cerute, adunate: ${firms}` : ''}`;
  cell(canon.sheetRow, LEAD_NOTES_COL, stamp(canonNote, canon.row[LEAD_NOTES_COL]));

  for (const d of dups) {
    cell(d.sheetRow, LEAD_STATUS_COL, 'Ascuns');
    cell(d.sheetRow, LEAD_DUPLICAT_COL, canonicalId);
    cell(
      d.sheetRow,
      LEAD_NOTES_COL,
      stamp(
        `Retrimitere comasată în cererea din ${roDateTime(canonicalId)} (${canonicalId})`,
        d.row[LEAD_NOTES_COL],
      ),
    );
  }

  const sheets = google.sheets({ version: 'v4', auth: getAuth() });
  await withRetry(
    () =>
      sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { valueInputOption: 'RAW', data },
      }),
    'merge leads',
  );

  return { canonical: canonicalId, merged: duplicateIds, firms, filled };
}

// ── CRM Firme: pipeline-ul telefonic pe instalatori ────────────────────────
// O fișă per firmă, într-un tab separat: cu cine am vorbit, unde am rămas,
// când revin. Notele folosesc același format de jurnal ca pe cereri
// (parseNotes/serializeNotes). Ce NU se stochează aici: revendicările și
// notele de pe cereri care pomenesc firma — alea se derivă la afișare din
// taburile lor, ca să nu existe două copii care să divergă.

const FIRMS_SHEET = 'CRM Firme';

const FIRMS_HEADER = [
  'Timestamp',
  'Firm ID',
  'Firmă',
  'Telefon',
  'Status',
  'Follow-up',
  'Note',
];

const FIRM_STATUS_COL = 4; // E
const FIRM_FOLLOWUP_COL = 5; // F
const FIRM_NOTES_COL = 6; // G

export interface CrmFirm {
  /** ISO — rândul e identificat prin timestampul creării, ca la Leads. */
  timestamp: string;
  /** id-ul din companies.json, dacă firma e în director. Gol pentru restul. */
  firmId: string;
  numeFirma: string;
  telefon: string;
  status: FirmStatus;
  /** YYYY-MM-DD — când trebuie sunată din nou. Gol = fără termen. */
  followUp: string;
  notes: LeadNote[];
}

function readFirmRow(r: string[]): CrmFirm {
  const status = (r[FIRM_STATUS_COL] || '').trim().toLowerCase();
  return {
    timestamp: r[0] || '',
    firmId: r[1] || '',
    numeFirma: r[2] || '',
    telefon: r[3] || '',
    status: (FIRM_STATUSES as readonly string[]).includes(status)
      ? (status as FirmStatus)
      : 'de_sunat',
    followUp: r[FIRM_FOLLOWUP_COL] || '',
    notes: parseNotes(r[FIRM_NOTES_COL] || ''),
  };
}

export async function getCrmFirms(): Promise<CrmFirm[]> {
  let rows: string[][];
  try {
    rows = await readRows(FIRMS_SHEET);
  } catch {
    // Tabul nu există încă (prima fișă îl creează) — nicio firmă în pipeline.
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map(readFirmRow);
}

export async function addCrmFirm(firm: {
  firmId?: string;
  numeFirma: string;
  telefon: string;
}): Promise<CrmFirm> {
  // Aceeași identitate ca la plafonul de revendicări: telefon SAU nume. Fără
  // verificare, aceeași firmă ar primi două fișe cu istoricul rupt în două.
  const existing = await getCrmFirms();
  if (existing.some((f) => isSameFirm(f, firm))) {
    throw new Error('Firma are deja o fișă în CRM.');
  }

  // Timestamp-ul e cheia fișei (updateCrmFirm), deci nu are voie să mai existe.
  const taken = new Set(existing.map((f) => f.timestamp));
  let ms = Date.now();
  while (taken.has(new Date(ms).toISOString())) ms++;
  const timestamp = new Date(ms).toISOString();
  const values = [timestamp, firm.firmId || '', firm.numeFirma, firm.telefon, 'de_sunat', '', ''];
  try {
    await appendRow(FIRMS_SHEET, values);
  } catch {
    // Tabul „CRM Firme" nu există încă — îl creăm cu header și reîncercăm o dată.
    await createSheetTab(FIRMS_SHEET);
    await appendRow(FIRMS_SHEET, FIRMS_HEADER);
    await appendRow(FIRMS_SHEET, values);
  }
  return readFirmRow(values);
}

/**
 * Setează statusul, termenul de follow-up și/sau operează pe jurnalul de note
 * al unei fișe de firmă. Oglinda lui updateLeadCrm, pe tabul „CRM Firme".
 */
export async function updateCrmFirm(
  timestamp: string,
  changes: {
    status?: FirmStatus;
    /** Șirul gol șterge termenul. */
    followUp?: string;
    note?: string;
    editNote?: NoteRef & { text: string };
    deleteNote?: NoteRef;
    today?: string;
    /** HH:MM, ora României — se scrie doar pe notele nou adăugate. */
    time?: string;
  },
): Promise<CrmFirm> {
  const rows = await readRowsFresh(FIRMS_SHEET);
  const index = findUniqueRow(rows, (r) => r[0] === timestamp, FIRMS_SHEET);
  if (index === -1) throw new Error('Firma nu există în tabul CRM Firme.');
  const row = rows[index];
  const sheetRow = index + 1;

  const data: { range: string; values: string[][] }[] = [];

  if (changes.status) {
    data.push({ range: `${FIRMS_SHEET}!E${sheetRow}`, values: [[changes.status]] });
    row[FIRM_STATUS_COL] = changes.status;
  }

  if (changes.followUp !== undefined) {
    data.push({ range: `${FIRMS_SHEET}!F${sheetRow}`, values: [[changes.followUp]] });
    row[FIRM_FOLLOWUP_COL] = changes.followUp;
  }

  const note = changes.note?.trim();
  const { editNote, deleteNote } = changes;

  if (note || editNote || deleteNote) {
    const existing = parseNotes(row[FIRM_NOTES_COL] || '');
    let next: LeadNote[];

    if (note) {
      const date = changes.today || new Date().toISOString().slice(0, 10);
      next = [{ date, ...(changes.time ? { time: changes.time } : {}), text: note }, ...existing];
    } else {
      // Editarea și ștergerea merg pe poziție, dar poziția singură minte dacă
      // altcineva a adăugat o notă între citire și click. Textul e martorul.
      const ref = (editNote || deleteNote) as NoteRef;
      const target = existing[ref.index];
      if (!target || target.text !== ref.expected) {
        throw new Error('Nota s-a schimbat între timp. Reîmprospătează pagina și încearcă din nou.');
      }
      const text = editNote?.text.trim();
      next = [...existing];
      // Editare care golește nota = ștergere. Altfel ar rămâne o dată fără text.
      if (editNote && text) next[ref.index] = { ...target, text };
      else next.splice(ref.index, 1);
    }

    const serialized = serializeNotes(next);
    data.push({ range: `${FIRMS_SHEET}!G${sheetRow}`, values: [[serialized]] });
    row[FIRM_NOTES_COL] = serialized;
  }

  if (data.length) {
    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    await withRetry(
      () =>
        sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data },
        }),
      'update CRM firmă',
    );
  }

  return readFirmRow(row);
}

// ── Todo: sarcinile de mână ale zilei, pentru /admin/azi ────────────────────
// Tot ce se poate deduce din Sheet (cereri de calificat, „revin" scadente,
// follow-up-uri pe firme, revendicări de verificat) se calculează în
// lib/daily-agenda.ts și NU se stochează. Aici stau doar sarcinile care nu
// rezultă din date: „trimite factura", „follow-up Voltech pe abonament".

const TODO_SHEET = 'Todo';
const TODO_HEADER = ['Timestamp', 'Text', 'Scadent', 'Făcut la', 'Legat de'];
const TODO_TEXT_COL = 1; // B
const TODO_DUE_COL = 2; // C
const TODO_DONE_COL = 3; // D

export interface TodoItem {
  /** ISO — cheia rândului, ca la Leads și CRM Firme. */
  timestamp: string;
  text: string;
  /** YYYY-MM-DD — ziua în care trebuie făcută. */
  due: string;
  /** ISO când a fost bifată. Gol = deschisă. */
  doneAt: string;
  /** Opțional: un link (admin, firmă, cerere) de deschis lângă sarcină. */
  link: string;
}

function readTodoRow(r: string[]): TodoItem {
  return {
    timestamp: r[0] || '',
    text: r[TODO_TEXT_COL] || '',
    due: r[TODO_DUE_COL] || '',
    doneAt: r[TODO_DONE_COL] || '',
    link: r[4] || '',
  };
}

export async function getTodos(): Promise<TodoItem[]> {
  let rows: string[][];
  try {
    rows = await readRows(TODO_SHEET);
  } catch {
    // Tabul nu există încă (prima sarcină îl creează).
    return [];
  }
  return rows
    .filter((r) => Number.isFinite(Date.parse(r[0] || '')))
    .map(readTodoRow);
}

export async function addTodo(todo: { text: string; due: string; link?: string }): Promise<TodoItem> {
  const timestamp = new Date().toISOString();
  const values = [timestamp, todo.text, todo.due, '', todo.link || ''];
  try {
    await appendRow(TODO_SHEET, values);
  } catch {
    // Tabul „Todo" nu există încă — îl creăm cu header și reîncercăm o dată.
    await createSheetTab(TODO_SHEET);
    await appendRow(TODO_SHEET, TODO_HEADER);
    await appendRow(TODO_SHEET, values);
  }
  return readTodoRow(values);
}

export async function updateTodo(
  timestamp: string,
  changes: { done?: boolean; due?: string; text?: string },
): Promise<TodoItem> {
  const rows = await readRowsFresh(TODO_SHEET);
  const index = findUniqueRow(rows, (r) => r[0] === timestamp, TODO_SHEET);
  if (index === -1) throw new Error('Sarcina nu există în tabul Todo.');
  const row = rows[index];
  const sheetRow = index + 1;
  const data: { range: string; values: string[][] }[] = [];

  if (changes.done !== undefined) {
    const doneAt = changes.done ? new Date().toISOString() : '';
    data.push({ range: `${TODO_SHEET}!D${sheetRow}`, values: [[doneAt]] });
    row[TODO_DONE_COL] = doneAt;
  }
  if (changes.due !== undefined) {
    data.push({ range: `${TODO_SHEET}!C${sheetRow}`, values: [[changes.due]] });
    row[TODO_DUE_COL] = changes.due;
  }
  if (changes.text !== undefined) {
    data.push({ range: `${TODO_SHEET}!B${sheetRow}`, values: [[changes.text]] });
    row[TODO_TEXT_COL] = changes.text;
  }

  if (data.length) {
    const sheets = google.sheets({ version: 'v4', auth: getAuth() });
    await withRetry(
      () =>
        sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: SPREADSHEET_ID,
          requestBody: { valueInputOption: 'RAW', data },
        }),
      'update Todo',
    );
  }
  return readTodoRow(row);
}
