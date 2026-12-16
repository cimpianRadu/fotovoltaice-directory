// Cererile programate (16 dec 2026): ce face cronul și ce poate face clientul.
// Regulile de lună și de dată stau în lib/programare-shared, textele emailurilor
// în lib/email-cont (confirmarea și „rămâne luna?”).
//
// Pe scurt:
//   - la trimitere cererea nu pleacă la nimeni, stă în lista „Programate” din /cereri;
//   - pe 1 ale lunii dinainte de montaj intră în feed și la alerte, ca una nouă
//     (abonatul pe județ o ia primul, ca la orice cerere nouă);
//   - cu ~10 zile înainte, clientul primește „rămâne luna?”; la așteptările lungi,
//     și la 60 de zile de la ultimul semn al lui;
//   - clientul confirmă luna, o mută (cererea rămâne sau revine în „Programate”)
//     sau cere oferte de acum (/cerere/actualizare, care schimbă termenul).

import { revalidatePath } from 'next/cache';
import {
  filterCountyAlertRecipients,
  findSubscriptionForCounty,
  getClaims,
  getLeadSubscriptions,
  getLeadsSince,
  isLeadClosed,
  isLeadHidden,
  isTestLead,
  markLeadAlertsSent,
  markLeadPriorityUntil,
  markProgramataCheckin,
  markProgramataInFeed,
  recordClientResponse,
  setLeadLunaMontaj,
  type NewLead,
} from './sheets';
import { isValidEmail } from './portal-auth';
import { sendCountyLeadAlert } from './email';
import { sendProgramataCheckinEmail } from './email-cont';
import { logLeadSends, sentFrom } from './lead-sends';
import { recentLeadSendEmails } from './lead-recent-sends';
import { countyAlertPayloadFromLead } from './lead-alerts';
import { loadAlertPrefs } from './informez';
import { dataIntrare, isProgramata, lunaLabel, todayBucharest } from './programare-shared';

const DAY_MS = 86_400_000;
/** „Rămâne luna?” pleacă cu atâtea zile înainte de intrare. */
export const CHECKIN_APROAPE_ZILE = 10;
/** La așteptările lungi, încă un „rămâne luna?” după atâtea zile fără semn de la client. */
export const CHECKIN_LUNG_ZILE = 60;
/** Plase pentru o rulare: nu trimitem un val într-o dimineață. */
const MAX_INTRARI_PER_RUN = 20;
// Resend gratuit: 100 de emailuri pe zi pentru tot site-ul.
const MAX_CHECKINS_PER_RUN = 10;

/** Cerere programată, deschisă, reală. */
function isOpenProgramata(l: NewLead): boolean {
  return isProgramata(l) && !isLeadHidden(l) && !isLeadClosed(l.crmStatus) && !isTestLead(l);
}

/** Zile întregi între două zile calendaristice „AAAA-LL-ZZ” (b − a). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** Ziua intrării a venit. */
export function intrareDue(lead: NewLead, now: number): boolean {
  return isOpenProgramata(lead) && todayBucharest(new Date(now)) >= dataIntrare(lead.lunaMontaj);
}

/** Ultimul semn de la client sau de la noi: trimiterea, răspunsul (AT) sau ultimul check-in (BJ). */
function lastTouch(lead: NewLead): number {
  const raspuns = Date.parse((lead.raspunsClient || '').split(' ').at(-1) || '');
  return Math.max(
    Date.parse(lead.timestamp) || 0,
    Number.isFinite(raspuns) ? raspuns : 0,
    Date.parse(lead.programataCheckinLa) || 0,
  );
}

/** Ce „rămâne luna?” e scadent azi, sau null. */
export function checkinDue(lead: NewLead, now: number): 'aproape' | 'lung' | null {
  if (!isOpenProgramata(lead) || !isValidEmail(lead.email)) return null;
  const today = todayBucharest(new Date(now));
  const pana = daysBetween(today, dataIntrare(lead.lunaMontaj));
  if (pana <= 0) return null;
  if (pana <= CHECKIN_APROAPE_ZILE) {
    // O dată pe intrare: un check-in de dinainte de fereastră nu-l înlocuiește pe ăsta.
    const last = Date.parse(lead.programataCheckinLa);
    const fereastra = Date.parse(`${dataIntrare(lead.lunaMontaj)}T00:00:00Z`) - (CHECKIN_APROAPE_ZILE + 5) * DAY_MS;
    return Number.isFinite(last) && last >= fereastra ? null : 'aproape';
  }
  // Ultimul semn mai nou de 60 de zile, sau intrarea e oricum aproape: așteptăm.
  if (pana <= 30 || now - lastTouch(lead) < CHECKIN_LUNG_ZILE * DAY_MS) return null;
  return 'lung';
}

/**
 * Cererea intră în feed și la alerte. Cu abonat pe județ, el o primește rezervată,
 * iar restul firmelor o primesc după expirare, prin cronul de deblocare (ca la o
 * cerere nouă). Fără abonat, alerta pleacă la firmele cu județul bifat, minus cele
 * care au luat-o deja din „Programate” și cele care au primit un email despre ea
 * în ultimele 24 de ore.
 */
export async function intraInFeed(lead: NewLead, now = new Date()): Promise<{ firme: number; rezervataPentru: string | null }> {
  const at = now.toISOString();
  await markProgramataInFeed(lead.timestamp, at);
  revalidatePath('/cereri');

  const updated: NewLead = { ...lead, programataInFeedLa: at };
  const payload = { ...countyAlertPayloadFromLead(updated), programata: { luna: lunaLabel(lead.lunaMontaj) } };

  const subs = await getLeadSubscriptions();
  const sub = findSubscriptionForCounty(subs, lead.judet);
  if (sub) {
    const until = new Date(now.getTime() + sub.windowHours * 60 * 60 * 1000).toISOString();
    await markLeadPriorityUntil(lead.timestamp, until);
    revalidatePath('/cereri');
    const sent = await sendCountyLeadAlert({ to: sub.email, ...payload, reservedUntil: until });
    if (sent.ok) await logLeadSends(lead.timestamp, [{ email: sub.email, openToken: sent.openToken }], 'retrimitere', sub.firma);
    return { firme: sent.ok ? 1 : 0, rezervataPentru: sub.firma };
  }

  const [{ prefs, links }, claims, alreadySent] = await Promise.all([
    loadAlertPrefs(),
    getClaims(),
    recentLeadSendEmails(lead.timestamp),
  ]);
  const exclude = claims.filter((c) => c.leadId === lead.timestamp && !c.releasedAt).map((c) => c.email);
  const recipients = filterCountyAlertRecipients(prefs, lead.judet, links, exclude).filter(
    (to) => !alreadySent.has(to.trim().toLowerCase()),
  );
  if (recipients.length) {
    const results = await Promise.allSettled(recipients.map((to) => sendCountyLeadAlert({ to, ...payload })));
    await logLeadSends(lead.timestamp, sentFrom(recipients, results), 'retrimitere');
  }
  // AF: alertele au plecat, ca nicio altă rutină să nu le mai trimită o dată.
  await markLeadAlertsSent(lead.timestamp, at);
  return { firme: recipients.length, rezervataPentru: null };
}

// ── Răspunsurile clientului (/cerere/programare) ───────────────────────────

export async function confirmaLuna(lead: NewLead) {
  await recordClientResponse(lead.timestamp, 'ramane');
}

/**
 * Luna nouă. Cererea rămâne în „Programate” sau revine acolo, chiar dacă intrase
 * deja în feed. Dacă luna nouă e atât de aproape încât data intrării a trecut,
 * intră în feed pe loc.
 */
export async function mutaLuna(lead: NewLead, luna: string): Promise<{ intrataAcum: boolean }> {
  await setLeadLunaMontaj(lead.timestamp, luna);
  revalidatePath('/cereri');
  const updated: NewLead = { ...lead, lunaMontaj: luna, programataInFeedLa: '' };
  if (intrareDue(updated, Date.now())) {
    await intraInFeed(updated);
    return { intrataAcum: true };
  }
  return { intrataAcum: false };
}

// ── Cronul zilnic ───────────────────────────────────────────────────────────

export interface ProgramateDailyResult {
  intrate: string[];
  checkins: string[];
  failed: string[];
}

/**
 * Pasul „programate” din cronul zilnic. Intrările în feed merg și în weekend (sunt
 * vești pentru firme), check-in-urile către clienți doar în zile lucrătoare.
 * Cu `dry` arată ce ar face, fără să trimită și fără să scrie.
 */
export async function runProgramateDaily(
  now: number,
  opts: { dry: boolean; businessDay: boolean },
): Promise<ProgramateDailyResult> {
  const result: ProgramateDailyResult = { intrate: [], checkins: [], failed: [] };
  const leads = await getLeadsSince(new Date(0));

  for (const lead of leads.filter((l) => intrareDue(l, now)).slice(0, MAX_INTRARI_PER_RUN)) {
    const label = `${lead.judet} · ${lead.timestamp} · ${lead.lunaMontaj}`;
    if (opts.dry) {
      result.intrate.push(label);
      continue;
    }
    try {
      const r = await intraInFeed(lead, new Date(now));
      result.intrate.push(`${label} → ${r.rezervataPentru ? `rezervată ${r.rezervataPentru}` : `${r.firme} firme`}`);
    } catch (err) {
      console.error('[programate] intrare în feed:', err);
      result.failed.push(label);
    }
  }

  if (!opts.businessDay) return result;

  const due = leads
    .map((lead) => ({ lead, kind: checkinDue(lead, now) }))
    .filter((d): d is { lead: NewLead; kind: 'aproape' | 'lung' } => d.kind !== null)
    .slice(0, MAX_CHECKINS_PER_RUN);
  for (const { lead, kind } of due) {
    const label = `${lead.judet} · ${lead.timestamp} → ${lead.email} (${kind}, ${lead.lunaMontaj})`;
    if (opts.dry) {
      result.checkins.push(label);
      continue;
    }
    const res = await sendProgramataCheckinEmail(lead, kind);
    if (!res.ok) {
      result.failed.push(`${label}: ${res.reason ?? 'necunoscut'}`);
      continue;
    }
    await markProgramataCheckin(lead.timestamp, new Date(now).toISOString());
    result.checkins.push(label);
  }
  return result;
}
