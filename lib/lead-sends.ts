// Unde a plecat fiecare cerere: un rând pe email trimis unei firme (alerta la
// creare, retrimiterea din „Încă vreau oferte”, rezumatul de luni). Până pe 23 oct
// 2026 se știa doar că alertele plecaseră (coloana AF), nu la cine; din jurnalul
// ăsta vine „Trimisă la N firme” din contul clientului.
//
// Din 27 oct fiecare email are și codul pixelului de deschidere (lib/email.ts,
// openPixel), iar app/api/e/[token] scrie pe rând când a fost deschis.
//
// Scrierea nu are voie să oprească trimiterea: o eroare de bază se înghite.

import 'server-only';
import { db } from './db';

export type LeadSendKind = 'creare' | 'retrimitere' | 'rezumat' | 'deblocare';

/** Adresa firmei, cu codul pixelului din emailul ei dacă emailul îl are. */
export type LeadSend = string | { email: string; openToken?: string };

/**
 * Emailurile plecate dintr-o trimitere în paralel (`Promise.allSettled` pe
 * `recipients`), cu codul pixelului fiecăruia.
 */
export function sentFrom(
  recipients: string[],
  results: PromiseSettledResult<{ ok: boolean; openToken?: string }>[],
): LeadSend[] {
  return recipients.flatMap((email, i) => {
    const r = results[i];
    return r?.status === 'fulfilled' && r.value.ok ? [{ email, openToken: r.value.openToken }] : [];
  });
}

export async function logLeadSends(
  leadId: string,
  sends: LeadSend[],
  kind: LeadSendKind,
  firmName?: string,
): Promise<void> {
  const byEmail = new Map<string, string | null>();
  for (const s of sends) {
    const email = (typeof s === 'string' ? s : s.email).trim().toLowerCase();
    if (email && !byEmail.has(email)) byEmail.set(email, typeof s === 'string' ? null : (s.openToken ?? null));
  }
  if (!byEmail.size) return;
  try {
    await db()`
      INSERT INTO lead_sends (lead_id, firm_email, firm_name, kind, open_token)
      SELECT ${leadId}, e, ${firmName ?? null}, ${kind}, t
      FROM unnest(${[...byEmail.keys()]}::text[], ${[...byEmail.values()]}::text[]) AS s(e, t)
    `;
  } catch (err) {
    console.error('[lead-sends]', err);
  }
}

/** Codul are forma din lib/email.ts (newOpenToken); orice altceva nu ajunge la bază. */
export function isOpenToken(s: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(s);
}

/** Pixelul s-a încărcat: prima deschidere rămâne, restul doar se numără. */
export async function recordEmailOpen(token: string, userAgent: string | null): Promise<void> {
  await db()`
    UPDATE lead_sends SET
      opened_at = coalesce(opened_at, now()),
      last_opened_at = now(),
      opens = opens + 1,
      opened_ua = coalesce(opened_ua, ${userAgent ? userAgent.slice(0, 300) : null})
    WHERE open_token = ${token}
  `;
}

/**
 * Cine a încărcat imaginea, din browserul primei deschideri. Proxy-ul Apple Mail
 * („Mail Privacy Protection”) cere imaginile cu un browser gol, doar
 * „Mozilla/5.0”, și o face singur la primirea emailului, deci acolo deschiderea
 * poate să nu fie a omului.
 */
export function openClientLabel(ua: string | null): { label: string; maybeAuto: boolean } {
  const s = (ua || '').trim();
  if (s === 'Mozilla/5.0') return { label: 'Apple Mail', maybeAuto: true };
  if (/GoogleImageProxy/i.test(s)) return { label: 'Gmail', maybeAuto: false };
  if (/YahooMailProxy/i.test(s)) return { label: 'Yahoo', maybeAuto: false };
  if (/Outlook|Microsoft Office/i.test(s)) return { label: 'Outlook', maybeAuto: false };
  if (/iPhone|iPad|Android|Mobile/i.test(s)) return { label: 'telefon', maybeAuto: false };
  return { label: s ? 'alt client' : 'necunoscut', maybeAuto: false };
}

/** De când au emailurile linkul care se numără; cele de dinainte n-au cum să aibă click. */
export const EMAIL_CLICKS_SINCE = '2026-12-21T17:30:00.000Z';

/** Unde poate duce linkul din email. Orice altceva cade pe /cereri, ca linkul nostru să nu trimită pe alt site. */
export function emailClickTarget(la: string | null): string {
  const base = 'https://x.invalid';
  try {
    const url = new URL(la || '/cereri', base);
    if (url.origin === base && (url.pathname === '/cereri' || url.pathname === '/portal')) {
      return `${url.pathname}${url.search}`;
    }
  } catch {
    // adresă stricată
  }
  return '/cereri';
}

/** Scannere de linkuri și previzualizări, care nu sunt firma. */
const LINK_BOTS = /bot|crawl|spider|preview|whatsapp|facebookexternalhit|scan|proofpoint|mimecast|barracuda|headless|curl|wget|python|okhttp|go-http/i;

/**
 * Click pe linkul din email: primul rămâne, restul se numără. Cu cererea în link
 * (rezumatul de luni) se marchează doar rândul ei, fără ea toate cererile din email.
 */
export async function recordEmailClick(token: string, leadId: string | null, userAgent: string | null): Promise<void> {
  if (!userAgent || LINK_BOTS.test(userAgent)) return;
  await db()`
    UPDATE lead_sends SET
      clicked_at = coalesce(clicked_at, now()),
      last_clicked_at = now(),
      clicks = clicks + 1
    WHERE open_token = ${token} AND (${leadId}::text IS NULL OR lead_id = ${leadId})
  `;
}

/**
 * Cât de sigur e că un om a deschis emailul (21 dec 2026):
 * - `apasat`: a apăsat pe linkul spre cerere;
 * - `deschis`: imaginea s-a încărcat la peste un minut de la trimitere, sau din nou mai târziu;
 * - `poate`: Apple Mail (încarcă singur) sau în primul minut, când o poate cere și serverul de email;
 * - `nedeschis`: imaginea nu s-a cerut; unele programe o blochează, deci nu e o dovadă;
 * - `fara-pixel`: trimis înainte ca emailurile să aibă imaginea.
 */
export type OpenState = 'apasat' | 'deschis' | 'poate' | 'nedeschis' | 'fara-pixel';

export const OPEN_STATE_RANK: Record<OpenState, number> = {
  apasat: 4,
  deschis: 3,
  poate: 2,
  nedeschis: 1,
  'fara-pixel': 0,
};

const AUTO_OPEN_MS = 60_000;
/** Un click în primele secunde e al filtrului antispam, care încearcă linkurile la primire. */
const AUTO_CLICK_MS = 15_000;

export interface EmailSignals {
  tracked: boolean;
  sentAt: string;
  openedAt: string | null;
  lastOpenedAt: string | null;
  openedUa: string | null;
  clickedAt: string | null;
  lastClickedAt: string | null;
}

/** Ora click-ului firmei, fără cele automate de la primire. */
export function realClickAt(r: Pick<EmailSignals, 'sentAt' | 'clickedAt' | 'lastClickedAt'>): string | null {
  const real = (at: string | null) => (at && Date.parse(at) - Date.parse(r.sentAt) > AUTO_CLICK_MS ? at : null);
  return real(r.clickedAt) ?? real(r.lastClickedAt);
}

export function openState(r: EmailSignals): OpenState {
  if (!r.tracked) return 'fara-pixel';
  if (realClickAt(r)) return 'apasat';
  if (!r.openedAt) return 'nedeschis';
  if (openClientLabel(r.openedUa).maybeAuto) return 'poate';
  return Date.parse(r.lastOpenedAt ?? r.openedAt) - Date.parse(r.sentAt) > AUTO_OPEN_MS ? 'deschis' : 'poate';
}
