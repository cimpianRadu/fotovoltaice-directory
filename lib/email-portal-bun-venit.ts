// Emailul de bun venit pentru firma care intră prima oară în portal (9 dec 2026).
//
// Până acum, la cont nou afla doar Radu (sendNewPortalAccountNotification), iar
// firma rămânea în portal fără să știe ce urmează. Cel mai ușor de ratat e
// alegerea județelor: fără ele nu pleacă nicio alertă. Emailul are deci un
// singur pas de făcut (județele, cu buton), apoi ce primește firma: telefonul
// clientului la revendicare, ce a aflat Watt AI și grila de comision.
//
// Textul și aspectul au fost aprobate de Radu pe 9 dec 2026, pe o previzualizare
// randată. Schimbările de copy trec întâi pe la el.
//
// Pleacă o singură dată pe adresă (la primul `intrat` din jurnal, vezi
// lib/portal-account) și și în timpul pauzei de emailuri (`essential`): sunt
// 1–2 pe săptămână, iar firma e chiar atunci în portal.

import { escapeHtml, PORTAL_BASE_URL, sendEmail } from './email';
import { REPLY_TO } from './email-client';
import { GRILA_COMISION } from './acorduri-shared';

const NAVY = '#1e3a5f';
const AMBER = '#f59e0b';
const TEXT = 'font-size:15px;line-height:1.6;color:#374151';
const TITLE = `font-size:17px;font-weight:700;color:${NAVY};margin:0 0 6px`;

function card(title: string, body: string, extra = ''): string {
  return `<div style="border:1px solid #e5e7eb;border-radius:12px;padding:18px;margin:0 0 14px">
        <div style="${TITLE}">${title}</div>
        <p style="${TEXT};margin:0${extra ? ' 0 10px' : ''}">${body}</p>${extra}
      </div>`;
}

/** Subiectul și HTML-ul, fără să trimită (îl folosește și previzualizarea). */
export function portalWelcomeEmail(firmName?: string): { subject: string; html: string } {
  const name = (firmName || '').trim();
  const safe = escapeHtml(name);
  const subject = name
    ? `${name}, bun venit! Un pas până la primele cereri`
    : 'Bun venit! Un pas până la primele cereri';

  const grila = GRILA_COMISION.map(
    (r) =>
      `<tr><td style="padding:6px 0;border-top:1px solid #3b5b85;color:#fcd34d;font-weight:700;white-space:nowrap">${escapeHtml(r.comision)}</td><td style="padding:6px 0 6px 12px;border-top:1px solid #3b5b85;color:#dbeafe">${escapeHtml(r.putere)}</td></tr>`,
  ).join('');

  const html = `<!DOCTYPE html>
<html lang="ro">
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="height:4px;background:${AMBER}"></div>
    <div style="padding:16px 24px;border-bottom:1px solid #e5e7eb;background:#ffffff">
      <a href="${PORTAL_BASE_URL}" style="text-decoration:none">
        <table role="presentation" style="border-collapse:collapse"><tr>
          <td style="padding:0 10px 0 0;vertical-align:middle"><img src="${PORTAL_BASE_URL}/logo.png" width="36" height="36" alt="Instalatori Fotovoltaice" style="display:block;border:0"></td>
          <td style="vertical-align:middle;font-size:18px;font-weight:700;color:${NAVY};white-space:nowrap">Instalatori Fotovoltaice</td>
        </tr></table>
      </a>
    </div>

    <div style="padding:28px 24px 8px">
      <h1 style="font-size:22px;line-height:1.3;color:${NAVY};margin:0 0 12px">${name ? `Bun venit, ${safe}!` : 'Bun venit!'}</h1>
      <p style="${TEXT};margin:0 0 16px">Contul e activ. De azi primiți cereri de la oameni și firme care vor un sistem fotovoltaic în zona dumneavoastră.</p>
      <p style="${TEXT};margin:0 0 24px">Mai e un singur pas:</p>

      <div style="border:1px solid #fcd34d;background:#fffbeb;border-radius:12px;padding:18px 18px 4px;margin:0 0 14px">
        <div style="font-size:12px;font-weight:700;color:#b45309;letter-spacing:0.05em;text-transform:uppercase;margin:0 0 6px">Durează 10 secunde</div>
        <div style="${TITLE}">Alegeți județele în care lucrați</div>
        <p style="${TEXT};margin:0 0 14px">Când intră o cerere gata de ofertă în județele alese, o primiți pe email pe loc.</p>
        <div style="margin:0 0 16px"><a href="${PORTAL_BASE_URL}/portal#alerte" style="display:inline-block;padding:12px 24px;background:${AMBER};color:#ffffff;border-radius:10px;font-size:15px;font-weight:600;text-decoration:none">Aleg județele</a></div>
      </div>

      ${card(
        'Revendicați cererea, primiți telefonul',
        'Pe fiecare cerere vedeți puterea, acoperișul, bugetul și termenul. Apăsați „Revendică” și aveți numărul clientului.',
        `<a href="${PORTAL_BASE_URL}/cereri" style="font-size:15px;font-weight:600;color:#1d4ed8;text-decoration:none">Vedeți cererile de acum →</a>`,
      )}

      ${card(
        'Watt AI vorbește cu clientul înaintea dumneavoastră',
        'Asistentul nostru îi confirmă consumul, invertorul și ce vrea să instaleze. Găsiți totul pe cerere, înainte să sunați.',
      )}

      <div style="background:${NAVY};border-radius:12px;padding:18px;margin:0 0 24px">
        <div style="font-size:17px;font-weight:700;color:#ffffff;margin:0 0 6px">Plătiți doar lucrările câștigate</div>
        <p style="font-size:15px;line-height:1.6;color:#dbeafe;margin:0 0 12px">Fără abonament, fără plată pe cerere. Comision doar la contract semnat:</p>
        <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;color:#ffffff">${grila}</table>
      </div>

      <p style="${TEXT};margin:0 0 16px">Întrebări? Răspundeți la acest email sau sunați-mă. Spor la oferte!</p>
      <p style="${TEXT};margin:0 0 20px">Radu Cîmpian<br><span style="color:#6b7280">instalatori-fotovoltaice.ro · 0751 547 174</span></p>
    </div>

    <div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
      Primiți acest mesaj pentru că v-ați creat cont în portalul instalatorilor de pe instalatori-fotovoltaice.ro.
    </div>
  </div>
</body>
</html>`;

  return { subject, html };
}

export async function sendPortalWelcomeEmail(
  email: string,
  firmName?: string,
): Promise<{ ok: boolean; reason?: string }> {
  const { subject, html } = portalWelcomeEmail(firmName);
  return sendEmail({ to: email, subject, html, replyTo: REPLY_TO, essential: true });
}
