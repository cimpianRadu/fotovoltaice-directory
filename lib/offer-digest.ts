// Rezumatul către firme despre ofertele trimise prin portal (2 nov 2026). Firma nu
// primește email la fiecare acțiune a clientului, ci cel mult unul la două zile și
// doar dacă are ceva nou: clientul a deschis oferta sau i-a scris. Pleacă din cronul
// de dimineață (lib/client-notify), în fereastra de lucru.

import 'server-only';
import { clientEmailsLive, deliveredClaims, describeLead, firmDisplayName, inMessagingWindow } from './client-account';
import { recordClientEvent } from './client-events';
import { db } from './db';
import { sendEmail } from './email';
import { REPLY_TO } from './email-client';
import { offerDigestEmail, type OfferDigestItem } from './email-cont';
import { getUnsubscribedEmails } from './firm-unsubscribe';
import { unsubscribeHeaders, unsubscribePageUrl } from './firm-unsubscribe-token';
import { isProbaAccount } from './portal-auth';
import { getClaims, getDeactivatedEmailsForAlerts, getLeadsSince, getProbaClaims, isLeadClosed, isLeadHidden } from './sheets';

/** 40 de ore, nu 48: cronul nu rulează la aceeași secundă, iar luni 08:02 + miercuri 08:01 trebuie să treacă. */
const MIN_HOURS_BETWEEN = 40;
/** Cât de departe se uită la primul rezumat al unei firme. */
const LOOKBACK_DAYS = 14;

export interface OfferDigest {
  to: string;
  leadIds: string[];
  email: { subject: string; html: string };
}

/** Ce ar pleca la `now`, fără să trimită nimic. O folosește și previzualizarea din admin. */
export async function collectOfferDigests(now = new Date()): Promise<OfferDigest[]> {
  const at = now.toISOString();
  const latest = new Date(now.getTime() - MIN_HOURS_BETWEEN * 3_600_000).toISOString();
  const floor = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000).toISOString();
  // Fără tabele (înainte de migrările 029 și 031) nu e nimic de trimis.
  const rows = await db()`
    SELECT o.lead_id, o.claim_ts, o.firm_email, o.firm_name,
      (SELECT count(*)::int FROM offer_views v
        WHERE v.offer_id = o.id AND v.viewer = 'client' AND v.at > s.since AND v.at <= ${at}::timestamptz) AS opens,
      (SELECT COALESCE(json_agg(n.nota ORDER BY n.created_at), '[]'::json) FROM offer_notes n
        WHERE n.offer_id = o.id AND n.created_at > s.since AND n.created_at <= ${at}::timestamptz) AS notes
    FROM offers o
    LEFT JOIN offer_digests d ON d.firm_email = o.firm_email
    CROSS JOIN LATERAL (
      SELECT GREATEST(COALESCE(d.last_sent_at, ${floor}::timestamptz), ${floor}::timestamptz) AS since
    ) s
    WHERE o.withdrawn_at IS NULL AND (d.last_sent_at IS NULL OR d.last_sent_at <= ${latest}::timestamptz)
    ORDER BY o.created_at
  `.catch((err: unknown) => {
    console.error('[oferte] digest:', err);
    return [];
  });
  const active = rows.filter((r) => Number(r.opens) > 0 || (r.notes as string[]).length > 0);
  // Sheets se citește doar dacă are ce: în majoritatea dimineților nu e nimic nou.
  if (!active.length) return [];

  const [leads, claims, proba, off, unsubscribed] = await Promise.all([
    getLeadsSince(new Date(0)),
    getClaims(),
    getProbaClaims(),
    getDeactivatedEmailsForAlerts().then((l) => new Set(l)),
    getUnsubscribedEmails(),
  ]);
  const leadById = new Map(leads.map((l) => [l.timestamp, l]));
  const allClaims = [...claims, ...proba];

  const byFirm = new Map<string, { firmName: string; leadIds: string[]; items: OfferDigestItem[] }>();
  for (const r of active) {
    const to = String(r.firm_email).trim().toLowerCase();
    if (unsubscribed.has(to) || (off.has(to) && !isProbaAccount(to))) continue;
    const leadId = String(r.lead_id);
    const lead = leadById.get(leadId);
    // Cererea închisă sau firma care a renunțat: n-are de ce să mai afle ceva.
    if (!lead || isLeadHidden(lead) || isLeadClosed(lead.crmStatus)) continue;
    if (!deliveredClaims(allClaims, leadId).some((c) => c.timestamp === String(r.claim_ts))) continue;

    const firm = byFirm.get(to) ?? { firmName: firmDisplayName(String(r.firm_name)), leadIds: [], items: [] };
    firm.leadIds.push(leadId);
    firm.items.push({
      judet: lead.judet,
      descriere: describeLead(lead),
      opens: Number(r.opens),
      notes: r.notes as string[],
    });
    byFirm.set(to, firm);
  }

  return [...byFirm].map(([to, f]) => ({
    to,
    leadIds: f.leadIds,
    email: offerDigestEmail({ firmName: f.firmName, items: f.items, unsubscribeUrl: unsubscribePageUrl(to) }),
  }));
}

/** Trimite ce s-a adunat. Dacă un email nu pleacă, data nu se scrie și cronul reîncearcă mâine, cu tot cu ce s-a adunat. */
export async function sendOfferDigests(now = new Date(), send: typeof sendEmail = sendEmail): Promise<number> {
  if (!clientEmailsLive() || !inMessagingWindow(now)) return 0;
  let sent = 0;
  for (const d of await collectOfferDigests(now)) {
    const res = await send({
      to: d.to,
      subject: d.email.subject,
      html: d.email.html,
      replyTo: REPLY_TO,
      headers: unsubscribeHeaders(d.to),
    });
    if (!res.ok) continue;
    await db()`
      INSERT INTO offer_digests (firm_email, last_sent_at) VALUES (${d.to}, ${now.toISOString()}::timestamptz)
      ON CONFLICT (firm_email) DO UPDATE SET last_sent_at = EXCLUDED.last_sent_at
    `;
    for (const leadId of new Set(d.leadIds)) await recordClientEvent(leadId, 'email_trimis', { kind: 'digest_oferte' });
    sent++;
  }
  return sent;
}
