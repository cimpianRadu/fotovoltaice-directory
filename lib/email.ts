// Lightweight Resend wrapper — uses the REST API directly so we don't need
// an extra dependency. Fails open: if RESEND_API_KEY is not set, sendEmail
// becomes a no-op so form submissions still succeed in environments where
// email isn't configured (local dev, preview deploys without secrets).

import {
  cerereAgeLabel,
  getFinancingShort,
  getFinancingTone,
  getFirmSourceLabel,
  slugifyCity,
  type FinancingTone,
} from './utils-shared';
import { CLAIM_REMINDER_MAX } from './sheets-shared';
import { randomBytes } from 'node:crypto';
import { unsubscribeHeaders, unsubscribePageUrl } from './firm-unsubscribe-token';
import { isUnsubscribed } from './firm-unsubscribe';
import type { Noutate } from './noutati';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

// Clienții de email ignoră clasele CSS, deci tonurile de finanțare se scriu inline.
const FINANCING_EMAIL_COLOR: Record<FinancingTone, string> = {
  ready: '#047857',
  credit: '#0369a1',
  program: '#b45309',
  unknown: '#6b7280',
};

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  replyTo?: string;
  /** Antete în plus, ex. List-Unsubscribe (lib/firm-unsubscribe-token). */
  headers?: Record<string, string>;
  /** Codurile de acces: pleacă și în timpul pauzei de emailuri (vezi emailsPaused). */
  essential?: boolean;
}

/**
 * Pauză de emailuri (20 nov 2026, cota Resend gratuită de 100/zi depășită):
 * cât timp acum < EMAIL_PAUSE_UNTIL (ISO, în Vercel), pleacă doar emailurile
 * `essential` (codurile de acces în portal și în contul clientului). Restul
 * întorc ok:false și NU se retrimit singure după. Fără variabilă = fără pauză.
 */
export function emailsPaused(now = Date.now()): boolean {
  const until = Date.parse(process.env.EMAIL_PAUSE_UNTIL || '');
  return Number.isFinite(until) && now < until;
}

export async function sendEmail(opts: SendEmailOptions): Promise<{ ok: boolean; reason?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    return { ok: false, reason: 'RESEND_API_KEY not set' };
  }

  if (!opts.essential && emailsPaused()) {
    console.warn('[email] pauză, netrimis:', opts.subject, '→', opts.to);
    return { ok: false, reason: 'pauza-emailuri' };
  }

  const from = opts.from || process.env.RESEND_FROM || 'Instalatori Fotovoltaice <onboarding@resend.dev>';

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(opts.to) ? opts.to : [opts.to],
        subject: opts.subject,
        html: opts.html,
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        ...(opts.headers ? { headers: opts.headers } : {}),
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, reason: `Resend ${res.status}: ${text}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'unknown error' };
  }
}

/**
 * Codul pixelului de deschidere (27 oct 2026), doar în emailurile cu cereri
 * către firme: alerta pe județ și rezumatul de luni. Apelantul îl salvează în
 * lead_sends (lib/lead-sends), iar app/api/e/[token] notează deschiderea.
 * Emailurile către clienți nu-l au.
 */
export function newOpenToken(): string {
  return randomBytes(16).toString('base64url');
}

function openPixel(token: string): string {
  return `<img src="${PORTAL_BASE_URL}/api/e/${token}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
}

/**
 * Linkul dintr-un email cu cereri, numărat (21 dec 2026): trece prin
 * app/api/e/[token]/click, care duce firma la `path`. Fără cod (previzualizarea
 * din /admin) merge direct. Doar /cereri și /portal, vezi emailClickTarget.
 */
function trackedHref(path: string, token?: string): string {
  return token ? `${PORTAL_BASE_URL}/api/e/${token}/click?la=${encodeURIComponent(path)}` : `${PORTAL_BASE_URL}${path}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ListingNotificationData {
  numeFirma: string;
  cui: string;
  numeContact: string;
  functie?: string;
  email: string;
  telefon: string;
  judet: string;
  website?: string;
  specializare: string;
  descriere?: string;
  anreFirmName?: string;
  anreCerts?: string;
  anreStatus?: string;
  attribution?: { canal: string; campanie: string; paginaIntrare: string };
  cumAflat?: string;
  interesPremium?: boolean;
}

function segmentBadge(segment: string): string {
  const rez = segment === 'rezidential';
  const ambele = segment === 'ambele';
  const label = rez ? 'Rezidențial' : ambele ? 'Ambele' : 'Comercial';
  const bg = rez ? '#ecfdf5' : ambele ? '#eff6ff' : '#fffbeb';
  const fg = rez ? '#047857' : ambele ? '#1d4ed8' : '#92400e';
  return `<span style="display:inline-block;padding:1px 8px;border-radius:9999px;background:${bg};color:${fg};font-size:11px;font-weight:600">${label}</span>`;
}

interface DigestLead {
  timestamp: string;
  numeCompanie: string;
  numeContact: string;
  email: string;
  telefon: string;
  tipProiect: string;
  judet: string;
  putere: string;
  segment: string;
  /** Slug-ul rutei de finanțare; gol pe cererile dinainte de 29 iul 2026. */
  finantare: string;
}

interface DigestListing {
  timestamp: string;
  numeFirma: string;
  cui: string;
  numeContact: string;
  email: string;
  telefon: string;
  judet: string;
  specializare: string;
  anreStatus: string;
  segment: string;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function countBySegment(items: { segment: string }[]): string {
  const rez = items.filter((i) => i.segment === 'rezidential').length;
  const com = items.filter((i) => i.segment !== 'rezidential').length;
  return `${rez} rezidențial / ${com} comercial`;
}

export async function sendSubmissionsDigest(
  leads: DigestLead[],
  listings: DigestListing[],
  lookbackHours: number
): Promise<{ ok: boolean; reason?: string }> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';
  const days = Math.round(lookbackHours / 24);

  const leadCards = leads
    .map(
      (l) => `<div style="padding:12px 0;border-bottom:1px solid #f1f5f9">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
          <strong style="font-size:14px;color:#111827">${escapeHtml(l.numeContact)}${l.numeCompanie ? ` · ${escapeHtml(l.numeCompanie)}` : ''}</strong>
          ${segmentBadge(l.segment)}
        </div>
        <div style="font-size:13px;color:#374151;margin-top:3px">${escapeHtml(l.tipProiect)} · ${escapeHtml(l.judet)}${l.putere ? ` · ${escapeHtml(l.putere)} kW` : ''}</div>
        ${l.finantare ? `<div style="font-size:12px;margin-top:3px;color:${FINANCING_EMAIL_COLOR[getFinancingTone(l.finantare)]}">${escapeHtml(getFinancingShort(l.finantare))}</div>` : ''}
        <div style="font-size:12px;color:#6b7280;margin-top:3px">
          <a href="mailto:${escapeHtml(l.email)}" style="color:#2563eb">${escapeHtml(l.email)}</a> ·
          <a href="tel:${escapeHtml(l.telefon.replace(/\s/g, ''))}" style="color:#2563eb">${escapeHtml(l.telefon)}</a> ·
          ${escapeHtml(fmtDate(l.timestamp))}
        </div>
      </div>`
    )
    .join('');

  const listingCards = listings
    .map((c) => {
      const anre =
        c.anreStatus === 'verified-pv'
          ? '<span style="color:#15803d;font-weight:600">✓ ANRE PV</span>'
          : c.anreStatus === 'found-no-pv-cert'
            ? '<span style="color:#b45309;font-weight:600">⚠ ANRE fără PV</span>'
            : '<span style="color:#6b7280">ⓘ Negăsit ANRE</span>';
      return `<div style="padding:12px 0;border-bottom:1px solid #f1f5f9">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
          <strong style="font-size:14px;color:#111827">${escapeHtml(c.numeFirma)}</strong>
          ${segmentBadge(c.segment)}
        </div>
        <div style="font-size:13px;color:#374151;margin-top:3px">${escapeHtml(c.cui)} · ${escapeHtml(c.judet)} · ${escapeHtml(c.specializare)} · ${anre}</div>
        <div style="font-size:12px;color:#6b7280;margin-top:3px">
          ${escapeHtml(c.numeContact)} ·
          <a href="mailto:${escapeHtml(c.email)}" style="color:#2563eb">${escapeHtml(c.email)}</a> ·
          <a href="tel:${escapeHtml(c.telefon.replace(/\s/g, ''))}" style="color:#2563eb">${escapeHtml(c.telefon)}</a> ·
          ${escapeHtml(fmtDate(c.timestamp))}
        </div>
      </div>`;
    })
    .join('');

  const section = (title: string, count: number, breakdown: string, cards: string) =>
    `<div style="padding:18px 24px;border-top:1px solid #e5e7eb">
      <div style="font-size:12px;color:#6b7280;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">${title} · ${count}</div>
      ${count > 0 ? `<div style="font-size:12px;color:#9ca3af;margin-top:2px">${breakdown}</div>${cards}` : '<div style="font-size:13px;color:#9ca3af;margin-top:6px">Nimic nou.</div>'}
    </div>`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Rezumat submisii · ultimele ${days} zile</div>
      <h1 style="margin:6px 0 0;font-size:20px;color:#111827">${leads.length} leads · ${listings.length} listări</h1>
    </div>
    ${section('Leads (Cere ofertă)', leads.length, countBySegment(leads), leadCards)}
    ${section('Listări firme', listings.length, countBySegment(listings), listingCards)}
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Sursă: Google Sheets „Leads" + „Listări". Digest automat la 2 zile.
    </div>
  </div>
</body>
</html>`;

  return sendEmail({
    to,
    subject: `Submisii noi: ${leads.length} leads · ${listings.length} listări (ultimele ${days} zile)`,
    html,
  });
}

interface ClaimNotificationData {
  claim: {
    numeFirma: string;
    numeContact: string;
    telefon: string;
    email?: string;
    /** Canalul sesiunii + ce a răspuns firma la „cum ai aflat", ambele opționale. */
    attribution?: { canal: string; campanie: string; paginaIntrare: string };
    cumAflat?: string;
  };
  lead: {
    numeCompanie: string;
    numeContact: string;
    email: string;
    telefon: string;
    tipProiectLabel: string;
    judet: string;
    putere: string;
    suprafata: string;
    segment: string;
    timestamp: string;
    acoperisLabel: string;
    fazareLabel: string;
    consumLunar: string;
    finantareLabel: string;
    bransamentLabel: string;
    /** Banda de buget; gol pe cererile dinainte de 16 sept 2026 sau la „nu știu". */
    bugetLabel?: string;
    /** Ce vrea să rezolve (pasul 5); gol pe cererile vechi. */
    scopLabel?: string;
  };
  claimCount: number; // inclusiv revendicarea curentă
  maxClaims: number;
  /** Are cont în portal, deci nu o mai sunăm: doar aprobăm (15 sept 2026). */
  firmHasPortalAccount?: boolean;
}

// Notificare imediată, doar la prima revendicare a unei firme noi (informativ:
// din 16 dec 2026 datele se deblochează singure, fără apel). Revendicările firmelor
// deja confirmate (92 din 108 în oct–nov 2026) nu cer nimic și intră în
// rezumatul de seară (`sendClaimsDailyDigest`), ca să nu ardă cota Resend.
export async function sendClaimNotification(data: ClaimNotificationData): Promise<void> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';
  const { claim, lead, claimCount, maxClaims, firmHasPortalAccount } = data;
  const full = claimCount >= maxClaims;

  // Prima linie din email: firmă nouă, datele s-au deblocat singure (din 16
  // dec 2026 nu mai sunăm firmele noi).
  const actionLine = `<div style="margin:0 0 14px;padding:9px 12px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;font-size:13px;color:#065f46"><strong>Firmă nouă: prima ei revendicare${firmHasPortalAccount ? ' (are cont)' : ''}.</strong> A bifat termenii și grila, iar datele clientului s-au deblocat automat. Nu e nimic de aprobat.</div>`;

  const row = (label: string, value: string) =>
    `<tr><td style="padding:5px 12px 5px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:5px 0;font-size:14px;color:#111827">${value}</td></tr>`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Lead revendicat · ${claimCount}/${maxClaims}${full ? ' · COMPLET' : ''}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${escapeHtml(lead.tipProiectLabel)} · ${escapeHtml(lead.judet)}</h1>
    </div>
    <div style="padding:20px 24px">
      ${actionLine}
      <div style="font-size:12px;color:#6b7280;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;margin-bottom:6px">Firma care revendică</div>
      <table style="border-collapse:collapse;width:100%">
        ${row('Firmă', escapeHtml(claim.numeFirma))}
        ${row('Contact', escapeHtml(claim.numeContact))}
        ${row('Telefon', `<a href="tel:${escapeHtml(claim.telefon.replace(/\s/g, ''))}" style="color:#2563eb">${escapeHtml(claim.telefon)}</a>`)}
        ${claim.email ? row('Email (portal)', `<a href="mailto:${escapeHtml(claim.email)}" style="color:#2563eb">${escapeHtml(claim.email)}</a>`) : ''}
        ${claim.attribution?.canal ? row('Canal', escapeHtml([claim.attribution.canal, claim.attribution.campanie].filter(Boolean).join(' · ')) + (claim.attribution.paginaIntrare ? ` <span style="color:#6b7280">(intrat pe ${escapeHtml(claim.attribution.paginaIntrare)})</span>` : '')) : ''}
        ${claim.cumAflat ? row('Cum a aflat', escapeHtml(getFirmSourceLabel(claim.cumAflat))) : ''}
      </table>
      <div style="font-size:12px;color:#6b7280;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;margin:18px 0 6px">Lead-ul (datele clientului)</div>
      <table style="border-collapse:collapse;width:100%">
        ${row('Client', escapeHtml(lead.numeContact) + (lead.numeCompanie ? ` · ${escapeHtml(lead.numeCompanie)}` : ''))}
        ${row('Email', `<a href="mailto:${escapeHtml(lead.email)}" style="color:#2563eb">${escapeHtml(lead.email)}</a>`)}
        ${row('Telefon', `<a href="tel:${escapeHtml(lead.telefon.replace(/\s/g, ''))}" style="color:#2563eb">${escapeHtml(lead.telefon)}</a>`)}
        ${row('Proiect', `${escapeHtml(lead.tipProiectLabel)} · ${escapeHtml(lead.judet)}${lead.putere ? ` · ${escapeHtml(lead.putere)} kW` : ''}${lead.suprafata ? ` · ${escapeHtml(lead.suprafata)} mp` : ''}`)}
        ${lead.acoperisLabel ? row('Acoperiș', escapeHtml(lead.acoperisLabel)) : ''}
        ${lead.fazareLabel ? row('Alimentare', escapeHtml(lead.fazareLabel)) : ''}
        ${lead.consumLunar ? row('Consum lunar', escapeHtml(lead.consumLunar)) : ''}
        ${lead.bransamentLabel ? row('Branșament', escapeHtml(lead.bransamentLabel)) : ''}
        ${lead.finantareLabel ? row('Finanțare', `<strong>${escapeHtml(lead.finantareLabel)}</strong>`) : ''}
        ${lead.bugetLabel ? row('Buget orientativ', `<strong>${escapeHtml(lead.bugetLabel)}</strong>`) : ''}
        ${lead.scopLabel ? row('Vrea să rezolve', `<strong>${escapeHtml(lead.scopLabel)}</strong>`) : ''}
        ${row('Segment', escapeHtml(lead.segment))}
        ${row('Depus', escapeHtml(fmtDate(lead.timestamp)))}
      </table>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Salvat în tabul „Revendicări".${full ? ' Cererea e acum marcată Complet pe /cereri.' : ''}
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to,
    subject: `Lead revendicat (${claimCount}/${maxClaims}): ${lead.tipProiectLabel} · ${lead.judet} — ${claim.numeFirma}`,
    html,
  });

  if (!result.ok) {
    console.warn('[email] Claim notification not sent:', result.reason);
  }
}

export async function sendListingNotification(data: ListingNotificationData): Promise<void> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';

  const anreLine =
    data.anreStatus === 'verified-pv'
      ? `<span style="color:#15803d;font-weight:600">✓ Verificat ANRE</span> — ${escapeHtml(data.anreCerts || '')} (${escapeHtml(data.anreFirmName || '')})`
      : data.anreStatus === 'found-no-pv-cert'
        ? `<span style="color:#b45309;font-weight:600">⚠ În registru ANRE, fără atestat PV activ</span> — ${escapeHtml(data.anreFirmName || '')}`
        : `<span style="color:#6b7280">ⓘ Nu apare în registrul ANRE pentru județul ${escapeHtml(data.judet)}</span>`;

  const rows: [string, string][] = [
    ['Firmă', escapeHtml(data.numeFirma)],
    ['CUI', escapeHtml(data.cui)],
    ['Județ', escapeHtml(data.judet)],
    ['Activitate', escapeHtml(data.specializare)],
    ['Persoană contact', escapeHtml(data.numeContact) + (data.functie ? ` (${escapeHtml(data.functie)})` : '')],
    ['Email', `<a href="mailto:${escapeHtml(data.email)}">${escapeHtml(data.email)}</a>`],
    ['Telefon', `<a href="tel:${escapeHtml(data.telefon.replace(/\s/g, ''))}">${escapeHtml(data.telefon)}</a>`],
    ...(data.website ? [['Website', `<a href="${escapeHtml(data.website)}" target="_blank" rel="noopener">${escapeHtml(data.website)}</a>`] as [string, string]] : []),
    ['Status ANRE', anreLine],
    ...(data.attribution?.canal
      ? [['Canal', escapeHtml([data.attribution.canal, data.attribution.campanie].filter(Boolean).join(' · ')) + (data.attribution.paginaIntrare ? ` <span style="color:#6b7280">(intrat pe ${escapeHtml(data.attribution.paginaIntrare)})</span>` : '')] as [string, string]]
      : []),
    ...(data.cumAflat ? [['Cum a aflat', escapeHtml(getFirmSourceLabel(data.cumAflat))] as [string, string]] : []),
    ...(data.interesPremium
      ? [['Premium', '<span style="color:#1e3a5f;font-weight:600">★ A cerut oferta de Partener Premium</span>'] as [string, string]]
      : []),
  ];

  const tableRows = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:6px 0;font-size:14px;color:#111827">${value}</td></tr>`
    )
    .join('');

  const descriereBlock = data.descriere
    ? `<div style="margin-top:16px;padding:12px;background:#f9fafb;border-radius:8px;font-size:13px;color:#374151;white-space:pre-wrap">${escapeHtml(data.descriere)}</div>`
    : '';

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Cerere nouă de listare</div>
      <h1 style="margin:6px 0 0;font-size:20px;color:#111827">${escapeHtml(data.numeFirma)}</h1>
    </div>
    <div style="padding:20px 24px">
      <table style="border-collapse:collapse;width:100%">
        ${tableRows}
      </table>
      ${descriereBlock}
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Salvat în Google Sheet "Listări". Răspunde direct acestui email pentru a contacta firma.
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to,
    subject: `Listare nouă${data.interesPremium ? ' ★ PREMIUM' : ''}: ${data.numeFirma} (${data.judet})`,
    html,
    replyTo: data.email,
  });

  if (!result.ok) {
    console.warn('[email] Listing notification not sent:', result.reason);
  }
}

// ── Portal instalatori ──────────────────────────────────────────────────────

export const PORTAL_BASE_URL = 'https://instalatori-fotovoltaice.ro';

/**
 * Emailul de login: link de acces direct + cod de 6 cifre. Codul există pentru
 * clienții de email care rup linkurile (Yahoo pe mobil) — oricare din cele două
 * ajunge. Ambele expiră împreună, TTL-ul vine din portal-auth.
 */
export async function sendPortalLoginEmail(data: {
  to: string;
  code: string;
  verifyUrl: string;
  ttlMinutes: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Portal Instalatori</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">Codul tău de acces</h1>
    </div>
    <div style="padding:24px">
      <div style="text-align:center;margin-bottom:20px">
        <div style="display:inline-block;padding:12px 28px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;font-size:30px;font-weight:700;letter-spacing:0.35em;color:#111827">${escapeHtml(data.code)}</div>
      </div>
      <p style="font-size:14px;color:#374151;margin:0 0 16px;text-align:center">
        Introdu codul în pagina de login sau apasă butonul de mai jos.
      </p>
      <div style="text-align:center;margin-bottom:8px">
        <a href="${escapeHtml(data.verifyUrl)}" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Intră în portal</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Linkul și codul expiră în ${data.ttlMinutes} minute. Dacă nu ai cerut acest email, îl poți ignora.
    </div>
  </div>
</body>
</html>`;

  return sendEmail({
    to: data.to,
    subject: `Cod de acces Portal Instalatori: ${data.code}`,
    html,
    essential: true,
  });
}

/**
 * Rezumatul de seară către MINE (9 nov 2026): revendicările și renunțările din
 * ultimele 24 de ore, într-un singur email. Înainte fiecare pleca separat, iar
 * pe 9 nov ele singure au fost cam o șeptime din cota zilnică Resend (100/zi,
 * comună cu clinici-estetice și dentist-online). Prima revendicare a unei firme
 * neconfirmate pleacă în continuare și imediat (`sendClaimNotification`),
 * pentru că cere un apel; aici apare doar ca să fie lista întreagă.
 */
export interface ClaimsDigestClaim {
  at: string;
  numeFirma: string;
  leadId: string;
  leadSummary: string;
  /** Datele clientului s-au deblocat (firmă confirmată sau aprobată după apel). */
  approved: boolean;
}

export interface ClaimsDigestRelease {
  at: string;
  /** Când a revendicat, ca să se vadă cât a ținut-o. */
  claimedAt: string;
  numeFirma: string;
  leadId: string;
  leadSummary: string;
  motiv: string;
  /** Nicio altă firmă nu mai ține cererea: clientul a rămas fără firmă. */
  leadWithoutFirm: boolean;
}

function fmtHour(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' });
}

function fmtHeld(fromIso: string, toIso: string): string {
  const min = Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 60000);
  if (!Number.isFinite(min) || min < 0) return '';
  if (min < 60) return min <= 1 ? 'după un minut' : `după ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return h === 1 ? 'după o oră' : `după ${h} ore`;
  return `după ${Math.round(h / 24)} zile`;
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `o ${one}` : `${n} ${many}`;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function renderClaimsDailyDigest(data: {
  claims: ClaimsDigestClaim[];
  releases: ClaimsDigestRelease[];
}): { subject: string; html: string } {
  const { claims, releases } = data;
  const adminLink = (leadId: string) => `${PORTAL_BASE_URL}/admin/cereri/${encodeURIComponent(leadId)}`;

  // Pe firme, cu cele care renunță mult primele: tiparul „revendică și lasă
  // după câteva minute” se vede de aici, nu din lista lungă.
  const perFirm = new Map<string, { claims: number; releases: number }>();
  for (const c of claims) {
    const f = perFirm.get(c.numeFirma) ?? { claims: 0, releases: 0 };
    f.claims++;
    perFirm.set(c.numeFirma, f);
  }
  for (const r of releases) {
    const f = perFirm.get(r.numeFirma) ?? { claims: 0, releases: 0 };
    f.releases++;
    perFirm.set(r.numeFirma, f);
  }
  const firmRows = [...perFirm.entries()]
    .sort((a, b) => b[1].releases - a[1].releases || b[1].claims - a[1].claims)
    .map(
      ([firma, f]) => `<tr>
        <td style="padding:4px 12px 4px 0;font-size:13px;color:#111827">${escapeHtml(firma)}</td>
        <td style="padding:4px 12px 4px 0;font-size:13px;color:#374151;white-space:nowrap">${count(f.claims, 'revendicare', 'revendicări')}</td>
        <td style="padding:4px 0;font-size:13px;white-space:nowrap;color:${f.releases >= 2 ? '#b91c1c' : '#374151'}">${count(f.releases, 'renunțare', 'renunțări')}</td>
      </tr>`,
    )
    .join('');

  const claimCards = claims
    .map(
      (c) => `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9">
        <div style="font-size:14px;color:#111827"><span style="color:#6b7280">${fmtHour(c.at)}</span> · <strong>${escapeHtml(c.numeFirma)}</strong></div>
        <div style="font-size:13px;margin-top:2px"><a href="${adminLink(c.leadId)}" style="color:#2563eb">${escapeHtml(c.leadSummary)}</a></div>
        <div style="font-size:12px;margin-top:2px;color:${c.approved ? '#065f46' : '#92400e'}">${c.approved ? 'date deblocate' : 'date neaprobate'}</div>
      </div>`,
    )
    .join('');

  const releaseCards = releases
    .map(
      (r) => `<div style="padding:10px 0;border-bottom:1px solid #f1f5f9">
        <div style="font-size:14px;color:#111827"><span style="color:#6b7280">${fmtHour(r.at)}</span> · <strong>${escapeHtml(r.numeFirma)}</strong> <span style="color:#6b7280;font-size:12px">${fmtHeld(r.claimedAt, r.at)}</span></div>
        <div style="font-size:13px;margin-top:2px"><a href="${adminLink(r.leadId)}" style="color:#2563eb">${escapeHtml(r.leadSummary)}</a></div>
        <div style="font-size:13px;margin-top:4px;color:#374151;white-space:pre-wrap"><strong>Motiv:</strong> ${escapeHtml(r.motiv)}</div>
        ${r.leadWithoutFirm ? '<div style="font-size:12px;margin-top:3px;color:#b91c1c;font-weight:600">cererea a rămas fără nicio firmă</div>' : ''}
      </div>`,
    )
    .join('');

  const section = (title: string, body: string) =>
    body
      ? `<div style="font-size:12px;color:#6b7280;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;margin:20px 0 4px">${title}</div>${body}`
      : '';

  const headline = `${plural(claims.length, 'revendicare', 'revendicări')}, ${plural(releases.length, 'renunțare', 'renunțări')}`;
  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Rezumatul zilei · ultimele 24 de ore</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${headline}</h1>
    </div>
    <div style="padding:8px 24px 20px">
      ${perFirm.size ? `<table style="border-collapse:collapse;margin-top:12px">${firmRows}</table>` : ''}
      ${section('Renunțări', releaseCards)}
      ${section('Revendicări', claimCards)}
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Revendicările care cer un apel îți vin și imediat, separat. Tot restul e aici, o dată pe zi.
    </div>
  </div>
</body>
</html>`;

  return { subject: `Rezumatul zilei: ${headline}`, html };
}

export async function sendClaimsDailyDigest(data: {
  claims: ClaimsDigestClaim[];
  releases: ClaimsDigestRelease[];
}): Promise<{ ok: boolean; reason?: string }> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';
  const { subject, html } = renderClaimsDailyDigest(data);
  const result = await sendEmail({ to, subject, html });
  if (!result.ok) {
    console.warn('[email] Claims daily digest not sent:', result.reason);
  }
  return result;
}

/**
 * Către firmă, după ce aprobăm revendicarea din /admin/crm: datele clientului
 * s-au deblocat în portal. Fail-open ca restul notificărilor.
 */
/**
 * Către MINE, în fiecare dimineață în care o firmă nouă așteaptă apelul de
 * confirmare pentru prima ei revendicare.
 *
 * Emailul are un singur scop: să pot suna de pe telefon fără să deschid
 * /admin/crm, deci numărul e link `tel:` și primul din listă e cel care
 * așteaptă de cel mai mult timp. Zilele calendaristice sunt scrise tare pentru
 * că ăsta e ceasul clientului, care nu are weekend.
 *
 * Nu pleacă niciodată către firmă: dacă o firmă a revendicat o cerere, treaba
 * noastră e să o sunăm, nu să-i luăm cererea (decizia userului, 18 sept 2026).
 */
export async function sendPendingCallsDigest(data: {
  claims: {
    numeFirma: string;
    numeContact: string;
    telefon: string;
    email: string;
    leadSummary: string;
    businessDays: number;
    calendarDays: number;
  }[];
}): Promise<{ ok: boolean; reason?: string }> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';
  const n = data.claims.length;

  const cards = data.claims
    .map(
      (c) => `<div style="padding:12px 0;border-bottom:1px solid #f1f5f9">
        <div style="font-size:15px;color:#111827;font-weight:600">${escapeHtml(c.numeFirma)}</div>
        <div style="font-size:14px;margin-top:3px">
          <a href="tel:${escapeHtml(c.telefon.replace(/\s/g, ''))}" style="color:#2563eb;font-weight:600">${escapeHtml(c.telefon)}</a>
          <span style="color:#6b7280"> · ${escapeHtml(c.numeContact)}</span>
        </div>
        <div style="font-size:13px;color:#374151;margin-top:3px">${escapeHtml(c.leadSummary)}</div>
        <div style="font-size:12px;margin-top:3px;color:${c.calendarDays >= 2 ? '#b91c1c' : '#6b7280'}">
          clientul așteaptă de ${c.calendarDays === 1 ? 'o zi' : `${c.calendarDays} zile`}
          (${c.businessDays === 1 ? 'o zi lucrătoare' : `${c.businessDays} zile lucrătoare`})
        </div>
      </div>`,
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">De sunat azi · ${n}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${n === 1 ? 'O firmă nouă așteaptă apelul' : `${n} firme noi așteaptă apelul`}</h1>
    </div>
    <div style="padding:20px 24px">
      <p style="font-size:14px;color:#374151;margin:0 0 6px">
        Prima lor revendicare. Până le suni, nu au datele clientului, iar clientul nu are cine
        să-l sune.
      </p>
      ${cards}
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      După apel, aprobă din /admin/crm. De la a doua cerere firma se deblochează singură.
      Emailul revine mâine cât timp mai e cineva pe listă.
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to,
    subject: `De sunat azi: ${n} ${n === 1 ? 'firmă așteaptă' : 'firme așteaptă'} apelul de confirmare`,
    html,
  });

  if (!result.ok) {
    console.warn('[email] Pending calls digest not sent:', result.reason);
  }
  return result;
}

/**
 * „Mai ești interesat?" — cererea are datele deblocate de câteva zile lucrătoare
 * și firma n-a atins-o deloc. Tonul e cerut de user și e deliberat fără reproș:
 * se poate foarte bine să fi sunat clientul și doar să nu fi bifat nimic în
 * portal. Cadența (primul la 2 zile lucrătoare, apoi la 4, maxim
 * CLAIM_REMINDER_MAX) e în `claimReminderDue`.
 *
 * `attempt` schimbă doar tonul, nu regula: al treilea spune consecința reală, ca
 * să nu fie al treilea email identic cu primul. Consecința e adevărată, cererea
 * chiar ajunge pe lista de realocat în /admin/crm.
 *
 * Închiderea cere feedback pe portal: firmele astea sunt primii utilizatori, iar
 * un răspuns la emailul ăsta ajunge în inboxul nostru (from = contact@).
 */
export async function sendClaimInactiveEmail(data: {
  to: string;
  leadSummary: string;
  /** Zile LUCRĂTOARE de când firma are datele. Weekendurile nu se numără. */
  days: number;
  attempt: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const last = data.attempt >= CLAIM_REMINDER_MAX;
  const heading = last ? 'Ultimul mesaj pe cererea asta' : 'Mai ești interesat de cererea asta?';
  const subject = last
    ? `Ultimul mesaj despre cererea ${data.leadSummary}`
    : `Mai ești interesat de cererea ${data.leadSummary}?`;

  const zile = data.days === 1 ? 'o zi lucrătoare' : `${data.days} zile lucrătoare`;
  const body = last
    ? `Poate ai vorbit deja cu el și doar n-ai apucat să bifezi, dar din portal nu am cum să știu.
       E ultimul email pe cererea asta: dacă nici acum nu se mișcă nimic, te sun eu, iar dacă nu
       mai lucrezi la ea o preia altă firmă și clientul primește în sfârșit un telefon.`
    : `Poate ai vorbit deja cu el și doar n-ai apucat să bifezi. M-ar ajuta să știu unde ești:
       intră în portal și mută statusul sau lasă o notă. Dacă nu mai lucrezi la ea, renunță
       și o preia altă firmă, iar clientul primește un telefon.`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:${last ? '#fef2f2' : '#fffbeb'}">
      <div style="font-size:12px;color:${last ? '#b91c1c' : '#b45309'};font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Cerere fără activitate</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${heading}</h1>
    </div>
    <div style="padding:24px">
      <p style="font-size:14px;color:#374151;margin:0 0 14px">
        ${data.days === 1 ? 'A trecut' : 'Au trecut'} ${zile} de când ai datele clientului pentru
        <strong>${escapeHtml(data.leadSummary)}</strong> și nu văd nicio mișcare pe cerere.
        Weekendurile nu le număr.
      </p>
      <p style="font-size:14px;color:#374151;margin:0 0 16px">${body}</p>
      <div style="text-align:center">
        <a href="${PORTAL_BASE_URL}/portal" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Deschide portalul</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Ești printre primii care folosesc portalul. Dacă ceva nu merge, te încurcă sau ți se pare
      inutil, răspunde direct la emailul ăsta, îl citesc eu.
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to: data.to,
    subject,
    html,
  });

  if (!result.ok) {
    console.warn('[email] Claim inactive email not sent:', result.reason);
  }
  return result;
}

export async function sendClaimApprovedEmail(data: {
  to: string;
  leadSummary: string;
}): Promise<void> {
  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#ecfdf5">
      <div style="font-size:12px;color:#047857;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Revendicare înregistrată</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">Datele clientului sunt disponibile</h1>
    </div>
    <div style="padding:24px">
      <p style="font-size:14px;color:#374151;margin:0 0 16px">
        Ai revendicat cererea <strong>${escapeHtml(data.leadSummary)}</strong>.
        Datele de contact ale clientului sunt deja în portal.
      </p>
      <div style="text-align:center">
        <a href="${PORTAL_BASE_URL}/portal" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Deschide portalul</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">
      Sună clientul cât e caldă cererea. Locul tău se eliberează după ce clientul confirmă apelul.
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to: data.to,
    subject: `Datele clientului sunt disponibile: ${data.leadSummary}`,
    html,
  });

  if (!result.ok) {
    console.warn('[email] Claim approved email not sent:', result.reason);
  }
}

/**
 * Alerta de județ: o cerere nouă a intrat într-un județ pe care firma l-a bifat
 * în portal. Trimis la creare, nu într-un digest — o cerere de fotovoltaice se
 * răcește în ore, iar plafonul de 3 revendicări active face oricum ordinea.
 *
 * Ce NU pleacă în email: datele de contact ale clientului (rămân în spatele
 * apelului nostru de confirmare) și mesajul liber. Mesajul se vede pe /cereri,
 * unde îl putem ascunde dacă omul și-a scris telefonul în el; un email trimis
 * nu se mai retrage.
 *
 * Ordinea informației e cerută de instalatorii care ofertează: finanțarea și
 * termenul întâi, puterea imediat după. Câmpurile goale se omit, nu se scriu
 * „nespecificat" — o cerere fără putere e tot ofertabilă la telefon.
 */
export async function sendCountyLeadAlert(data: {
  to: string;
  judet: string;
  tipProiectLabel: string;
  segment: string;
  /** „Doar baterie" / „Extindere sistem" / „Doar montaj"; gol la sistem nou. */
  tipLucrareLabel: string;
  /** Lucrare pe un sistem care există deja: puterea de mai jos e a lui. */
  retrofit: boolean;
  putere: string;
  consumLunar: string;
  acoperisLabel: string;
  bransamentLabel: string;
  finantareSlug: string;
  finantareLabel: string;
  termenLabel: string;
  /** Intervalul cerut de client pentru apel; gol dacă n-a ales. */
  intervalApelLabel: string;
  /** Banda de buget aleasă de client; gol dacă n-a ales sau nu știe. */
  bugetLabel?: string;
  /** Ce vrea să rezolve; gol dacă alerta pleacă înainte de pasul 5. */
  scopLabel?: string;
  /** ISO — doar către abonat: până când cererea e rezervată numai pentru el. */
  reservedUntil?: string;
  /** Către restul firmelor, după ce a expirat rezervarea unui abonat. */
  unlocked?: boolean;
  /**
   * Clientul se informează (14 sept 2026): alerta pleacă tot, dar cu prefix în
   * subiect și cu motivul lui, ca firma să știe ce a bifat clientul la termen și
   * să urmărească cererea în loc s-o revendice. Vezi getBlocajShort.
   */
  informez?: { motiv: string };
  /** Clientul se informa și a apăsat „sunt gata": cererea a reintrat în feed. */
  reactivated?: boolean;
  /** Clientul a răspuns „Da, încă vreau oferte" la emailul „mai căutați oferte?" (7 oct 2026). */
  confirmedActive?: boolean;
  /**
   * Cererea programată (16 dec 2026, lib/programate) intră acum în feed, cu o lună
   * înainte de luna de montaj aleasă de client („martie 2027”).
   */
  programata?: { luna: string };
}): Promise<{ ok: boolean; reason?: string; openToken?: string }> {
  if (await isUnsubscribed(data.to)) return { ok: false, reason: 'dezabonat' };
  const openToken = newOpenToken();
  const rezidential = data.segment === 'rezidential';
  const reserved = Boolean(data.reservedUntil);
  const informez = Boolean(data.informez);
  const finantareColor = FINANCING_EMAIL_COLOR[getFinancingTone(data.finantareSlug)];

  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:6px 0;font-size:14px;color:#111827">${value}</td></tr>`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">${reserved ? 'Rezervată pentru tine' : data.unlocked ? 'Cerere deblocată' : data.programata ? `Montaj din ${escapeHtml(data.programata.luna)}` : data.reactivated ? 'Cerere reactivată' : data.confirmedActive ? 'Confirmată activă' : informez ? 'Se informează' : 'Cerere nouă'} · ${escapeHtml(data.judet)}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${escapeHtml(data.tipProiectLabel)}</h1>
      <div style="margin-top:8px">${segmentBadge(rezidential ? 'rezidential' : 'comercial')}</div>
    </div>
    <div style="padding:20px 24px">
      <table style="border-collapse:collapse;width:100%">
        ${data.finantareLabel ? row('Finanțare', `<strong style="color:${finantareColor}">${escapeHtml(data.finantareLabel)}</strong>`) : ''}
        ${data.termenLabel ? row('Vrea instalarea', `<strong>${escapeHtml(data.termenLabel)}</strong>`) : ''}
        ${data.bugetLabel ? row('Buget orientativ', `<strong>${escapeHtml(data.bugetLabel)}</strong>`) : ''}
        ${data.scopLabel ? row('Vrea să rezolve', `<strong>${escapeHtml(data.scopLabel)}</strong>`) : ''}
        ${data.informez ? row('Se informează', `<span style="color:#6b7280">${escapeHtml(data.informez.motiv || 'nu a spus de ce')}</span>`) : ''}
        ${data.tipLucrareLabel ? row('Lucrare', `<strong>${escapeHtml(data.tipLucrareLabel)}</strong>`) : ''}
        ${data.putere ? row(data.retrofit ? 'Are montat' : 'Putere', `${escapeHtml(data.putere)} kW`) : ''}
        ${data.consumLunar ? row('Consum lunar', escapeHtml(data.consumLunar)) : ''}
        ${data.acoperisLabel ? row('Acoperiș', escapeHtml(data.acoperisLabel)) : ''}
        ${data.bransamentLabel ? row('Branșament', escapeHtml(data.bransamentLabel)) : ''}
        ${data.intervalApelLabel ? row('Sunați-l', `<strong>${escapeHtml(data.intervalApelLabel)}</strong>`) : ''}
        ${row('Județ', escapeHtml(data.judet))}
      </table>
      <div style="text-align:center;margin-top:20px">
        <a href="${trackedHref(reserved ? '/portal' : '/cereri', openToken)}" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">${reserved ? 'Preia cererea din portal' : informez ? 'Vezi cererea și urmărește-o' : 'Vezi cererea și revendic-o'}</a>
      </div>
      <p style="font-size:13px;color:#6b7280;margin:16px 0 0;text-align:center;line-height:1.5">
        ${
          reserved
            ? `Cererea e numai a ta până pe <strong>${escapeHtml(fmtDate(data.reservedUntil || ''))}</strong>: nu apare pe /cereri și n-o primește nicio altă firmă. După, intră în feed ca oricare alta.`
            : data.unlocked
              ? 'Cererea a fost rezervată unei firme abonate, iar rezervarea a expirat fără ca ea s-o preia. Acum e liberă, primul venit.'
              : data.programata
                ? `Clientul a ales montajul din ${escapeHtml(data.programata.luna)}. Acum e momentul ofertei: are o lună să aleagă firma. Se ia de pe /cereri, primul venit.`
              : informez
                ? 'La întrebarea despre termen, clientul a ales „Deocamdată mă informez”. Poți urmări cererea din feed și primești primul vestea când spune că e gata de oferte.'
                : data.reactivated
                  ? 'Clientul se informa, iar acum a spus că e gata pentru oferte și și-a actualizat cererea. Se ia de pe /cereri, primul venit.'
                  : data.confirmedActive
                    ? 'Cererea e mai veche, dar clientul ne-a confirmat azi pe email că încă vrea oferte. Se ia de pe /cereri, primul venit.'
                    : 'Cererea se ia de pe /cereri, primul venit. Datele clientului se deblochează după apelul nostru de confirmare.'
        }
      </p>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
      Primești emailul pentru că ai bifat județul ${escapeHtml(data.judet)} la alertele din
      <a href="${PORTAL_BASE_URL}/portal" style="color:#2563eb">portal</a>. Tot de acolo le
      schimbi sau le oprești, ori direct: <a href="${unsubscribePageUrl(data.to)}" style="color:#6b7280">nu mai vreau emailuri cu cereri</a>.
    </div>
  </div>
  ${openPixel(openToken)}
</body>
</html>`;

  const subjectBits = [
    data.finantareLabel ? getFinancingShort(data.finantareSlug) : '',
    // La retrofit puterea e a sistemului lui, nu a cererii: pusă goală în subiect
    // ar citi-o oricine drept „vrea 6 kW". La „doar montaj" e a cererii, deci
    // merg amândouă — firma vede din subiect și ce se montează, și că nu vinde marfă.
    data.retrofit
      ? data.tipLucrareLabel
      : [data.tipLucrareLabel, data.putere ? `${data.putere} kW` : ''].filter(Boolean).join(' '),
    data.termenLabel,
  ].filter(Boolean);

  const prefix = reserved
    ? `Rezervată pentru tine în ${data.judet}`
    : data.unlocked
      ? `Cerere deblocată în ${data.judet}`
      : data.programata
        ? `Montaj din ${data.programata.luna}, cerere nouă în ${data.judet}`
      : data.reactivated
        ? `Cerere reactivată în ${data.judet}`
        : data.confirmedActive
          ? `Încă vrea oferte în ${data.judet}`
          : informez
          ? `[Se informează] Cerere nouă în ${data.judet}`
          : `Cerere nouă în ${data.judet}`;

  const result = await sendEmail({
    to: data.to,
    subject: `${prefix}${subjectBits.length ? `: ${subjectBits.join(' · ')}` : ''}`,
    html,
    headers: unsubscribeHeaders(data.to),
  });

  if (!result.ok) {
    console.warn('[email] County alert not sent:', result.reason);
  }
  return { ...result, openToken };
}

/** Un rând din emailul cu cereri deschise. Fără date de contact, ca la alerta pe județ. */
export interface DigestLeadRow {
  id: string;
  judet: string;
  /** „Vilă · 10 kW" */
  titlu: string;
  /** „Fonduri proprii · Cât mai repede · consum 580 kWh" */
  detalii: string;
  ageDays: number;
}

/**
 * - `saptamanal`: rezumatul de luni, firmelor cu alertele pe județ pornite;
 * - `fara-alerte`: o dată, firmelor cu cont dar fără alerte (17 oct 2026);
 * - `judet-nou`: firma tocmai a bifat județele în portal;
 * - `partener`: firme fără cont, trecute de mână pe listă (JTS, 17 oct 2026).
 */
export type DigestVariant = 'saptamanal' | 'fara-alerte' | 'judet-nou' | 'partener';

/**
 * Cererile deschise din județele firmei, într-un singur email. Vezi
 * lib/open-leads-digest.ts pentru cine îl primește și de ce.
 */
export async function sendOpenLeadsDigest(data: {
  /** O singură adresă: linkul de dezabonare e al ei. */
  to: string;
  leads: DigestLeadRow[];
  /** Alte cereri deschise din aceleași județe, care nu sunt în listă. */
  restCount: number;
  variant: DigestVariant;
  /** MAX_CLAIMS_PER_LEAD, dat de apelant: email.ts nu importă lib/sheets. */
  maxFirms: number;
  /** Noutățile platformei din săptămâna dinainte; doar în rezumatul de luni. */
  noutati?: Noutate[];
  /** Codul pixelului de deschidere; previzualizarea din /admin nu-l are. */
  openToken?: string;
}): Promise<{ ok: boolean; reason?: string; openToken?: string }> {
  if (await isUnsubscribed(data.to)) return { ok: false, reason: 'dezabonat' };
  const openToken = newOpenToken();
  const { subject, html } = renderOpenLeadsDigest({ ...data, openToken });
  const result = await sendEmail({ to: data.to, subject, html, headers: unsubscribeHeaders(data.to) });
  if (!result.ok) {
    console.warn('[email] Digest cereri deschise not sent:', result.reason);
  }
  return { ...result, openToken };
}

/** Câte cereri intră în email; restul le vede pe /cereri. 40 de rânduri nu le citește nimeni. */
const DIGEST_MAX_ROWS = 10;

export function renderOpenLeadsDigest(data: Parameters<typeof sendOpenLeadsDigest>[0]): { subject: string; html: string } {
  const judete = [...new Set(data.leads.map((l) => l.judet))];
  // Peste 3 județe (partenerii din toată țara) lista nu mai încape în subiect.
  const judeteText =
    judete.length > 3
      ? `${judete.length} județe`
      : judete.length > 1
        ? `${judete.slice(0, -1).join(', ')} și ${judete.at(-1)}`
        : judete[0] || '';
  const n = data.leads.length;
  const judetNou = data.variant === 'judet-nou';
  const shown = data.leads.slice(0, DIGEST_MAX_ROWS);
  const overflow = data.leads.length - shown.length;
  const rest = overflow + data.restCount;
  const feedHref = trackedHref(`/cereri?judet=${judete.map(slugifyCity).join(',')}`, data.openToken);

  const intro = judetNou
    ? `Ai bifat ${escapeHtml(judeteText)} la alerte. Cererile noi de acolo îți vin de acum pe email, iar mai jos sunt cele care așteaptă deja o firmă.`
    : `${n === 1 ? 'Un client plătește' : `${n} clienți plătesc`} din banii ${n === 1 ? 'lui' : 'lor'} și ${n === 1 ? 'vrea' : 'vor'} montajul cât mai repede. Cererile sunt încă deschise, în ${escapeHtml(judeteText)}.`;

  const rows = shown
    .map(
      (l) => `<tr><td style="padding:12px 0;border-top:1px solid #f3f4f6">
        <div style="font-size:15px;font-weight:600;color:#111827">${escapeHtml(l.titlu)}</div>
        ${l.detalii ? `<div style="font-size:13px;color:#374151;margin-top:2px">${escapeHtml(l.detalii)}</div>` : ''}
        <div style="font-size:12px;color:#6b7280;margin-top:2px">${escapeHtml(l.judet)} · ${escapeHtml(cerereAgeLabel(l.ageDays))} · <a href="${trackedHref(`/cereri?cerere=${encodeURIComponent(l.id)}`, data.openToken)}" style="color:#2563eb">vezi cererea</a></div>
      </td></tr>`,
    )
    .join('');

  const restLine =
    rest > 0
      ? `<p style="font-size:13px;color:#6b7280;margin:8px 0 0;line-height:1.5">${
          judetNou
            ? `Și încă ${rest === 1 ? 'una' : rest} în aceleași județe, pe site.`
            : overflow > 0
              ? `Pe site mai ${overflow === 1 ? 'e una ca acestea' : `sunt ${overflow} ca acestea`}${data.restCount ? `, plus ${data.restCount} cu alte termene, pe Casa Verde Baterii sau de la oameni care se informează` : ''}.`
              : `Pe site mai ${rest === 1 ? 'e o cerere deschisă' : `sunt ${rest} cereri deschise`} în județele tale: alte termene, Casa Verde Baterii sau oameni care se informează.`
        }</p>`
      : '';

  const alertBox =
    data.variant === 'fara-alerte' || data.variant === 'partener'
      ? `<div style="margin-top:20px;padding:16px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a">
        <div style="font-size:14px;font-weight:600;color:#111827">Vrei să afli de ele când intră?</div>
        <div style="font-size:13px;color:#374151;margin-top:4px;line-height:1.5">Bifează în portal județele în care lucrezi. Primești fiecare cerere nouă pe email, în momentul în care intră, iar lunea un rezumat ca acesta.</div>
        <a href="${PORTAL_BASE_URL}/portal#alerte" style="display:inline-block;margin-top:10px;font-size:14px;font-weight:600;color:#b45309">Activează alertele pe județ →</a>
      </div>`
      : '';

  // Sub cereri, nu deasupra: emailul e despre cererile de sunat azi, iar
  // noutatea e un rând în plus pentru cine a ajuns până jos.
  const noutati = data.noutati?.length
    ? `<div style="margin-top:20px;padding-top:16px;border-top:1px solid #f3f4f6">
        <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Nou în platformă</div>
        ${data.noutati
          .map(
            (n) => `<div style="margin-top:8px">
          <div style="font-size:14px;font-weight:600;color:#111827">${escapeHtml(n.titlu)}</div>
          <div style="font-size:13px;color:#374151;margin-top:2px;line-height:1.5">${escapeHtml(n.text)}${
            n.link
              ? ` <a href="${PORTAL_BASE_URL}${n.link}" style="color:#2563eb">${escapeHtml(n.linkText || 'Vezi')}</a>`
              : ''
          }</div>
        </div>`,
          )
          .join('')}
      </div>`
    : '';

  const why =
    data.variant === 'fara-alerte'
      ? `Primești emailul o singură dată, pentru că ai cont în <a href="${PORTAL_BASE_URL}/portal" style="color:#2563eb">portal</a>.`
      : data.variant === 'partener'
        ? 'Primești emailul ca firmă parteneră Instalatori Fotovoltaice.'
        : `Primești emailul pentru că ai alertele pe județ pornite în <a href="${PORTAL_BASE_URL}/portal#alerte" style="color:#2563eb">portal</a>. Tot de acolo le schimbi.`;
  const footer = `${why} <a href="${unsubscribePageUrl(data.to)}" style="color:#6b7280">Nu mai vreau emailuri cu cereri</a>.`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#fffbeb">
      <div style="font-size:12px;color:#92400e;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">${judetNou ? 'Cereri deschise' : 'Fonduri proprii · cât mai repede'} · ${escapeHtml(judete.length > 3 ? judeteText : judete.join(', '))}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${n === 1 ? 'O cerere așteaptă o firmă' : `${n} cereri așteaptă o firmă`}</h1>
    </div>
    <div style="padding:20px 24px">
      <p style="font-size:14px;color:#374151;margin:0 0 8px;line-height:1.5">${intro}</p>
      <table style="border-collapse:collapse;width:100%">${rows}</table>
      ${restLine}
      <div style="text-align:center;margin-top:20px">
        <a href="${feedHref}" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Vezi cererile și revendică</a>
      </div>
      <p style="font-size:13px;color:#6b7280;margin:16px 0 0;text-align:center;line-height:1.5">Primul venit: o cerere o pot lua cel mult ${data.maxFirms} firme.</p>
      ${alertBox}
      ${noutati}
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
      ${footer}
    </div>
  </div>
  ${data.openToken ? openPixel(data.openToken) : ''}
</body>
</html>`;

  const subject = judetNou
    ? `${n === 1 ? 'O cerere deschisă' : `${n} cereri deschise`} în ${judeteText}`
    : `${n === 1 ? 'O cerere' : `${n} cereri`} cu fonduri proprii, cât mai repede: ${judeteText}`;
  return { subject, html };
}

/**
 * Cont nou în portal, către noi (nu către firmă).
 *
 * Prima autentificare reușită e singura dovadă că o firmă chiar a intrat, iar
 * momentul cere reacție: firma e în portal, se uită la o cerere pe care încă
 * n-are voie s-o vadă întreagă. Fără emailul ăsta, contul se descoperea abia la
 * următoarea deschidere a /admin/portal.
 */
export async function sendNewPortalAccountNotification(data: {
  email: string;
  /** Pe unde a intrat: linkul din email sau codul de 6 cifre. */
  method: 'link' | 'cod';
  /** Telefonul dat la logare. */
  telefon?: string;
  /** Numele firmei din director, dacă adresa se potrivește cu una listată. */
  firmName?: string;
  firmSlug?: string;
  judet?: string;
  /** Câte emailuri de login au plecat până acum către adresă. */
  requests: number;
  /** Revendicări active pe adresă în momentul intrării. */
  activeClaims: number;
  /** Dintre ele, câte așteaptă aprobarea noastră ca să vadă datele clientului. */
  pendingClaims: number;
}): Promise<void> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';

  const row = (label: string, value: string) =>
    `<tr><td style="padding:5px 12px 5px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:5px 0;font-size:14px;color:#111827">${value}</td></tr>`;

  // Ce e de făcut acum, în ordinea în care se întâmplă: o revendicare în
  // așteptare cere doar aprobarea (firma are cont, deci n-o mai sunăm), un cont
  // fără nicio revendicare e firma pe care am trimis-o noi în portal și căreia
  // îi atribuim cererea.
  const todo = data.pendingClaims
    ? `Are ${data.pendingClaims} ${data.pendingClaims === 1 ? 'revendicare care așteaptă' : 'revendicări care așteaptă'} aprobarea: deblochează datele clientului din /admin/portal. Are cont, deci nu e nevoie de apel.`
    : data.activeClaims
      ? 'Are revendicări deja aprobate, deci vede datele clientului. Nimic de făcut acum.'
      : 'Nu are nicio revendicare: dacă i-am promis o cerere, atribuie-i-o din /admin/portal.';

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#ecfdf5">
      <div style="font-size:12px;color:#047857;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Cont nou în portal</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${escapeHtml(data.firmName || data.email)}</h1>
    </div>
    <div style="padding:20px 24px">
      <table style="border-collapse:collapse;width:100%">
        ${row('Email', `<a href="mailto:${escapeHtml(data.email)}" style="color:#2563eb">${escapeHtml(data.email)}</a>`)}
        ${data.telefon ? row('Telefon', `<a href="tel:${escapeHtml(data.telefon)}" style="color:#2563eb">${escapeHtml(data.telefon)}</a>`) : ''}
        ${data.firmName ? row('Firmă', `${escapeHtml(data.firmName)}${data.judet ? ` · ${escapeHtml(data.judet)}` : ''}${data.firmSlug ? ` · <a href="${PORTAL_BASE_URL}/firme/${escapeHtml(data.firmSlug)}" style="color:#2563eb">profil</a>` : ''}`) : row('Firmă', '<span style="color:#6b7280">adresa nu se potrivește cu nicio firmă din director</span>')}
        ${row('A intrat cu', data.method === 'link' ? 'linkul din email' : 'codul de 6 cifre')}
        ${row('Coduri cerute', String(data.requests))}
        ${row('Revendicări active', `${data.activeClaims}${data.pendingClaims ? ` (${data.pendingClaims} de aprobat)` : ''}`)}
      </table>
      <div style="text-align:center;margin-top:20px">
        <a href="${PORTAL_BASE_URL}/admin/portal" style="display:inline-block;padding:12px 24px;background:#1e3a5f;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Deschide /admin/portal</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
      ${todo}
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to,
    subject: `Cont nou în portal: ${data.firmName || data.email}`,
    html,
  });

  if (!result.ok) {
    console.warn('[email] New portal account notification not sent:', result.reason);
  }
}

/**
 * Către firma care „urmărea" o cerere pe care clientul se informa: clientul a
 * apăsat „sunt gata" și și-a actualizat cererea. Pleacă imediat la reactivare,
 * înaintea alertelor pe județ (care vin prin cronul de a doua zi), ăsta e
 * avantajul promis pe card celui care urmărește.
 */
export async function sendWatchActivatedEmail(data: {
  to: string;
  judet: string;
  leadSummary: string;
  leadId: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:#ecfdf5">
      <div style="font-size:12px;color:#047857;font-weight:600;letter-spacing:0.05em;text-transform:uppercase">Cerere activă · ${escapeHtml(data.judet)}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${escapeHtml(data.leadSummary)}</h1>
    </div>
    <div style="padding:24px">
      <p style="font-size:14px;color:#374151;margin:0 0 14px">
        Clientul cererii pe care o urmăreai a spus că e gata pentru oferte și și-a actualizat
        cererea. Primești vestea înaintea firmelor cu alerte pe județ, care o află mâine dimineață.
      </p>
      <div style="text-align:center">
        <a href="${PORTAL_BASE_URL}/cereri?cerere=${encodeURIComponent(data.leadId)}" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Vezi cererea și revendic-o</a>
      </div>
    </div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
      Primești emailul pentru că ai apăsat „Urmărește" pe cererea asta pe /cereri.
    </div>
  </div>
</body>
</html>`;

  const result = await sendEmail({
    to: data.to,
    subject: `Cererea din ${data.judet} pe care o urmărești e acum activă`,
    html,
  });
  if (!result.ok) console.warn('[email] Watch activated email not sent:', result.reason);
  return result;
}

/**
 * Adresele firmei schimbate din portal (self-service, 17 sept 2026). Trei
 * emailuri: adresei adăugate (ca omul să știe că are acces și de unde intră),
 * adresei scoase (dacă n-a fost dorința ei, află imediat și ne poate scrie) și
 * nouă, pentru că adăugarea e fără confirmare și o corectăm din /admin/portal.
 */
function portalFirmEmailShell(opts: { eyebrow: string; title: string; body: string; footer: string; tone: 'green' | 'amber' }) {
  const bg = opts.tone === 'green' ? '#ecfdf5' : '#fffbeb';
  const fg = opts.tone === 'green' ? '#047857' : '#b45309';
  return `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="padding:20px 24px;border-bottom:1px solid #e5e7eb;background:${bg}">
      <div style="font-size:12px;color:${fg};font-weight:600;letter-spacing:0.05em;text-transform:uppercase">${opts.eyebrow}</div>
      <h1 style="margin:6px 0 0;font-size:19px;color:#111827">${opts.title}</h1>
    </div>
    <div style="padding:24px">${opts.body}</div>
    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">${opts.footer}</div>
  </div>
</body>
</html>`;
}

export async function sendPortalEmailAddedEmail(data: {
  to: string;
  by: string;
  firma: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const firm = data.firma ? escapeHtml(data.firma) : 'firmei';
  const html = portalFirmEmailShell({
    tone: 'green',
    eyebrow: 'Portalul instalatorilor',
    title: `Ai acces la cererile ${firm}`,
    body: `
      <p style="font-size:14px;color:#374151;margin:0 0 14px">
        ${escapeHtml(data.by)} a adăugat adresa ta pe contul firmei. Vezi cererile revendicate de firmă,
        cu datele clienților, și primești alertele pe județ ale firmei.
      </p>
      <p style="font-size:14px;color:#374151;margin:0 0 18px">
        Intri cu adresa asta: ceri un cod pe email și ești în portal.
      </p>
      <div style="text-align:center">
        <a href="${PORTAL_BASE_URL}/portal" style="display:inline-block;padding:12px 24px;background:#f59e0b;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Intră în portal</a>
      </div>`,
    footer:
      'Nu lucrezi la firma asta? Răspunde la emailul ăsta sau scrie-ne la contact@instalatori-fotovoltaice.ro și scoatem adresa.',
  });
  const result = await sendEmail({
    to: data.to,
    subject: `Ai acces la cererile ${data.firma || 'firmei'} în portal`,
    html,
    replyTo: 'contact@instalatori-fotovoltaice.ro',
  });
  if (!result.ok) console.warn('[email] Portal email added not sent:', result.reason);
  return result;
}

export async function sendPortalEmailRemovedEmail(data: {
  to: string;
  by: string;
  firma: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const firm = data.firma ? escapeHtml(data.firma) : 'firmei';
  const html = portalFirmEmailShell({
    tone: 'amber',
    eyebrow: 'Portalul instalatorilor',
    title: `Adresa ta nu mai e pe contul ${firm}`,
    body: `
      <p style="font-size:14px;color:#374151;margin:0">
        ${escapeHtml(data.by)} a scos adresa ta din contul firmei. Cererile și alertele au rămas la firmă,
        pe adresa lui ${escapeHtml(data.by)}.
      </p>`,
    footer:
      'Dacă n-ați vrut asta, răspunde la emailul ăsta sau scrie-ne la contact@instalatori-fotovoltaice.ro și refacem legătura.',
  });
  const result = await sendEmail({
    to: data.to,
    subject: `Adresa ta nu mai e pe contul ${data.firma || 'firmei'} în portal`,
    html,
    replyTo: 'contact@instalatori-fotovoltaice.ro',
  });
  if (!result.ok) console.warn('[email] Portal email removed not sent:', result.reason);
  return result;
}

export async function sendPortalFirmEmailChangeNotification(data: {
  action: 'add' | 'remove';
  email: string;
  by: string;
  firma: string;
  addresses: string[];
  movedClaims?: number;
}): Promise<void> {
  const to = process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';
  const added = data.action === 'add';
  const row = (label: string, value: string) =>
    `<tr><td style="padding:5px 12px 5px 0;color:#6b7280;font-size:13px;vertical-align:top;white-space:nowrap">${label}</td><td style="padding:5px 0;font-size:14px;color:#111827">${value}</td></tr>`;
  const html = portalFirmEmailShell({
    tone: added ? 'green' : 'amber',
    eyebrow: added ? 'Adresă adăugată din portal' : 'Adresă scoasă din portal',
    title: escapeHtml(data.firma || data.by),
    body: `
      <table style="border-collapse:collapse;width:100%">
        ${row(added ? 'Adăugată' : 'Scoasă', escapeHtml(data.email))}
        ${row('De către', escapeHtml(data.by))}
        ${row('Adresele acum', data.addresses.map(escapeHtml).join('<br>'))}
        ${data.movedClaims !== undefined ? row('Revendicări mutate', String(data.movedClaims)) : ''}
      </table>
      <div style="text-align:center;margin-top:20px">
        <a href="${PORTAL_BASE_URL}/admin/portal" style="display:inline-block;padding:12px 24px;background:#1e3a5f;color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Deschide /admin/portal</a>
      </div>`,
    footer: added
      ? 'Adăugarea e fără confirmare: dacă adresa nu pare a firmei, scoate-o din /admin/portal.'
      : 'Revendicările, urmăririle și județele adresei scoase au trecut pe adresa care a scos-o.',
  });
  const result = await sendEmail({
    to,
    subject: `${added ? 'Adresă adăugată' : 'Adresă scoasă'} în portal: ${data.firma || data.by}`,
    html,
  });
  if (!result.ok) console.warn('[email] Portal firm email change notification not sent:', result.reason);
}
