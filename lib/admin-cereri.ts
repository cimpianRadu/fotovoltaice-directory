// Ce s-a întâmplat cu fiecare cerere în afara Sheets-ului, pentru /admin/cereri
// (24 oct 2026): contul clientului, vizitele lui, click-urile de pe /cereri,
// emailurile plecate, ofertele și jurnalul schimbărilor de stare. Toate stau în
// Neon din 23-24 oct, deci cererile mai vechi au aici doar ce s-a întâmplat după.
//
// Baza poate să nu răspundă: atunci funcțiile aruncă, iar pagina arată datele
// din Sheets fără coloanele de aici.

import 'server-only';
import { db } from './db';
import { getLeadClickStats, type LeadClickStats } from './lead-clicks';
import { getLeadChanges, type LeadChange } from './lead-history';
import { openClientLabel } from './lead-sends';
import { normalizeEmail } from './portal-auth';
import { getClaims, getFirmProfiles } from './sheets';

/** De când se numără click-urile pe /cereri (lib/lead-clicks, deploy 23 oct seara). */
export const CLICKS_SINCE = '2026-10-23T18:00:00.000Z';
/** De când se numără vizitele clientului pe pagina cererii (client_lead_views). */
export const CLIENT_VIEWS_SINCE = '2026-10-24T10:00:00.000Z';

export interface ClientAccountInfo {
  createdAt: string;
  /** Prima intrare dintr-un link sau un cod primit pe email. */
  verifiedAt: string | null;
  lastSeenAt: string | null;
  deletedAt: string | null;
}

export interface LeadActivity {
  account: ClientAccountInfo | null;
  /** Deschideri ale paginii cererii de către client, oricum ar fi intrat. */
  clientViews: number;
  /** În câte zile diferite și-a deschis-o: 2+ = a revenit. */
  clientViewDays: number;
  clientLastView: string | null;
  /** A apăsat „Urmăriți cererea” pe ecranul de după formular. */
  followClicked: boolean;
  clicks: LeadClickStats;
  /** Firmele logate care au apăsat pe cerere în /cereri (nume: firmNamesByEmail; null = doar emailul). */
  clickFirms: { email: string; name: string | null }[];
  /** La câte firme a plecat cererea pe email (alertă, retrimitere, rezumat). */
  sentTo: number;
  /** Din ele, câte au primit un email cu pixel de deschidere (din 27 oct). */
  sentTracked: number;
  /** Câte firme au deschis cel puțin un email cu cererea. */
  openedBy: number;
  /** Din ele, câte doar prin Apple Mail, care încarcă imaginile singur. */
  openedMaybeAuto: number;
  /** Ultima schimbare de stare din jurnal, a cererii sau a unei firme. */
  lastChange: string | null;
  /** Ultima schimbare a stării cererii (coloana V). */
  lastStatusChange: string | null;
  /** Pe fiecare revendicare: ultima schimbare a stării firmei. */
  claimStatusChanges: Map<string, string>;
}

const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

/**
 * Numele firmei pentru adresele din portal (cine a apăsat pe o cerere). Întâi
 * revendicările ei, apoi profilul completat în portal (citit doar dacă mai
 * lipsește un nume: e un tab Sheets în plus), la urmă ultimul email cu o cerere
 * trimis la adresa respectivă. Numele din lead_sends vine din lista de alerte și
 * poate fi vechi sau greșit (Electro Prahova apărea „ONSHORE ARABIC HOLDINGS”),
 * de aceea e ultimul. Fără niciun nume, adresa lipsește din rezultat.
 */
export async function firmNamesByEmail(emails: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!emails.length) return out;
  const wanted = new Set(emails);
  const [claims, sends] = await Promise.all([
    getClaims().catch(() => [] as Awaited<ReturnType<typeof getClaims>>),
    db()`
      SELECT DISTINCT ON (firm_email) firm_email, firm_name
      FROM lead_sends
      WHERE firm_email = ANY(${emails}) AND firm_name IS NOT NULL AND firm_name <> ''
      ORDER BY firm_email, sent_at DESC
    `,
  ]);
  // Ultima revendicare cu nume câștigă: firmele își mai corectează numele.
  for (const c of claims) {
    const e = normalizeEmail(c.email || '');
    if (wanted.has(e) && c.numeFirma.trim()) out.set(e, c.numeFirma.trim());
  }
  if (emails.some((e) => !out.has(e))) {
    const profiles = await getFirmProfiles().catch(() => []);
    for (const p of profiles) {
      if (wanted.has(p.email) && !out.has(p.email) && p.numeFirma.trim()) out.set(p.email, p.numeFirma.trim());
    }
  }
  for (const r of sends) {
    const e = String(r.firm_email);
    if (!out.has(e)) out.set(e, String(r.firm_name));
  }
  return out;
}

async function accountsFor(emails: string[]): Promise<Map<string, ClientAccountInfo>> {
  const out = new Map<string, ClientAccountInfo>();
  if (!emails.length) return out;
  const rows = await db()`
    SELECT email, created_at, verified_at, last_seen_at, deleted_at
    FROM client_accounts WHERE email = ANY(${emails})
  `;
  for (const r of rows) {
    out.set(String(r.email), {
      createdAt: iso(r.created_at) as string,
      verifiedAt: iso(r.verified_at),
      lastSeenAt: iso(r.last_seen_at),
      deletedAt: iso(r.deleted_at),
    });
  }
  return out;
}

/** Pentru listă: câte un rezumat pe cerere. */
export async function getLeadsActivity(
  leads: { timestamp: string; email: string }[],
): Promise<Map<string, LeadActivity>> {
  const ids = leads.map((l) => l.timestamp);
  const emails = [...new Set(leads.map((l) => normalizeEmail(l.email || '')).filter(Boolean))];
  const q = db();
  const [accounts, views, follows, clicks, sends, changes, opens] = await Promise.all([
    accountsFor(emails),
    q`SELECT lead_id, sum(views)::int AS views, count(DISTINCT day)::int AS days, max(last_at) AS last_at
      FROM client_lead_views WHERE lead_id = ANY(${ids}) GROUP BY lead_id`,
    q`SELECT DISTINCT lead_id FROM client_events WHERE event = 'cta_click' AND lead_id = ANY(${ids})`,
    getLeadClickStats(ids),
    q`SELECT lead_id, count(DISTINCT firm_email)::int AS n,
             count(DISTINCT firm_email) FILTER (WHERE open_token IS NOT NULL)::int AS tracked
      FROM lead_sends WHERE lead_id = ANY(${ids}) GROUP BY lead_id`,
    getLeadChanges(ids),
    q`SELECT lead_id, firm_email, opened_ua FROM lead_sends WHERE lead_id = ANY(${ids}) AND opened_at IS NOT NULL`,
  ]);

  const clickEmails = [...new Set([...clicks.values()].flatMap((c) => c.firmEmails))];
  const firmNames = await firmNamesByEmail(clickEmails);

  const viewsBy = new Map(views.map((r) => [String(r.lead_id), r]));
  const followed = new Set(follows.map((r) => String(r.lead_id)));
  const sentBy = new Map(sends.map((r) => [String(r.lead_id), r]));
  // Pe cerere: firma → a deschis-o cel puțin o dată altfel decât prin Apple Mail.
  const openedBy = new Map<string, Map<string, boolean>>();
  for (const r of opens) {
    const byFirm = openedBy.get(String(r.lead_id)) ?? new Map<string, boolean>();
    const firm = String(r.firm_email);
    const real = !openClientLabel((r.opened_ua as string) ?? null).maybeAuto;
    byFirm.set(firm, Boolean(byFirm.get(firm)) || real);
    openedBy.set(String(r.lead_id), byFirm);
  }

  const out = new Map<string, LeadActivity>();
  for (const l of leads) {
    const v = viewsBy.get(l.timestamp);
    const mine = changes.filter((c) => c.leadId === l.timestamp);
    const claimStatusChanges = new Map<string, string>();
    for (const c of mine) if (c.field === 'stare_firma' && c.claimTs) claimStatusChanges.set(c.claimTs, c.at);
    out.set(l.timestamp, {
      account: accounts.get(normalizeEmail(l.email || '')) ?? null,
      clientViews: Number(v?.views ?? 0),
      clientViewDays: Number(v?.days ?? 0),
      clientLastView: iso(v?.last_at),
      followClicked: followed.has(l.timestamp),
      clicks: clicks.get(l.timestamp) ?? { visitors: 0, vreau: 0, urmaresc: 0, link: 0, firms: 0, firmEmails: [] },
      clickFirms: (clicks.get(l.timestamp)?.firmEmails ?? []).map((email) => ({
        email,
        name: firmNames.get(email) ?? null,
      })),
      sentTo: Number(sentBy.get(l.timestamp)?.n ?? 0),
      sentTracked: Number(sentBy.get(l.timestamp)?.tracked ?? 0),
      openedBy: openedBy.get(l.timestamp)?.size ?? 0,
      openedMaybeAuto: [...(openedBy.get(l.timestamp)?.values() ?? [])].filter((real) => !real).length,
      lastChange: mine.at(-1)?.at ?? null,
      lastStatusChange: mine.filter((c) => c.field === 'stare').at(-1)?.at ?? null,
      claimStatusChanges,
    });
  }
  return out;
}

export interface LeadActivityDetail {
  account: ClientAccountInfo | null;
  views: { day: string; via: string; views: number; firstAt: string; lastAt: string }[];
  events: { event: string; props: Record<string, unknown> | null; at: string }[];
  sends: {
    firmEmail: string;
    firmName: string | null;
    kind: string;
    at: string;
    /** Emailul avea pixel de deschidere (din 27 oct 2026). */
    tracked: boolean;
    openedAt: string | null;
    opens: number;
    openedUa: string | null;
  }[];
  bumps: { at: string; firms: number }[];
  reports: {
    claimTs: string;
    firm: string;
    status: string;
    motiv: string | null;
    putere: string | null;
    comentariu: string | null;
    at: string;
  }[];
  emails: { kind: string; at: string }[];
  offers: {
    id: number;
    claimTs: string;
    firm: string;
    valoare: number | null;
    putereKw: number | null;
    files: number;
    createdAt: string;
    withdrawnAt: string | null;
    clientViews: number;
    clientFirstView: string | null;
  }[];
  clicks: { kind: string; day: string; firmEmail: string | null; at: string }[];
  /** Numele firmelor logate care au apăsat, după emailul din portal (firmNamesByEmail). */
  clickFirmNames: Map<string, string>;
  changes: LeadChange[];
}

/** Pentru fișa unei cereri: tot, rând cu rând. */
export async function getLeadActivityDetail(lead: {
  timestamp: string;
  email: string;
}): Promise<LeadActivityDetail> {
  const id = lead.timestamp;
  const q = db();
  const [accounts, views, events, sends, bumps, reports, emails, offers, clicks, changes] =
    await Promise.all([
      accountsFor([normalizeEmail(lead.email || '')].filter(Boolean)),
      q`SELECT day::text AS day, via, views, first_at, last_at FROM client_lead_views WHERE lead_id = ${id} ORDER BY day`,
      q`SELECT event, props, at FROM client_events WHERE lead_id = ${id} ORDER BY at`,
      q`SELECT firm_email, firm_name, kind, sent_at, open_token IS NOT NULL AS tracked, opened_at, opens, opened_ua
        FROM lead_sends WHERE lead_id = ${id} ORDER BY sent_at`,
      q`SELECT at, firms_notified FROM lead_bumps WHERE lead_id = ${id} ORDER BY at`,
      q`SELECT claim_ts, firm_name, status, motiv, putere, comentariu, created_at FROM client_firm_reports
        WHERE lead_id = ${id} ORDER BY created_at`,
      q`SELECT kind, sent_at FROM client_emails WHERE lead_id = ${id} ORDER BY sent_at`,
      q`SELECT o.id, o.claim_ts, o.firm_name, o.valoare_fara_tva, o.putere_kw, o.files, o.created_at, o.withdrawn_at,
               count(v.id) FILTER (WHERE v.viewer = 'client')::int AS client_views,
               min(v.at) FILTER (WHERE v.viewer = 'client') AS client_first_view
        FROM offers o LEFT JOIN offer_views v ON v.offer_id = o.id
        WHERE o.lead_id = ${id} GROUP BY o.id ORDER BY o.created_at`,
      q`SELECT kind, day::text AS day, firm_email, first_at FROM lead_clicks WHERE lead_id = ${id} ORDER BY first_at`,
      getLeadChanges([id]),
    ]);
  const clickFirmNames = await firmNamesByEmail([
    ...new Set(clicks.map((r) => r.firm_email as string | null).filter((e): e is string => Boolean(e))),
  ]);

  return {
    account: [...accounts.values()][0] ?? null,
    views: views.map((r) => ({
      day: String(r.day),
      via: String(r.via),
      views: Number(r.views),
      firstAt: iso(r.first_at) as string,
      lastAt: iso(r.last_at) as string,
    })),
    events: events.map((r) => ({
      event: String(r.event),
      props: (r.props as Record<string, unknown>) ?? null,
      at: iso(r.at) as string,
    })),
    sends: sends.map((r) => ({
      firmEmail: String(r.firm_email),
      firmName: (r.firm_name as string) ?? null,
      kind: String(r.kind),
      at: iso(r.sent_at) as string,
      tracked: Boolean(r.tracked),
      openedAt: iso(r.opened_at),
      opens: Number(r.opens ?? 0),
      openedUa: (r.opened_ua as string) ?? null,
    })),
    bumps: bumps.map((r) => ({ at: iso(r.at) as string, firms: Number(r.firms_notified) })),
    reports: reports.map((r) => ({
      claimTs: String(r.claim_ts),
      firm: String(r.firm_name),
      status: String(r.status),
      motiv: (r.motiv as string) ?? null,
      putere: (r.putere as string) ?? null,
      comentariu: (r.comentariu as string) ?? null,
      at: iso(r.created_at) as string,
    })),
    emails: emails.map((r) => ({ kind: String(r.kind), at: iso(r.sent_at) as string })),
    offers: offers.map((r) => ({
      id: Number(r.id),
      claimTs: String(r.claim_ts),
      firm: String(r.firm_name),
      valoare: r.valoare_fara_tva == null ? null : Number(r.valoare_fara_tva),
      putereKw: r.putere_kw == null ? null : Number(r.putere_kw),
      files: Array.isArray(r.files) ? r.files.length : 0,
      createdAt: iso(r.created_at) as string,
      withdrawnAt: iso(r.withdrawn_at),
      clientViews: Number(r.client_views),
      clientFirstView: iso(r.client_first_view),
    })),
    clicks: clicks.map((r) => ({
      kind: String(r.kind),
      day: String(r.day),
      firmEmail: (r.firm_email as string) ?? null,
      at: iso(r.first_at) as string,
    })),
    clickFirmNames,
    changes,
  };
}
