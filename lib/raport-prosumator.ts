// Raportul de prosumator (8 dec 2026): cererile, locurile gratuite și tokenul
// cu care omul își încarcă factura. Tabelul e în db/migrations/026.
//
// Tokenul e ca la pozele cererilor (lib/lead-photos): semnat cu PORTAL_SECRET,
// cu prefix propriu, ca să nu poată fi rejucat în altă parte. Ține 60 de zile,
// fiindcă linkul din emailul de confirmare e a doua șansă pentru cine nu avea
// factura la îndemână când a completat formularul.

import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import { del, get, head } from '@vercel/blob';
import { db } from './db';
import { safeEqual } from './portal-auth';
import { LOCURI_GRATUITE, type TipFisier } from './raport-prosumator-shared';

export * from './raport-prosumator-shared';

export type RaportStatus = 'loc' | 'asteptare' | 'trimis' | 'renuntat';

export interface RaportFisier {
  tip: TipFisier;
  pathname: string;
  nume: string;
  size: number;
  contentType: string;
  la: string;
}

export interface Raport {
  id: string;
  email: string;
  status: RaportStatus;
  putereKw: number | null;
  judet: string;
  localitate: string;
  montat: string;
  costLei: number | null;
  firma: string;
  fisiere: RaportFisier[];
  sursa: string;
  nota: string;
  raportTrimisLa: string | null;
  fisiereSterseLa: string | null;
  creatLa: string;
}

type Row = Record<string, unknown>;

function iso(v: unknown): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function toRaport(r: Row): Raport {
  return {
    id: String(r.id),
    email: String(r.email),
    status: r.status as RaportStatus,
    putereKw: r.putere_kw == null ? null : Number(r.putere_kw),
    judet: String(r.judet ?? ''),
    localitate: String(r.localitate ?? ''),
    montat: String(r.montat ?? ''),
    costLei: r.cost_lei == null ? null : Number(r.cost_lei),
    firma: String(r.firma ?? ''),
    fisiere: (r.fisiere as RaportFisier[]) ?? [],
    sursa: String(r.sursa ?? ''),
    nota: String(r.nota ?? ''),
    raportTrimisLa: iso(r.raport_trimis_la),
    fisiereSterseLa: iso(r.fisiere_sterse_la),
    creatLa: iso(r.creat_la) ?? '',
  };
}

// ── Token ──────────────────────────────────────────────────────────────────

const TOKEN_TTL_MS = 60 * 24 * 60 * 60 * 1000;

function secret(): string {
  const value = process.env.PORTAL_SECRET;
  if (!value) throw new Error('PORTAL_SECRET lipsește: nu pot semna tokenul raportului.');
  return value;
}

function sign(id: string, exp: number): string {
  return createHmac('sha256', secret()).update(`raport-prosumator:${id}:${exp}`).digest('hex');
}

export function createRaportToken(id: string): string {
  const exp = Date.now() + TOKEN_TTL_MS;
  return `${exp}.${sign(id, exp)}`;
}

export function verifyRaportToken(token: string, id: string): boolean {
  if (!token || !id) return false;
  const dot = token.indexOf('.');
  if (dot === -1) return false;
  const exp = Number(token.slice(0, dot));
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return safeEqual(token.slice(dot + 1), sign(id, exp));
}

// ── Locuri ─────────────────────────────────────────────────────────────────

/** Locurile ocupate: cele rezervate și rapoartele deja trimise. */
export async function locuriRamase(): Promise<number> {
  const rows = await db()`SELECT count(*)::int AS n FROM rapoarte_prosumator WHERE status IN ('loc', 'trimis')`;
  return Math.max(0, LOCURI_GRATUITE - Number(rows[0]?.n ?? 0));
}

/**
 * Cererea nouă. Locul se decide în aceeași comandă cu inserarea, ca două cereri
 * venite deodată să nu ia amândouă ultimul loc. Același email a doua oară nu
 * mai ia un loc și nu schimbă nimic din cerere: întoarce rândul existent, iar
 * ruta retrimite linkul pe email. `retrimiteLinkul` e adevărat cel mult o dată
 * pe oră (altfel formularul ar putea umple căsuța cuiva).
 */
export async function creeazaRaport(data: {
  email: string;
  putereKw: number | null;
  judet: string;
  localitate: string;
  sursa: string;
}): Promise<{ raport: Raport; nou: boolean; retrimiteLinkul: boolean }> {
  const id = randomBytes(9).toString('base64url');
  const rows = await db()`
    INSERT INTO rapoarte_prosumator (id, email, status, putere_kw, judet, localitate, sursa)
    VALUES (
      ${id},
      ${data.email},
      CASE WHEN (SELECT count(*) FROM rapoarte_prosumator WHERE status IN ('loc', 'trimis')) < ${LOCURI_GRATUITE}
        THEN 'loc' ELSE 'asteptare' END,
      ${data.putereKw},
      ${data.judet},
      ${data.localitate},
      ${data.sursa}
    )
    ON CONFLICT (email) DO NOTHING
    RETURNING *`;
  if (rows[0]) return { raport: toRaport(rows[0]), nou: true, retrimiteLinkul: false };
  const atinse = await db()`
    UPDATE rapoarte_prosumator SET actualizat_la = now()
    WHERE email = ${data.email} AND actualizat_la < now() - interval '1 hour'
    RETURNING *`;
  if (atinse[0]) return { raport: toRaport(atinse[0]), nou: false, retrimiteLinkul: true };
  const existente = await db()`SELECT * FROM rapoarte_prosumator WHERE email = ${data.email}`;
  return { raport: toRaport(existente[0]), nou: false, retrimiteLinkul: false };
}

export async function getRaport(id: string): Promise<Raport | null> {
  const rows = await db()`SELECT * FROM rapoarte_prosumator WHERE id = ${id}`;
  return rows[0] ? toRaport(rows[0]) : null;
}

export async function listaRapoarte(): Promise<Raport[]> {
  const rows = await db()`SELECT * FROM rapoarte_prosumator ORDER BY creat_la DESC`;
  return rows.map(toRaport);
}

/** Adaugă un fișier în evidență; același pathname a doua oară nu se dublează. */
export async function adaugaFisier(id: string, fisier: RaportFisier): Promise<Raport | null> {
  const rows = await db()`
    UPDATE rapoarte_prosumator
    SET fisiere = fisiere || ${JSON.stringify([fisier])}::jsonb, actualizat_la = now()
    WHERE id = ${id}
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(fisiere) f WHERE f->>'pathname' = ${fisier.pathname})
    RETURNING *`;
  if (rows[0]) return toRaport(rows[0]);
  return getRaport(id);
}

export async function salveazaDetalii(
  id: string,
  d: { montat: string; costLei: number | null; firma: string },
): Promise<void> {
  await db()`
    UPDATE rapoarte_prosumator
    SET montat = ${d.montat}, cost_lei = ${d.costLei}, firma = ${d.firma}, actualizat_la = now()
    WHERE id = ${id}`;
}

export async function seteazaStatus(id: string, status: RaportStatus): Promise<void> {
  if (status === 'trimis') {
    await db()`UPDATE rapoarte_prosumator SET status = 'trimis', raport_trimis_la = COALESCE(raport_trimis_la, now()), actualizat_la = now() WHERE id = ${id}`;
  } else {
    await db()`UPDATE rapoarte_prosumator SET status = ${status}, actualizat_la = now() WHERE id = ${id}`;
  }
}

// ── Blob ───────────────────────────────────────────────────────────────────

/** Ca în lib/lead-photos: OIDC pe Vercel, tokenul din .env.local în dev. */
function blobAuth() {
  return process.env.VERCEL ? {} : { token: process.env.BLOB_READ_WRITE_TOKEN };
}

export async function headRaportFisier(pathname: string) {
  return head(pathname, blobAuth());
}

export async function readRaportFisier(pathname: string) {
  const result = await get(pathname, { access: 'private', ...blobAuth() });
  if (!result || result.statusCode !== 200) return null;
  return result;
}

/**
 * Promisiunea de pe pagină: factura și capturile se șterg la 30 de zile după
 * ce trimitem raportul. Cererile rămase fără raport (omul n-a mai încărcat tot,
 * sau a renunțat) se curăță la 60 de zile de la trimitere.
 */
export async function stergeFisiereVechi(): Promise<{ rapoarte: number; fisiere: number }> {
  const rows = await db()`
    SELECT * FROM rapoarte_prosumator
    WHERE fisiere_sterse_la IS NULL
      AND jsonb_array_length(fisiere) > 0
      AND (
        (raport_trimis_la IS NOT NULL AND raport_trimis_la < now() - interval '30 days')
        OR (raport_trimis_la IS NULL AND creat_la < now() - interval '60 days')
      )`;
  let fisiere = 0;
  for (const row of rows) {
    const r = toRaport(row);
    const paths = r.fisiere.map((f) => f.pathname);
    if (paths.length) {
      await del(paths, blobAuth());
      fisiere += paths.length;
    }
    await db()`UPDATE rapoarte_prosumator SET fisiere_sterse_la = now(), actualizat_la = now() WHERE id = ${r.id}`;
  }
  return { rapoarte: rows.length, fisiere };
}
