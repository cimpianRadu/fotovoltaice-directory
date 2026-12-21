// Emailurile contului de client (23 oct 2026). Textele trec pe la Radu înainte
// să plece (feedback_email_draft_review_before_send); le vede în /admin/cont-client.
//
// Două feluri de funcții:
//   *Email(...)   construiesc subiectul și HTML-ul, fără să trimită: le folosesc
//                 și previzualizările din admin.
//   send*(...)    trimit, doar cu CLIENT_EMAILS=on și o singură dată pe cerere și
//                 fel (tabelul client_emails). Confirmarea și codul pleacă imediat;
//                 anunțurile doar în fereastra de lucru
//                 (inMessagingWindow), altfel le trimite cronul în prima dimineață
//                 lucrătoare (lib/client-notify → sendPendingClientEmails).
//
// Formal-cald, cu „dumneavoastră”, ca restul emailurilor către clienți.

import 'server-only';
import { db } from './db';
import { a, button, emailFrame, fmtDay, p, REPLY_TO, secondaryButton } from './email-client';
import { escapeHtml, PORTAL_BASE_URL, sendEmail } from './email';
import { clientLinkUrl } from './lead-client-token';
import { accountLink } from './client-auth';
import { clientEmailsLive, describeLead, firmDisplayName, inMessagingWindow } from './client-account';
import type { NewLead } from './sheets';
import { recordClientEvent } from './client-events';
import { PHOTO_LIFT_PCT } from './lead-photos-shared';
import { dataIntrareLabel, isLuna, lunaLabel, lunaScurta } from './programare-shared';

type LeadForEmail = Pick<NewLead, 'timestamp' | 'numeContact' | 'numeCompanie' | 'email' | 'judet' | 'localitate' | 'tipLucrare' | 'putere'> & {
  /** „AAAA-LL” la „peste 3 luni”: confirmarea spune luna și când intră cererea la firme. */
  lunaMontaj?: string;
};

function greeting(lead: LeadForEmail): string {
  const name = (lead.numeContact || '').trim();
  return p(name ? `Bună ziua, ${escapeHtml(name)},` : 'Bună ziua,');
}

function leadFooter(lead: LeadForEmail): string {
  const renunt = clientLinkUrl(lead.timestamp, 'renunt');
  return `Primiți acest mesaj pentru că ați trimis o cerere pe instalatori-fotovoltaice.ro pe ${escapeHtml(fmtDay(lead.timestamp))}.
      Dacă nu mai doriți să fiți contactat, apăsați aici: <a href="${renunt}" style="color:#6b7280">nu mă mai contactați</a>.`;
}

function where(lead: LeadForEmail): string {
  const loc = (lead.localitate || '').trim();
  return loc ? `${escapeHtml(loc)}, județul ${escapeHtml(lead.judet)}` : `județul ${escapeHtml(lead.judet)}`;
}

const NO_PASSWORD = p(
  'Contul e gratuit și nu are parolă: butonul vă duce direct în el. Păstrați emailul, linkul rămâne valabil.',
);

// ---------------------------------------------------------------------------
// 1. Confirmarea, la trimiterea cererii

export function confirmationEmail(lead: LeadForEmail, link: string): { subject: string; html: string } {
  if (isLuna(lead.lunaMontaj || '')) return programataConfirmationEmail(lead, link);
  const body =
    greeting(lead) +
    p(
      `Am primit cererea dumneavoastră pentru ${escapeHtml(describeLead(lead))} în ${where(lead)}. O trimitem acum firmelor de instalare care lucrează în județ.`,
    ) +
    p(
      'Pe pagina cererii vedeți unde a ajuns: câte firme au primit-o, care au preluat-o și cum le puteți suna. Tot de acolo ne spuneți dacă v-a contactat cineva, iar dacă nu o preia nimeni, o putem trimite din nou firmelor din zonă.',
    ) +
    button(link, 'Vedeți cererea') +
    NO_PASSWORD +
    p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.');
  return { subject: 'Am primit cererea dumneavoastră', html: emailFrame(body, leadFooter(lead)) };
}

// ---------------------------------------------------------------------------
// 1a. Confirmarea la „peste 3 luni” (16 dec 2026, lib/programare-shared): luna
// aleasă, ziua în care cererea intră la firme și cele două ieșiri, „vreau oferte
// de acum” și „schimb luna”. Cererea nu pleacă la firme la trimitere.

export function programataConfirmationEmail(lead: LeadForEmail, link: string): { subject: string; html: string } {
  const luna = lead.lunaMontaj || '';
  const body =
    greeting(lead) +
    p(
      `Am primit cererea dumneavoastră pentru ${escapeHtml(describeLead(lead))} în ${where(lead)}, cu montajul din <strong>${escapeHtml(lunaLabel(luna))}</strong>.`,
    ) +
    p(
      `Pe ${escapeHtml(dataIntrareLabel(luna))}, cererea intră ca una nouă la firmele de instalare din județ, iar cele care o preiau vă sună direct. Așa aveți o lună întreagă să alegeți firma înainte de montaj.`,
    ) +
    p('V-ați hotărât mai devreme? Apăsați butonul și cererea intră la firme chiar de azi.') +
    button(clientLinkUrl(lead.timestamp, 'actualizare'), 'Vreau oferte de acum') +
    p(`Dacă se mută montajul, puteți ${a(clientLinkUrl(lead.timestamp, 'programare'), 'schimba luna')} oricând.`) +
    p(`Tot ce se întâmplă cu cererea vedeți pe ${a(link, 'pagina ei')}, fără parolă.`) +
    p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.');
  return { subject: `Montajul din ${lunaScurta(luna)}: ce urmează`, html: emailFrame(body, leadFooter(lead)) };
}

/**
 * Mesajul dinaintea intrării la firme, către cererea programată (lib/programate):
 * cu ~10 zile înainte (`aproape`) și, la așteptările lungi, la 60 de zile de la
 * ultimul semn (`lung`). Ton de ajutor, nu de verificare (Radu, 16 dec 2026: „nu
 * de acuzare”): ce pregătim pentru client, iar dacă nu s-a schimbat nimic, nu
 * trebuie să facă nimic. Butoanele duc pe /cerere/programare și /cerere/actualizare,
 * nu fac nimic la simpla deschidere.
 */
export function programataCheckinEmail(
  lead: LeadForEmail,
  kind: 'aproape' | 'lung',
): { subject: string; html: string } {
  const luna = lead.lunaMontaj || '';
  const intrare = escapeHtml(dataIntrareLabel(luna));
  const lucrare = escapeHtml(describeLead(lead));
  const judet = escapeHtml(lead.judet);
  const body =
    greeting(lead) +
    p(
      kind === 'aproape'
        ? `Se apropie montajul din ${escapeHtml(lunaLabel(luna))} pentru ${lucrare}. Pe ${intrare}, cererea dumneavoastră ajunge la firmele de instalare din județul ${judet}, iar cele care o preiau vă sună direct. Așa aveți timp să comparați ofertele și să alegeți firma potrivită.`
        : `Cererea dumneavoastră pentru ${lucrare} este pregătită pentru montajul din ${escapeHtml(lunaLabel(luna))}. Pe ${intrare} ajunge la firmele de instalare din județul ${judet}, ca să aveți o lună întreagă să alegeți firma.`,
    ) +
    p('Dacă totul a rămas la fel, nu trebuie să faceți nimic. Dacă s-a schimbat ceva între timp, potriviți cererea dintr-un click:') +
    button(clientLinkUrl(lead.timestamp, 'actualizare'), 'Vreau oferte mai devreme') +
    `<div style="text-align:center;margin:0 0 20px">
      ${secondaryButton(clientLinkUrl(lead.timestamp, 'programare'), 'Schimb luna')}
      ${secondaryButton(clientLinkUrl(lead.timestamp, 'renunt'), 'Nu mai am nevoie')}
    </div>` +
    p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.');
  const subject =
    kind === 'aproape'
      ? `Se apropie montajul din ${lunaScurta(luna)}`
      : `Montajul din ${lunaScurta(luna)}: cererea e pregătită`;
  return { subject, html: emailFrame(body, leadFooter(lead)) };
}

/**
 * Trimite mesajul dinaintea intrării la firme. Fără `sendOnce`: se poate trimite de mai multe ori pe
 * cerere, iar cadența o ține coloana BJ (lib/programate). Tot doar cu
 * CLIENT_EMAILS=on și în fereastra de lucru, ca orice email din inițiativa noastră.
 */
export async function sendProgramataCheckinEmail(lead: LeadForEmail, kind: 'aproape' | 'lung') {
  if (!clientEmailsLive() || !lead.email || isTestEmail(lead.email)) return { ok: false, reason: 'oprit' };
  if (!inMessagingWindow()) return { ok: false, reason: 'în afara ferestrei' };
  const { subject, html } = programataCheckinEmail(lead, kind);
  const res = await sendEmail({ to: lead.email, subject, html, replyTo: REPLY_TO });
  if (res.ok) await recordClientEvent(lead.timestamp, 'email_trimis', { kind: 'programare' });
  return res;
}

// ---------------------------------------------------------------------------
// 1b. Invitația în cont, trimisă de Radu din admin (24 oct 2026), pentru
// cererile de dinainte de pornirea emailurilor, care n-au primit niciun link.

export function invitationEmail(lead: LeadForEmail, link: string): { subject: string; html: string } {
  const body =
    greeting(lead) +
    p(
      `Cererea dumneavoastră pentru ${escapeHtml(describeLead(lead))} în ${where(lead)} are acum o pagină a ei, unde o puteți urmări pas cu pas.`,
    ) +
    p(
      'Acolo vedeți câte firme au primit-o, câți instalatori s-au uitat pe ea și care au preluat-o, cu numele și telefonul lor. Tot de acolo ne spuneți dacă v-a sunat cineva sau dacă oferta nu v-a convenit.',
    ) +
    button(link, 'Vedeți cererea') +
    NO_PASSWORD +
    p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.');
  return { subject: 'Urmăriți-vă cererea, gratuit', html: emailFrame(body, leadFooter(lead)) };
}

/**
 * Trimisă doar la apăsarea lui Radu, o singură dată pe cerere, și doar în
 * fereastra de lucru (luni–vineri, 08–21): e un mesaj din inițiativa noastră.
 */
export async function sendInvitationEmail(lead: LeadForEmail): Promise<{ ok: boolean; reason?: string }> {
  if (!lead.email || isTestEmail(lead.email)) return { ok: false, reason: 'fără adresă' };
  if (!inMessagingWindow()) return { ok: false, reason: 'Se poate trimite de luni până vineri, între 8 și 21.' };
  if (!(await claimSlot(lead.timestamp, 'invitatie'))) return { ok: false, reason: 'Invitația a plecat deja.' };
  const { subject, html } = invitationEmail(lead, await accountLink(lead.email, lead.timestamp));
  const res = await sendEmail({ to: lead.email, subject, html, replyTo: REPLY_TO });
  if (!res.ok) await releaseSlot(lead.timestamp, 'invitatie');
  else await recordClientEvent(lead.timestamp, 'email_trimis', { kind: 'invitatie' });
  return res;
}

// ---------------------------------------------------------------------------
// 2. O firmă a preluat cererea

export interface FirmForEmail {
  name: string;
  city: string | null;
  phone: string | null;
  profileSlug: string | null;
}

export function claimEmail(lead: LeadForEmail, firm: FirmForEmail, link: string): { subject: string; html: string } {
  const name = escapeHtml(firm.name);
  const from = firm.city ? ` din ${escapeHtml(firm.city)}` : '';
  const profile = firm.profileSlug ? a(`${PORTAL_BASE_URL}/firme/${firm.profileSlug}`, 'fișa firmei') : '';
  const body =
    greeting(lead) +
    p(`<strong>${name}</strong>${from} a preluat cererea dumneavoastră pentru ${escapeHtml(describeLead(lead))}. Are acum datele dumneavoastră și vă poate contacta.`) +
    (firm.phone
      ? p(`Dacă preferați să îi sunați dumneavoastră: <strong>${escapeHtml(firm.phone)}</strong>${profile ? ` · ${profile}` : ''}`)
      : profile
        ? p(`Despre firmă: ${profile}`)
        : '') +
    p('Pe pagina cererii vedeți toate firmele care au preluat-o și ne puteți spune dacă v-a sunat cineva:') +
    button(link, 'Vedeți cererea') +
    NO_PASSWORD;
  return { subject: `${firm.name} a preluat cererea dumneavoastră`, html: emailFrame(body, leadFooter(lead)) };
}

// ---------------------------------------------------------------------------
// 3. O firmă a trimis oferta prin platformă

export interface OfferDigestItem {
  judet: string;
  descriere: string;
  /** De câte ori a deschis clientul oferta de la ultimul rezumat. */
  opens: number;
  /** Ce a scris clientul de la ultimul rezumat. */
  notes: string[];
}

/** Rezumatul către firmă, cel mult o dată la două zile (lib/offer-digest). */
export function offerDigestEmail(o: {
  firmName: string;
  items: OfferDigestItem[];
  unsubscribeUrl: string;
}): { subject: string; html: string } {
  const single = o.items.length === 1 ? o.items[0] : null;
  const subject = single
    ? single.notes.length
      ? `Clientul din ${single.judet} v-a scris despre ofertă`
      : `Clientul din ${single.judet} a deschis oferta`
    : `Noutăți la ${o.items.length} oferte trimise prin portal`;
  const blocks = o.items
    .map((i) => {
      const opened = i.opens === 1 ? 'A deschis oferta.' : i.opens > 1 ? `A deschis oferta de ${i.opens} ori.` : '';
      const notes = i.notes
        .map(
          (n) =>
            `<div style="margin-top:8px;padding:6px 10px;border-left:3px solid #f59e0b;background:#fffbeb;color:#111827">„${escapeHtml(n).replace(/\n/g, '<br>')}”</div>`,
        )
        .join('');
      return `<div style="margin:0 0 12px;padding:12px 14px;border:1px solid #e5e7eb;border-radius:8px;font-size:14px;line-height:1.5;color:#374151"><strong style="color:#111827">${escapeHtml(i.judet)} · ${escapeHtml(i.descriere)}</strong>${opened ? `<div style="margin-top:4px">${opened}</div>` : ''}${notes}</div>`;
    })
    .join('');
  const body =
    p(`Bună ziua, ${escapeHtml(o.firmName)},`) +
    p('Noutăți de la clienții cărora le-ați trimis oferte prin portal:') +
    blocks +
    p('Vă poate ajuta când îi sunați. Detaliile cererilor sunt în portal:') +
    button(`${PORTAL_BASE_URL}/portal`, 'Deschideți portalul');
  return {
    subject,
    html: emailFrame(
      body,
      `Primiți acest rezumat pentru că ați trimis oferte prin portal, cel mult o dată la două zile și doar când există noutăți. <a href="${o.unsubscribeUrl}" style="color:#6b7280">Nu mai vreau emailuri</a>`,
    ),
  };
}

export function offerEmail(lead: LeadForEmail, firmName: string, link: string): { subject: string; html: string } {
  const body =
    greeting(lead) +
    p(
      `<strong>${escapeHtml(firmName)}</strong> v-a trimis oferta pentru ${escapeHtml(describeLead(lead))}. O găsiți pe pagina cererii, alături de celelalte oferte primite.`,
    ) +
    button(link, 'Vedeți oferta') +
    p('Pentru întrebări despre ofertă, sunați direct firma. Dacă vreți o a doua părere, răspundeți la acest email.');
  return { subject: `${firmName} v-a trimis oferta`, html: emailFrame(body, leadFooter(lead)) };
}

// ---------------------------------------------------------------------------
// 4. Codul de intrare în cont (cerut din /cont)

export function loginCodeEmail(code: string, link: string): { subject: string; html: string } {
  const body =
    p('Bună ziua,') +
    p('Codul pentru a intra în contul dumneavoastră de pe instalatori-fotovoltaice.ro este:') +
    `<p style="font-size:30px;font-weight:700;letter-spacing:6px;text-align:center;color:#111827;margin:8px 0 20px">${escapeHtml(code)}</p>` +
    p('Codul expiră în 15 minute. Puteți intra și direct, cu butonul de mai jos:') +
    button(link, 'Intrați în cont') +
    p('Dacă nu ați cerut dumneavoastră codul, ignorați acest email.');
  return {
    subject: `Codul pentru contul dumneavoastră: ${code}`,
    html: emailFrame(body, 'Primiți acest mesaj pentru că cineva a cerut intrarea în contul legat de această adresă pe instalatori-fotovoltaice.ro.'),
  };
}

// ---------------------------------------------------------------------------
// 5. Către firmă: clientul a deschis oferta

// ---------------------------------------------------------------------------
// 6. A doua zi după cerere: ce îi lipsește (16 nov 2026)
//
// Pe formularul din 12 nov, 37 din 39 de cereri au plecat fără poze. Lista din
// cont („Ca să primiți oferte potrivite”) e deja acolo; emailul doar îl aduce
// pe om la ea, o singură dată. Fără scor și fără „șanse mici” (Radu, 16 nov).

export interface MissingDetails {
  poze: boolean;
  adresa: boolean;
}

export function detailsReminderEmail(
  lead: LeadForEmail,
  missing: MissingDetails,
  link: string,
): { subject: string; html: string } {
  const items: string[] = [];
  if (missing.poze) {
    items.push(
      `<strong>Poze cu acoperișul și tabloul electric</strong>: una cu acoperișul din exterior, una cu tabloul și contorul. Din ce am văzut pe site, pozele cresc șansele de oferte cu ${PHOTO_LIFT_PCT}%.`,
    );
  }
  if (missing.adresa) {
    items.push(
      '<strong>Adresa unde se face montajul</strong>: instalatorul se uită la acoperiș din satelit (orientarea, umbrele, suprafața liberă). O vede doar firma care preia cererea, nu apare pe site.',
    );
  }
  const list = `<ul style="margin:0 0 16px;padding-left:20px;color:#374151;font-size:15px;line-height:1.6">${items
    .map((i) => `<li style="margin-bottom:8px">${i}</li>`)
    .join('')}</ul>`;
  const body =
    greeting(lead) +
    p(
      `Cererea dumneavoastră pentru ${escapeHtml(describeLead(lead))} în ${where(lead)} a ajuns la firmele din zonă. Instalatorii vă pot face o ofertă mai exactă dacă văd și:`,
    ) +
    list +
    button(link, missing.poze ? 'Adăugați pozele' : 'Adăugați adresa') +
    p('Durează un minut, se poate și de pe telefon. Dacă nu le aveți acum la îndemână, le puteți adăuga oricând de pe pagina cererii.') +
    NO_PASSWORD;
  const subject = missing.poze
    ? 'Adăugați câteva poze la cererea dumneavoastră'
    : 'Adăugați adresa montajului la cererea dumneavoastră';
  return { subject, html: emailFrame(body, leadFooter(lead)) };
}

// ---------------------------------------------------------------------------
// Trimiterea

/** Rezervă emailul: true dacă e primul de felul ăsta pe cerere și poate pleca. */
async function claimSlot(leadId: string, kind: string): Promise<boolean> {
  const rows = await db()`
    INSERT INTO client_emails (lead_id, kind) VALUES (${leadId}, ${kind})
    ON CONFLICT DO NOTHING RETURNING lead_id
  `;
  return rows.length > 0;
}

async function releaseSlot(leadId: string, kind: string): Promise<void> {
  await db()`DELETE FROM client_emails WHERE lead_id = ${leadId} AND kind = ${kind}`;
}

const isTestEmail = (email: string) => email.trim().toLowerCase().startsWith('routine-test-');

/** `anunt`: din inițiativa noastră, deci doar în fereastra de lucru. `raspuns`: la ce tocmai a făcut omul. */
type SendKind = 'raspuns' | 'anunt';

async function sendOnce(
  lead: LeadForEmail,
  kind: string,
  build: (link: string) => { subject: string; html: string },
  type: SendKind,
) {
  if (!clientEmailsLive() || !lead.email || isTestEmail(lead.email)) return { ok: false, reason: 'oprit' };
  if (type === 'anunt' && !inMessagingWindow()) return { ok: false, reason: 'în afara ferestrei' };
  if (!(await claimSlot(lead.timestamp, kind))) return { ok: false, reason: 'deja trimis' };
  const { subject, html } = build(await accountLink(lead.email, lead.timestamp));
  const res = await sendEmail({ to: lead.email, subject, html, replyTo: REPLY_TO });
  // Dacă n-a plecat, eliberăm locul, ca o încercare ulterioară să mai poată trimite.
  if (!res.ok) await releaseSlot(lead.timestamp, kind);
  else await recordClientEvent(lead.timestamp, 'email_trimis', { kind: kind.split(':')[0] });
  return res;
}

export function sendConfirmationEmail(lead: LeadForEmail) {
  return sendOnce(lead, 'confirmare', (link) => confirmationEmail(lead, link), 'raspuns');
}

export function sendClaimEmail(lead: LeadForEmail, claimTs: string, firm: FirmForEmail) {
  return sendOnce(lead, `preluare:${claimTs}`, (link) => claimEmail(lead, firm, link), 'anunt');
}

export function sendOfferEmail(lead: LeadForEmail, offerId: number, firmName: string) {
  return sendOnce(lead, `oferta:${offerId}`, (link) => offerEmail(lead, firmDisplayName(firmName), link), 'anunt');
}

/** Din inițiativa noastră, deci doar în fereastra de lucru; o dată pe cerere. */
export function sendDetailsReminderEmail(lead: LeadForEmail, missing: MissingDetails) {
  return sendOnce(lead, 'detalii', (link) => detailsReminderEmail(lead, missing, link), 'anunt');
}

export async function sendLoginCodeEmail(email: string, code: string) {
  // Pe local (aceeași bază ca producția) și înainte de pornire nu pleacă emailuri reale.
  if (!clientEmailsLive()) return { ok: false, reason: 'oprit' };
  const { subject, html } = loginCodeEmail(code, await accountLink(email));
  return sendEmail({ to: email, subject, html, replyTo: REPLY_TO, essential: true });
}
