// Emailurile raportului de prosumator: confirmarea către om (cu linkul de
// încărcare, a doua șansă dacă n-avea factura la el) și anunțul către Radu.
// Niciunul nu e `essential`: în pauza de emailuri nu pleacă, iar cererea rămâne
// salvată și vizibilă în /admin/rapoarte-prosumator.

import 'server-only';
import { PORTAL_BASE_URL, escapeHtml, sendEmail } from './email';
import { REPLY_TO, button, emailFrame, p } from './email-client';
import type { Raport } from './raport-prosumator';

const ADMIN_TO = () => process.env.LISTING_NOTIFICATION_EMAIL || 'radu.cimpian94@gmail.com';

export function linkIncarcare(id: string, token: string): string {
  return `${PORTAL_BASE_URL}/raport-prosumator?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}#fisiere`;
}

const FOOTER =
  'Primiți acest mesaj pentru că ați cerut raportul de prosumator pe instalatori-fotovoltaice.ro. Dacă nu mai doriți raportul, răspundeți la acest email și ștergem tot.';

export async function sendRaportConfirmare(raport: Raport, token: string) {
  const body =
    raport.status === 'asteptare'
      ? p('Bună ziua,') +
        p(
          'Cele 20 de rapoarte gratuite din această rundă s-au ocupat, așa că v-am trecut pe lista de așteptare. Vă scriem pe adresa aceasta când deschidem locuri noi.',
        ) +
        p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.')
      : p('Bună ziua,') +
        p(
          'V-am rezervat unul din cele 20 de rapoarte gratuite. Ca să-l facem, avem nevoie de ultima factură de curent și, dacă aveți, de o captură din aplicația invertorului cu producția pe luna trecută.',
        ) +
        p(
          'Dacă le-ați încărcat deja, nu mai trebuie să faceți nimic. Dacă nu, le puteți încărca oricând de aici:',
        ) +
        button(linkIncarcare(raport.id, token), 'Încarc factura') +
        p(
          'Raportul vine pe email în cel mult 5 zile lucrătoare de la factură. Factura o folosim doar pentru raport și nu o trimitem firmelor de instalare.',
        ) +
        p('Dacă aveți întrebări, răspundeți la acest email. Îl citește un om.');

  const result = await sendEmail({
    to: raport.email,
    subject:
      raport.status === 'asteptare'
        ? 'Raportul de prosumator: sunteți pe lista de așteptare'
        : 'Raportul de prosumator: v-am rezervat locul',
    html: emailFrame(body, FOOTER),
    replyTo: REPLY_TO,
  });
  if (!result.ok) console.warn('[raport-prosumator] confirmare netrimisă:', result.reason);
  return result;
}

function rand(label: string, value: string) {
  return `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;font-size:13px;white-space:nowrap">${label}</td><td style="padding:4px 0;font-size:14px;color:#111827">${value}</td></tr>`;
}

/** `motiv`: „nou” la cererea nouă, „gata” când a venit și factura. */
export async function sendRaportAnuntAdmin(raport: Raport, motiv: 'nou' | 'gata', locuri: number) {
  const titlu =
    motiv === 'gata'
      ? 'Raport prosumator: factura a venit, se poate face'
      : raport.status === 'asteptare'
        ? 'Raport prosumator: cerere nouă pe lista de așteptare'
        : `Raport prosumator: loc rezervat (mai sunt ${locuri})`;
  const tipuri = raport.fisiere.map((f) => f.tip);
  const html = `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;border:1px solid #e5e7eb;padding:20px 24px">
    <h1 style="margin:0 0 12px;font-size:18px;color:#111827">${escapeHtml(titlu)}</h1>
    <table style="border-collapse:collapse;width:100%">
      ${rand('Email', escapeHtml(raport.email))}
      ${rand('Sistem', raport.putereKw ? `${raport.putereKw} kW` : 'putere necunoscută')}
      ${rand('Zona', escapeHtml([raport.localitate, raport.judet].filter(Boolean).join(', ') || '-'))}
      ${rand('Fișiere', `factură: ${tipuri.filter((t) => t === 'factura').length} · invertor: ${tipuri.filter((t) => t === 'invertor').length}`)}
      ${raport.sursa ? rand('Sursa', escapeHtml(raport.sursa)) : ''}
    </table>
    <p style="margin:16px 0 0"><a href="${PORTAL_BASE_URL}/admin/rapoarte-prosumator" style="color:#1d4ed8">Deschide /admin/rapoarte-prosumator</a></p>
  </div></body></html>`;
  const result = await sendEmail({ to: ADMIN_TO(), subject: titlu, html });
  if (!result.ok) console.warn('[raport-prosumator] anunț admin netrimis:', result.reason);
}
