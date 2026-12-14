// „V-a căutat o firmă” (14 dec 2026, cerut de Radu): firma a sunat clientul și nu
// a dat de el. Apare pe pagina cererii (TriedCard din AccountLeadView) și, a doua
// zi dimineață, pleacă pe WhatsApp din rutină (lib/whatsapp-verificare, `cautat`).
//
// Semnul vine din două locuri, pentru că multe firme nu folosesc statusul (Radu:
// „pare că nu știu să folosească statusul”):
//  - statusul „Nu răspunde”, cu ora din lead_history;
//  - ultima notă a firmei („am sunat dar nu a răspuns”), cât e încă pe „De sunat”.
// O notă mai nouă care spune altceva stinge semnul: între timp s-a întâmplat ceva.
// Ora e cea la care firma a notat, nu a apelului, pe care nu-l știm.

import 'server-only';
import { db } from './db';
import { getNoAnswerMarks } from './lead-history';
import type { LeadClaim } from './sheets';

export interface FirmTried {
  at: string;
  /** „ pe 7 decembrie, la ora 09:29”, cu spațiul din față; gol când nici ziua nu e sigură. */
  when: string;
  /** Doar ziua, pentru WhatsApp: „ pe 7 decembrie”. */
  day: string;
}

/**
 * Cereri fără anunț, puse de mână. Cheia e ID-ul cererii.
 * 2 nov: clientul a lucrat deja cu altă firmă de pe cerere (Radu, 14 dec 2026).
 */
const FARA_ANUNT = new Set(['2026-11-02T18:32:50.156Z']);

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const NO_ANSWER =
  /\b(nu\s+(mi|ne|imi)?[\s-]*(a\s+|am\s+primit\s+)?(mai\s+)?raspun|neraspuns|fara\s+raspuns|nu\s+(a\s+)?(preia|preluat|ridica|ridicat)\b|telefon(ul)?\s+(e\s+|este\s+)?(inchis|oprit))/;
const SPOKE = /\b(am\s+(vorbit|discutat)|a\s+(spus|zis|revenit|sunat)|revenit\s+el|vrea|doreste)\b/;

/** Nota firmei spune că a sunat și nu a răspuns nimeni (și nimic despre o discuție). */
export function noteSaysNoAnswer(text: string): boolean {
  const t = plain(text);
  return NO_ANSWER.test(t) && !SPOKE.test(t);
}

/** Ziua și ora notei, scrise în ora României, ca ISO. */
function noteIso(date: string, time?: string): string | null {
  const guess = new Date(`${date}T${time || '12:00'}:00Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const local = Date.parse(`${guess.toLocaleString('sv-SE', { timeZone: 'Europe/Bucharest' }).replace(' ', 'T')}Z`);
  return new Date(2 * guess.getTime() - local).toISOString();
}

/**
 * Seara târziu nu mai e ora apelului, deci rămâne doar ziua; noaptea, nici ziua.
 * Notele vechi, fără oră, dau doar ziua.
 */
function describe(at: string, hasTime: boolean): FirmTried {
  const d = new Date(at);
  const tz = { timeZone: 'Europe/Bucharest' } as const;
  const time = d.toLocaleTimeString('ro-RO', { ...tz, hour: '2-digit', minute: '2-digit' });
  const hour = Number(time.slice(0, 2));
  if (hour < 8) return { at, when: '', day: '' };
  const day = ` pe ${d.toLocaleDateString('ro-RO', { ...tz, day: 'numeric', month: 'long' })}`;
  return { at, when: hasTime && hour < 21 ? `${day}, la ora ${time}` : day, day };
}

/**
 * Revendicările unde firma a căutat clientul și nu a dat de el, după `claimTs`.
 * Iese din listă când clientul spune că au vorbit („nu m-a sunat” nu o scoate:
 * exact omul ăla trebuie să afle că a fost căutat).
 */
export async function getFirmTries(claims: LeadClaim[]): Promise<Map<string, FirmTried>> {
  const held = claims.filter(
    (c) =>
      c.approvedAt &&
      !c.releasedAt &&
      !FARA_ANUNT.has(c.leadId) &&
      (c.firmStatus === 'nu_raspunde' || (c.firmStatus === 'de_sunat' && c.firmNotes.length > 0)),
  );
  const out = new Map<string, FirmTried>();
  if (held.length === 0) return out;
  const ids = held.map((c) => c.timestamp);
  const [marks, spoke] = await Promise.all([
    getNoAnswerMarks(ids),
    db()`
      SELECT claim_ts, max(created_at) AS at FROM client_firm_reports
      WHERE claim_ts = ANY(${ids}) AND status <> 'nesunat' GROUP BY claim_ts
    `.then((rows) => new Map(rows.map((r) => [String(r.claim_ts), new Date(r.at as string).toISOString()]))),
  ]);
  for (const c of held) {
    const note = c.firmNotes
      .map((n) => ({ at: noteIso(n.date, n.time), hasTime: Boolean(n.time), noAnswer: noteSaysNoAnswer(n.text) }))
      .filter((n): n is typeof n & { at: string } => n.at !== null)
      .sort((a, b) => a.at.localeCompare(b.at))
      .at(-1);
    const mark = c.firmStatus === 'nu_raspunde' ? marks.get(c.timestamp) : undefined;
    let tried: FirmTried | null = null;
    if (note?.noAnswer && (!mark || note.at > mark)) tried = describe(note.at, note.hasTime);
    else if (mark && (!note || note.noAnswer || note.at <= mark)) tried = describe(mark, true);
    if (tried && !((spoke.get(c.timestamp) ?? '') > tried.at)) out.set(c.timestamp, tried);
  }
  return out;
}
