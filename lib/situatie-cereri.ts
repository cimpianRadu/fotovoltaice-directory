// Situația cererilor, pe cerere, într-un singur loc (7 dec 2026, cerut de Radu:
// „ne încurcăm grav aici, vreau un board unde să văd, pentru fiecare cerere,
// care e statusul, ce a zis pe email, ce a zis pe WhatsApp, dacă îl flag-uim
// să-l închidem, dacă ne-a dat o firmă din afara platformei”).
//
// Doar citire. Pune lângă cerere: firmele (cu oferta și renunțarea), emailurile
// automate (BB „ofertă bună?”, AZ/BC „mai căutați?”) și răspunsul din AT,
// notele clientului din CRM, mesajele WhatsApp (client_events) și răspunsurile
// notate. Din ele scoate semnalele de mai jos; închiderea rămâne la Radu.
//
// AT ține doar ULTIMUL răspuns al clientului pe email/link; cele vechi se văd în
// notele din CRM („Clientul a răspuns în email…”), pe care le arătăm și pe ele.

import 'server-only';
import { getClaims, getLeadsSince, isLeadClosed, isLeadHidden, isLeadInformez, type LeadClaim, type NewLead } from './sheets';
import { CONTACTED_STATUSES, firmDisplayName } from './verificare-status';
import { classifyClosingText, normalizeRo } from './inchideri-rules';
import { getWhatsappThreads, type WhatsappThread } from './whatsapp-tracking';

export const SITUATIE_DE_LA = '2026-09-01T00:00:00.000Z';

/** „Necontactat de noi” doar pe cererile mai vechi de atât: cele noi încă sunt la firme. */
export const NECONTACTAT_DUPA_ZILE = 10;

export type Flag =
  | 'comision'
  | 'de_inchis'
  | 'firma_afara'
  | 'de_aflat_firma'
  | 'contradictie'
  | 'vrea_oferte'
  | 'necontactat'
  | 'fara_raspuns'
  | 'decide';

export const FLAG_META: Record<Flag, { label: string; hint: string; tone: string }> = {
  comision: {
    label: 'Posibil comision',
    hint: 'clientul a numit o firmă care a revendicat cererea la noi, sau a ales fără nume și singura ofertă e de la noi',
    tone: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  de_inchis: {
    label: 'De închis',
    hint: 'clientul a spus că a ales sau a renunțat, dar cererea e încă deschisă',
    tone: 'bg-red-100 text-red-900 border-red-300',
  },
  firma_afara: {
    label: 'Firmă numită',
    hint: 'clientul a spus cu ce firmă a lucrat (de verificat dacă e de pe platformă)',
    tone: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  de_aflat_firma: {
    label: 'De aflat firma',
    hint: 'a ales o firmă, dar n-a spus care',
    tone: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  contradictie: {
    label: 'Contradicție',
    hint: 'clientul zice că nu l-a contactat nimeni, dar o firmă a marcat discuții/ofertă',
    tone: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300',
  },
  vrea_oferte: {
    label: 'Încă vrea oferte',
    hint: 'ultimul lucru spus de client: încă vrea oferte, l-a sunat nimeni sau n-a găsit; de trimis firmelor',
    tone: 'bg-teal-100 text-teal-900 border-teal-300',
  },
  necontactat: {
    label: 'Necontactat de noi',
    hint: 'cerere deschisă, mai veche de 10 zile, cu firmă pe ea; n-a primit de la noi niciun email de verificare și niciun WhatsApp',
    tone: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  fara_raspuns: {
    label: 'Fără răspuns',
    hint: 'l-am întrebat (email sau WhatsApp) și n-a răspuns nicăieri',
    tone: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  decide: {
    label: 'Încă decide / vrea oferte',
    hint: 'ultimul lucru spus de client: se decide, încă vrea oferte, amână',
    tone: 'bg-violet-100 text-violet-900 border-violet-300',
  },
};

export const FLAG_ORDER: Flag[] = [
  'comision',
  'de_inchis',
  'contradictie',
  'vrea_oferte',
  'de_aflat_firma',
  'firma_afara',
  'necontactat',
  'decide',
  'fara_raspuns',
];

export interface SituatieFirm {
  name: string;
  status: LeadClaim['firmStatus'];
  claimedAt: string;
  offeredAt: string;
  releasedAt: string;
  releaseReason: string;
}

export interface SituatieEvent {
  at: string;
  /** Cine vorbește: noi, clientul, firma. */
  who: 'noi' | 'client' | 'firma';
  canal: 'email' | 'whatsapp' | 'link' | 'crm';
  text: string;
}

export interface SituatieRow {
  lead: NewLead;
  open: boolean;
  firms: SituatieFirm[];
  email: SituatieEvent[];
  whatsapp: SituatieEvent[];
  /** Ce a spus clientul cel mai recent, oriunde. */
  ultimaVorba: SituatieEvent | null;
  flags: Flag[];
  /** De ce are flag-urile, pe scurt. */
  motive: string[];
  /** Pasul următor, într-o propoziție, după primul semnal. */
  actiune: string;
  /** Firma pe care a numit-o clientul (pe email, link sau WhatsApp), dacă a numit una. */
  firmaNumita: string | null;
  /** Din ea, firma de pe cerere (de la noi) recunoscută în text: posibil comision. */
  firmaDeLaNoi: string | null;
}

const AT_LABELS: Record<string, string> = {
  semnat: 'a semnat',
  decid: 'se decide',
  'altafirma-altundeva': 'a ales altă firmă',
  'altafirma-renuntat': 'renunță',
  altafirma: 'altă firmă',
  necontactat: 'nu l-a contactat nimeni',
  activa: 'încă vrea oferte',
  aleasa: 'a ales o firmă',
  renunt: 'nu mai vrea',
  gata: 'e gata (și-a actualizat cererea)',
  astept: 'încă așteaptă',
};

const CLOSING_AT = new Set(['altafirma-altundeva', 'altafirma-renuntat', 'aleasa', 'renunt']);
const DECIDING_AT = new Set(['decid', 'activa', 'astept', 'gata']);
/** Răspunsurile de pe link după care clientul încă vrea oferte (8 dec 2026, cerut de Radu). */
const WANTS_AT = new Set(['activa', 'astept', 'gata', 'necontactat']);
/** Același lucru spus cu vorbele lui (pe WhatsApp, în notele din cont), fără diacritice. */
const WANTS_TEXT =
  /(inca (caut|astept|vreau|doresc|sunt interesat|cautam|asteptam)|mai (caut|cautam)|caut (inca|in continuare)|(vreau|doresc|astept|asteptam) (si )?(o |niste |alte |mai multe )?ofert|nu (m-a|ma|ne-a) (sunat|contactat)|(nu am|n-am|nu ne-a|nu mi-a) (primit|venit)|nimeni nu (m-a|ne-a)|inca vrea oferte|inca n-am gasit|inca nu am gasit)/;

// Clientul vorbește la persoana întâi; notele rutinei, la a treia (le prinde classifyClosingText).
const CLIENT_CHOSE = [
  /\bam (gasit|rezolvat|ales|semnat|montat|instalat|contractat|lucrat|optat|mers)\b/,
  /\b(e|este|s-a) rezolvat\b/,
  /\b(a ales|a montat|a instalat|a contractat|a semnat|a optat|a lucrat)\b/,
  /\bales (deja )?o firma\b/,
];
const CLIENT_GAVE_UP = [
  /\bam renuntat\b/,
  /\bm-am razgandit\b/,
  /\bnu mai (vreau|doresc|e de actualitate|este de actualitate|sunt interesat)\b/,
  /\ba renuntat\b/,
];

function clientSaysClosed(text: string): 'ales' | 'renuntat' | null {
  const t = normalizeRo(text);
  if (!t) return null;
  if (/\b(n-am|nu am|inca n-a|inca nu|n-a) (gasit|ales)\b/.test(t)) return null;
  if (CLIENT_GAVE_UP.some((r) => r.test(t))) return 'renuntat';
  if (CLIENT_CHOSE.some((r) => r.test(t))) return 'ales';
  const v = classifyClosingText(text);
  return v ? (v.outcome === 'renuntat' ? 'renuntat' : 'ales') : null;
}

const GENERIC_FIRM_WORDS = new Set(
  'energy energie energia energo solar solare solaris power group grup construct constructii instal instalatii electric electro electrica services servicii service systems system green verde casa montage montaj tech romania impex trading invest prod company srl pfa'.split(' '),
);

/** Textul spune explicit că n-a dat numele firmei (notele rutinei: „Nu spune cu ce firmă”). */
const NO_NAME = /(nu spune|fara nume|fara sa (o )?numeasca|fara s-o numeasca|n-a numit|nu a numit|n-a spus firma|nu a spus firma)/;

/** Numele firmei de pe cerere pomenit în text, dacă e. */
function claimFirmIn(text: string, firms: SituatieFirm[]): string | null {
  const t = normalizeRo(text);
  for (const f of firms) {
    // Cuvântul distinctiv din nume: „Energia Verde Casa” → „casa” nu, „verde” nu; „Enita” da.
    const key = normalizeRo(f.name)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !GENERIC_FIRM_WORDS.has(w))[0];
    if (key && t.includes(key)) return f.name;
  }
  return null;
}

/** Numele scris de client, scurtat: uneori e tot răspunsul de pe WhatsApp. */
function fmtDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'short' });
}

function cleanNamed(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 120 ? `${t.slice(0, 117)}…` : t;
}

const NOTE_FROM_CLIENT = /(clientul a raspuns|din contul clientului|raspuns pe link|clientul a confirmat|clientul a spus)/;

function parseAt(raw: string): { code: string; at: string; firma: string } | null {
  const [code = '', at = '', ...rest] = (raw || '').split(' ');
  if (!code || !at) return null;
  return { code, at, firma: rest.join(' ').trim() };
}

function noteIso(n: { date: string; time?: string }): string {
  return `${n.date}T${n.time ?? '12:00'}:00`;
}

const KIND_LABEL: Record<WhatsappThread['kind'], string> = {
  oferta: '„Ați găsit o ofertă bună?”',
  firma: '„Cu ce firmă ați lucrat?”',
  status: '„Mai căutați?”',
  cautat: '„V-a căutat o firmă”',
};

export async function getSituatie(opts: { toate?: boolean } = {}): Promise<SituatieRow[]> {
  const [leads, claims, threads] = await Promise.all([
    getLeadsSince(new Date(0)),
    getClaims(),
    getWhatsappThreads(),
  ]);
  return computeSituatie(leads, claims, threads, opts);
}

/**
 * Același calcul, pe date deja citite: „Toate cererile” are cererile și
 * revendicările încărcate, deci aduce doar firele de WhatsApp (o interogare Neon).
 * Întoarce doar cererile cu ceva de arătat (firmă, email sau WhatsApp de la noi).
 */
export function computeSituatie(
  leads: NewLead[],
  claims: LeadClaim[],
  threads: WhatsappThread[],
  opts: { toate?: boolean } = {},
): SituatieRow[] {
  const threadsBy = new Map<string, WhatsappThread[]>();
  for (const t of threads) threadsBy.set(t.leadId, [...(threadsBy.get(t.leadId) ?? []), t]);

  const rows: SituatieRow[] = [];
  for (const lead of leads) {
    if (isLeadHidden(lead)) continue;
    if (!opts.toate && lead.timestamp < SITUATIE_DE_LA) continue;
    const mine = claims.filter((c) => c.leadId === lead.timestamp).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    const wa = (threadsBy.get(lead.timestamp) ?? []).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    const emailSent = Boolean(lead.verificareStatusLa || lead.verificareTrimisaLa);
    if (mine.length === 0 && wa.length === 0 && !emailSent) continue;

    const seen = new Set<string>();
    const firms: SituatieFirm[] = mine
      .map((c) => ({
        name: firmDisplayName(c),
        status: c.firmStatus,
        claimedAt: c.timestamp,
        offeredAt: c.offeredAt,
        releasedAt: c.releasedAt,
        releaseReason: c.releaseReason,
      }))
      .filter((f) => !seen.has(f.name) && seen.add(f.name));

    // ── Email (și link) ──
    const email: SituatieEvent[] = [];
    if (lead.verificareTrimisaLa)
      email.push({ at: lead.verificareTrimisaLa, who: 'noi', canal: 'email', text: '„Mai căutați oferte?”' });
    if (lead.verificareRetrimisaLa)
      email.push({ at: lead.verificareRetrimisaLa, who: 'noi', canal: 'email', text: '„Mai căutați oferte?” (a doua oară)' });
    if (lead.verificareStatusLa)
      email.push({ at: lead.verificareStatusLa, who: 'noi', canal: 'email', text: '„Ați găsit o ofertă bună?”' });
    const at = parseAt(lead.raspunsClient);
    const clientNotes = lead.notes.filter((n) => NOTE_FROM_CLIENT.test(normalizeRo(n.text)));
    for (const n of clientNotes)
      email.push({ at: noteIso(n), who: 'client', canal: 'crm', text: n.text.replace(/\s+/g, ' ').trim() });
    // AT e mai nou decât notele când clientul a răspuns din nou (ex. „necontactat” după o notă din cont).
    if (at && !clientNotes.some((n) => n.date >= at.at.slice(0, 10)))
      email.push({
        at: at.at,
        who: 'client',
        canal: 'link',
        text: `${AT_LABELS[at.code] ?? at.code}${at.firma ? `: ${at.firma}` : ''}`,
      });
    email.sort((a, b) => a.at.localeCompare(b.at));

    // ── WhatsApp ──
    const whatsapp: SituatieEvent[] = [];
    for (const t of wa) {
      whatsapp.push({ at: t.sentAt, who: 'noi', canal: 'whatsapp', text: KIND_LABEL[t.kind] });
      if (t.revenire) whatsapp.push({ at: t.revenire.at, who: 'noi', canal: 'whatsapp', text: 'Revenire' });
      if (t.ultimulAt) whatsapp.push({ at: t.ultimulAt, who: 'noi', canal: 'whatsapp', text: 'Ultimul mesaj' });
      if (t.firmAnswer)
        whatsapp.push({ at: t.firmAnswer.at, who: 'client', canal: 'link', text: `Firma aleasă: ${t.firmAnswer.firma}` });
    }
    const reply = wa.map((t) => t.reply).find(Boolean) ?? null;
    if (reply) whatsapp.push({ at: reply.la, who: 'client', canal: 'whatsapp', text: reply.text });
    whatsapp.sort((a, b) => a.at.localeCompare(b.at));

    const clientSaid = [...email, ...whatsapp].filter((e) => e.who === 'client').sort((a, b) => a.at.localeCompare(b.at));
    const ultimaVorba = clientSaid.at(-1) ?? null;

    // ── Semnale ──
    const open = !isLeadClosed(lead.crmStatus);
    const flags = new Set<Flag>();
    const motive: string[] = [];
    const activeFirms = firms.filter((f) => !f.releasedAt);
    const offerFirms = activeFirms.filter((f) => f.status === 'ofertat' || f.status === 'castigat' || f.offeredAt);

    const named: string[] = [];
    if (at?.code === 'semnat' && at.firma) named.push(at.firma);
    for (const t of wa) if (t.firmAnswer?.firma) named.push(t.firmAnswer.firma);
    // Notele scrise din răspunsul pe email: „a ales firma „Electroconsul””.
    for (const n of clientNotes) {
      const m = n.text.match(/a ales firma\s+[„"]([^”"]+)[”"]/i);
      if (m) named.push(m[1]);
    }
    // Notele rutinei care adaugă numele mai târziu: „… Firma: „EnergyFix srl””.
    const later = reply?.text.match(/\bfirma:\s*[„"]([^”"]+)[”"]/i);
    if (later) named.push(later[1]);
    if (
      reply &&
      !later &&
      reply.faraFirma === false &&
      !NO_NAME.test(normalizeRo(reply.text)) &&
      (clientSaysClosed(reply.text) === 'ales' || wa.some((t) => t.kind === 'firma') || lead.crmStatus === 'altundeva')
    )
      named.push(reply.text);
    let ourFirm: string | null = null;
    let ourFirmSaid = '';
    for (const n of named) {
      if (ourFirm) break;
      ourFirm = claimFirmIn(n, firms);
      if (ourFirm) ourFirmSaid = cleanNamed(n);
    }
    if (lead.crmStatus !== 'castigata') {
      if (ourFirm) {
        flags.add('comision');
        motive.push(`clientul a scris „${ourFirmSaid.slice(0, 60)}”, potrivit cu ${ourFirm}, care a revendicat cererea`);
      } else if (named.length) {
        flags.add('firma_afara');
        motive.push(
          firms.length
            ? `numele spus de client nu se potrivește cu nicio firmă de pe cerere (${firms.map((f) => f.name).join(', ')})`
            : 'clientul a spus o firmă, iar pe cerere nu e nicio firmă de la noi',
        );
      }
    }

    const closingByEmail = at && CLOSING_AT.has(at.code) ? at : null;
    const closingByWa = reply ? clientSaysClosed(reply.text) : null;
    const saysClosed = Boolean(closingByEmail || closingByWa || reply?.faraFirma === true || named.length);
    if (open && saysClosed) {
      flags.add('de_inchis');
      motive.push(
        closingByEmail
          ? `pe email/link: ${AT_LABELS[closingByEmail.code] ?? closingByEmail.code}`
          : `pe WhatsApp: ${closingByWa === 'renuntat' ? 'a renunțat' : 'a ales'}`,
      );
    }
    const choseNoName =
      !named.length &&
      ((closingByEmail && closingByEmail.code !== 'altafirma-renuntat' && closingByEmail.code !== 'renunt') ||
        closingByWa === 'ales' ||
        reply?.faraFirma === true ||
        (reply && NO_NAME.test(normalizeRo(reply.text))));
    if (choseNoName && lead.crmStatus !== 'renuntat') {
      flags.add('de_aflat_firma');
      if (offerFirms.length === 1 && lead.crmStatus !== 'castigata') {
        flags.add('comision');
        motive.push(`singura ofertă de la noi: ${offerFirms[0].name}; de întrebat dacă a ales-o`);
      }
    }

    if (at?.code === 'necontactat' && activeFirms.some((f) => (CONTACTED_STATUSES as readonly string[]).includes(f.status))) {
      flags.add('contradictie');
      motive.push(
        `zice că nu l-a contactat nimeni, dar ${activeFirms
          .filter((f) => (CONTACTED_STATUSES as readonly string[]).includes(f.status))
          .map((f) => f.name)
          .join(', ')} a marcat discuții/ofertă`,
      );
    }

    const askedByUs = emailSent || wa.length > 0;
    const varsta = Date.now() - Date.parse(lead.timestamp);
    if (open && activeFirms.length > 0 && !askedByUs && clientSaid.length === 0 && !isLeadInformez(lead) && varsta > NECONTACTAT_DUPA_ZILE * 86_400_000) {
      flags.add('necontactat');
    }
    if (flags.has('necontactat'))
      motive.push(
        `${activeFirms.length === 1 ? 'o firmă' : `${activeFirms.length} firme`} pe ea, intrată acum ${Math.floor(varsta / 86_400_000)} zile; niciun email de verificare, niciun WhatsApp`,
      );
    if (open && askedByUs && clientSaid.length === 0) {
      flags.add('fara_raspuns');
      const pe = [
        emailSent && 'email',
        wa.length > 0 && `WhatsApp (${wa.map((t) => KIND_LABEL[t.kind]).join(', ')})`,
      ].filter(Boolean);
      motive.push(`întrebat pe ${pe.join(' și ')}; niciun răspuns pe link, email sau WhatsApp`);
    }
    // Încă vrea oferte: după ultimul lucru spus, pe oricare canal.
    let wants: string | null = null;
    if (open && !saysClosed && ultimaVorba) {
      const said = normalizeRo(ultimaVorba.text);
      const replyKind = reply ? wa.find((t) => t.reply === reply)?.kind : undefined;
      if (ultimaVorba.canal === 'link' && at && ultimaVorba.at === at.at && WANTS_AT.has(at.code))
        wants = `pe link, ${AT_LABELS[at.code]}`;
      else if (WANTS_TEXT.test(said)) wants = `${ultimaVorba.canal === 'whatsapp' ? 'pe WhatsApp' : 'în cont/email'}, a spus că încă caută`;
      else if (ultimaVorba.canal === 'whatsapp' && replyKind === 'status' && /^da\b/.test(said))
        wants = 'pe WhatsApp, „da” la „Mai căutați?”';
      else if (ultimaVorba.canal === 'whatsapp' && replyKind === 'oferta' && /^nu\b/.test(said))
        wants = 'pe WhatsApp, „nu” la „Ați găsit o ofertă bună?”';
    }
    if (wants) {
      flags.add('vrea_oferte');
      motive.push(`ultimul răspuns (${fmtDay(ultimaVorba!.at)}): ${wants}`);
    }
    if (open && !saysClosed && clientSaid.length > 0 && !wants) {
      const decidingAt = at && DECIDING_AT.has(at.code);
      if (decidingAt || reply) {
        flags.add('decide');
        motive.push(
          decidingAt
            ? `pe link: ${AT_LABELS[at.code] ?? at.code}`
            : 'a răspuns pe WhatsApp fără să spună că a ales sau a renunțat',
        );
      }
    }

    const ordered = FLAG_ORDER.filter((f) => flags.has(f));
    const contacted = activeFirms.filter((f) => (CONTACTED_STATUSES as readonly string[]).includes(f.status));
    const allTries = wa.some((t) => t.ultimulAt) || wa.some((t) => t.kind !== 'oferta');
    const closeAs = closingByEmail?.code === 'renunt' || closingByEmail?.code === 'altafirma-renuntat' || closingByWa === 'renuntat'
      ? '„Renunțat”'
      : '„Altundeva”';
    const actiune: Record<Flag, string> = {
      comision: ourFirm
        ? `Verifică cu ${ourFirm} lucrarea: clientul zice că a lucrat cu ei. Dacă se confirmă, e comision.`
        : `Întreabă clientul dacă a lucrat cu ${offerFirms[0]?.name ?? 'firma de pe cerere'}. Dacă da, e comision.`,
      de_inchis: `Închide cererea ca ${closeAs}.`,
      contradictie: `Întreabă ${contacted.map((f) => f.name).join(', ') || 'firma'} dacă l-a sunat cu adevărat.`,
      vrea_oferte: 'Trimite-o firmelor din județ: încă vrea oferte.',
      de_aflat_firma: 'Află cu ce firmă a lucrat.',
      firma_afara: 'Notează firma. Dacă nu e la noi, e o firmă de adus pe platformă.',
      necontactat: 'Nu i-am scris niciodată. Trimite „Mai căutați?”.',
      decide: 'Nimic acum. Revino când a spus că se decide.',
      fara_raspuns: allTries ? 'Nu mai insista: a primit toate mesajele.' : 'Așteaptă revenirea din rutină.',
    };

    rows.push({
      lead,
      open,
      firms,
      email,
      whatsapp,
      ultimaVorba,
      flags: ordered,
      motive,
      actiune: ordered.length ? actiune[ordered[0]] : open ? 'Nimic de făcut deocamdată.' : '',
      firmaNumita: named.length ? cleanNamed(named[0]) : null,
      firmaDeLaNoi: ourFirm,
    });
  }
  return rows.sort((a, b) => b.lead.timestamp.localeCompare(a.lead.timestamp));
}
