// Cât de eficiente sunt emailurile cu cereri către firme (21 dec 2026, cerut de
// Radu: „unde ajunge și cine le deschide, ca să putem măsura”).
//
// Unitatea e perechea firmă + cerere: o firmă cu două adrese sau cu trei emailuri
// despre aceeași cerere contează o dată. Revendicarea se numără doar dacă a venit
// după primul email despre cererea aceea, deci „după email”, nu neapărat „din
// cauza lui”: firma poate intra singură pe /cereri. Revendicările date de noi
// (`manual`) nu intră.
//
// Deschiderile se știu din 12 noiembrie (primul email cu imagine), deci
// perioada nu poate începe mai devreme.

import 'server-only';
import { firmsByEmail } from './admin-cereri';
import { db } from './db';
import {
  EMAIL_CLICKS_SINCE,
  OPEN_STATE_RANK,
  openState,
  realClickAt,
  type EmailSignals,
  type LeadSendKind,
  type OpenState,
} from './lead-sends';
import { normalizeEmail } from './portal-auth';
import { getClaims, getLeadsSince, isTestLead } from './sheets';

export const OPENS_SINCE = '2026-11-12T18:00:00.000Z';

const HOUR = 3_600_000;

export interface EmailCounts {
  /** Emailuri plecate (rezumatul cu 5 cereri e un singur email). */
  emails: number;
  /** Deschise sigur, inclusiv cele cu click. */
  opened: number;
  maybe: number;
  /** Emailuri cu linkul numărat (din 21 dec 2026) și cele în care firma a apăsat pe el. */
  linked: number;
  emailClicks: number;
}

export interface FirmEmailStats extends EmailCounts {
  key: string;
  name: string;
  /** Pe adresă, ca să se vadă care e citită. */
  addresses: ({ email: string; lastSent: string } & EmailCounts)[];
  /** Cereri diferite primite pe email. */
  leads: number;
  /** Din ele, revendicate după email; în 48 h de la primul email. */
  claimed: number;
  claimed48: number;
  /** Din ele, apăsate pe /cereri de firma logată, după email. */
  clicked: number;
  /** Jumătate din deschideri au venit în cel mult atâtea ore. */
  medianHours: number | null;
  lastOpened: string | null;
  /** Ultimele cereri primite, cele noi întâi. */
  recent: { leadId: string; label: string; sentAt: string; state: OpenState; openedAt: string | null; claimedAt: string | null }[];
}

export interface OutcomeRow {
  pairs: number;
  claimed: number;
}

export interface EmailEfficiency {
  since: string;
  totals: EmailCounts & { firms: number; leads: number; pairs: number; claimed: number; claimed48: number };
  /** Perechi firmă + cerere după cum a fost deschis emailul înainte de revendicare. */
  byOpen: Record<'apasat' | 'deschis' | 'poate' | 'nedeschis', OutcomeRow>;
  byKind: ({ kind: LeadSendKind } & EmailCounts & { claimed: number })[];
  /** Toate revendicările firmelor din perioadă, oricum au aflat de cerere. */
  claims: { total: number; afterEmail: number; noEmail: number };
  firms: FirmEmailStats[];
}

interface Send {
  id: string;
  leadId: string;
  email: string;
  firm: string;
  kind: LeadSendKind;
  at: string;
  state: OpenState;
  openedAt: string | null;
  clickedAt: string | null;
}

const best = (states: OpenState[]): OpenState =>
  states.reduce((a, b) => (OPEN_STATE_RANK[b] > OPEN_STATE_RANK[a] ? b : a), 'fara-pixel' as OpenState);

/** Un email cu mai multe cereri are câte un rând pe cerere, cu același cod. */
function countEmails(sends: Send[]): EmailCounts {
  const emails = [...groupBy(sends, (s) => s.id).values()].map((l) => ({ at: l[0].at, state: best(l.map((s) => s.state)) }));
  const count = (...states: OpenState[]) => emails.filter((e) => states.includes(e.state)).length;
  return {
    emails: emails.length,
    opened: count('deschis', 'apasat'),
    maybe: count('poate'),
    linked: emails.filter((e) => e.at >= EMAIL_CLICKS_SINCE).length,
    emailClicks: count('apasat'),
  };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const list = out.get(k);
    if (list) list.push(x);
    else out.set(k, [x]);
  }
  return out;
}

export async function getEmailEfficiency(days: number | null, now = Date.now()): Promise<EmailEfficiency> {
  const wanted = days ? new Date(now - days * 24 * HOUR).toISOString() : OPENS_SINCE;
  const since = wanted > OPENS_SINCE ? wanted : OPENS_SINCE;
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

  const [rows, firstRows, clickRows, allClaims, allLeads] = await Promise.all([
    db()`SELECT lead_id, firm_email, kind, sent_at, open_token, opened_at, last_opened_at, opened_ua, clicked_at, last_clicked_at
         FROM lead_sends WHERE canal = 'email' AND sent_at >= ${since} AND open_token IS NOT NULL ORDER BY sent_at`,
    // Și emailurile de dinaintea perioadei: o revendicare de azi poate veni după unul mai vechi.
    db()`SELECT lead_id, firm_email, min(sent_at) AS first_at FROM lead_sends WHERE canal = 'email' GROUP BY lead_id, firm_email`,
    db()`SELECT lead_id, firm_email, first_at FROM lead_clicks WHERE firm_email IS NOT NULL AND first_at >= ${since}`,
    getClaims(),
    getLeadsSince(new Date(0)),
  ]);
  const leads = new Map(allLeads.filter((l) => !isTestLead(l)).map((l) => [l.timestamp, l]));
  const claims = allClaims.filter((c) => c.source !== 'manual' && leads.has(c.leadId));

  const firms = await firmsByEmail([
    ...new Set([
      ...firstRows.map((r) => String(r.firm_email)),
      ...clickRows.map((r) => String(r.firm_email)),
      ...claims.map((c) => normalizeEmail(c.email || '')).filter(Boolean),
    ]),
  ]);
  const firmOf = (email: string) => firms.get(email)?.key ?? email;
  const pairKey = (firm: string, leadId: string) => `${firm}|${leadId}`;

  // Prima revendicare a firmei pe cerere: una mai veche decât emailul o scoate din calcul.
  const claimAt = new Map<string, string>();
  for (const c of claims) {
    const email = normalizeEmail(c.email || '');
    if (!email) continue;
    const k = pairKey(firmOf(email), c.leadId);
    const known = claimAt.get(k);
    if (!known || c.timestamp < known) claimAt.set(k, c.timestamp);
  }
  const clicksBy = groupBy(clickRows, (r) => pairKey(firmOf(String(r.firm_email)), String(r.lead_id)));

  const sends: Send[] = rows
    .filter((r) => leads.has(String(r.lead_id)))
    .map((r) => {
      const at = iso(r.sent_at) as string;
      const openedAt = iso(r.opened_at);
      const signals: EmailSignals = {
        tracked: true,
        sentAt: at,
        openedAt,
        lastOpenedAt: iso(r.last_opened_at),
        openedUa: (r.opened_ua as string) ?? null,
        clickedAt: iso(r.clicked_at),
        lastClickedAt: iso(r.last_clicked_at),
      };
      return {
        id: String(r.open_token),
        leadId: String(r.lead_id),
        email: String(r.firm_email),
        firm: firmOf(String(r.firm_email)),
        kind: String(r.kind) as LeadSendKind,
        at,
        openedAt,
        clickedAt: realClickAt(signals),
        state: openState(signals),
      };
    });

  const pairs = [...groupBy(sends, (s) => pairKey(s.firm, s.leadId))]
    .map(([key, list]) => {
      const first = list[0].at;
      const claimedAt = claimAt.get(key) ?? null;
      // Ce a deschis după ce a revendicat nu spune nimic despre email.
      const before = claimedAt ? list.filter((s) => s.at <= claimedAt) : list;
      const opens = before.filter((s) => s.openedAt && (!claimedAt || s.openedAt <= claimedAt));
      const clicks = before.filter((s) => s.clickedAt && (!claimedAt || s.clickedAt <= claimedAt));
      return {
        key,
        firm: list[0].firm,
        leadId: list[0].leadId,
        first,
        claimedAt,
        // Un click de după revendicare nu contează: fără el rămâne „deschis”.
        state: (clicks.length
          ? 'apasat'
          : opens.length
            ? best(opens.map((s) => (s.state === 'apasat' ? 'deschis' : s.state)))
            : 'nedeschis') as OpenState,
        openedAt: opens.map((s) => s.openedAt as string).sort()[0] ?? null,
        lastKind: before.at(-1)?.kind ?? list[0].kind,
        clicked: (clicksBy.get(key) ?? []).some((c) => (iso(c.first_at) as string) > first),
      };
    })
    .filter((p) => !p.claimedAt || p.claimedAt > p.first);
  const in48 = (p: (typeof pairs)[number]) =>
    Boolean(p.claimedAt) && Date.parse(p.claimedAt as string) - Date.parse(p.first) <= 48 * HOUR;

  const outcome = (state: OpenState): OutcomeRow => {
    const list = pairs.filter((p) => p.state === state);
    return { pairs: list.length, claimed: list.filter((p) => p.claimedAt).length };
  };

  // Firmele cu mai multe revendicări pe aceeași cerere (a renunțat, a revenit) contează o dată.
  const firstSent = groupBy(firstRows, (r) => pairKey(firmOf(String(r.firm_email)), String(r.lead_id)));
  const claimed = [...claimAt].filter(([, at]) => at >= since);
  const afterEmail = claimed.filter(([k, at]) =>
    (firstSent.get(k) ?? []).some((r) => (iso(r.first_at) as string) < at),
  ).length;

  const sendsByFirm = groupBy(sends, (s) => s.firm);
  const pairsByFirm = groupBy(pairs, (p) => p.firm);
  const firmRows: FirmEmailStats[] = [...sendsByFirm].map(([key, list]) => {
    const mine = pairsByFirm.get(key) ?? [];
    const openedOnce = [...new Map(list.filter((s) => s.openedAt).map((s) => [s.id, s])).values()];
    return {
      key,
      name: firms.get(list[0].email)?.name ?? key,
      ...countEmails(list),
      addresses: [...groupBy(list, (s) => s.email)]
        .map(([email, l]) => ({ email, lastSent: l.at(-1)?.at as string, ...countEmails(l) }))
        .sort((a, b) => b.lastSent.localeCompare(a.lastSent)),
      leads: mine.length,
      claimed: mine.filter((p) => p.claimedAt).length,
      claimed48: mine.filter(in48).length,
      clicked: mine.filter((p) => p.clicked).length,
      medianHours: median(openedOnce.map((s) => (Date.parse(s.openedAt as string) - Date.parse(s.at)) / HOUR)),
      lastOpened: openedOnce.map((s) => s.openedAt as string).sort().at(-1) ?? null,
      recent: [...mine]
        .sort((a, b) => b.first.localeCompare(a.first))
        .slice(0, 8)
        .map((p) => {
          const lead = leads.get(p.leadId);
          return {
            leadId: p.leadId,
            label: [lead?.judet, lead?.localitate].filter(Boolean).join(', '),
            sentAt: p.first,
            state: p.state,
            openedAt: p.openedAt,
            claimedAt: p.claimedAt,
          };
        }),
    };
  });

  const claimedPairs = pairs.filter((p) => p.claimedAt);
  return {
    since,
    totals: {
      ...countEmails(sends),
      firms: sendsByFirm.size,
      leads: new Set(sends.map((s) => s.leadId)).size,
      pairs: pairs.length,
      claimed: claimedPairs.length,
      claimed48: pairs.filter(in48).length,
    },
    byOpen: { apasat: outcome('apasat'), deschis: outcome('deschis'), poate: outcome('poate'), nedeschis: outcome('nedeschis') },
    byKind: [...groupBy(sends, (s) => s.kind)]
      .map(([kind, list]) => ({
        kind: kind as LeadSendKind,
        ...countEmails(list),
        claimed: claimedPairs.filter((p) => p.lastKind === kind).length,
      }))
      .sort((a, b) => b.emails - a.emails),
    claims: { total: claimed.length, afterEmail, noEmail: claimed.length - afterEmail },
    firms: firmRows.sort((a, b) => b.emails - a.emails),
  };
}
