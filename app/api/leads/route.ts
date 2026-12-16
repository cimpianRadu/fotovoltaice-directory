import { NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import {
  findSubscriptionForCounty,
  getCountyAlertRecipients,
  getLeadSubscriptions,
  markLeadAlertsSent,
  markLeadPriorityUntil,
  saveLeadToSheet,
} from '@/lib/sheets';
import { sendCountyLeadAlert } from '@/lib/email';
import { alertError } from '@/lib/alert';
import { isReadyLead } from '@/lib/lead-readiness';
import { createLeadPhotoToken } from '@/lib/lead-photos';
import { CLIENT_LEAD_COOKIE, ensureAccount, leadGrantCookie } from '@/lib/client-auth';
import { clientAccountLive, clientEmailsLive } from '@/lib/client-account';
import { sendConfirmationEmail } from '@/lib/email-cont';
import { logLeadSends, sentFrom } from '@/lib/lead-sends';
import { getCompanies } from '@/lib/utils';
import { MAX_REQUESTED_FIRMS } from '@/lib/sheets-shared';
import { cleanPhone, PHONE_ERROR } from '@/lib/phone';
import {
  getConnectionLabel,
  getFinancingLabel,
  getProjectTypeLabel,
  getRoofTypeLabel,
  getBudgetLabel,
  getCallWindowLabel,
  getTimelineLabel,
  getWorkTypeShort,
  isRetrofit,
  isSeInformeaza,
  cleanDependenta,
  cleanInvertorTip,
  cleanInvertorModel,
  getDependentaLabel,
} from '@/lib/utils-shared';
import { isLunaAleasaValida, lunaImplicita } from '@/lib/programare-shared';

// v3 lărgea destinatarii la partenerii de finanțare, dar bifa spunea „finanțare
// printr-un program", ceea ce lăsa pe dinafară tocmai creditul bancar, adică
// ruta cea mai frecventă. Politica de confidențialitate descria de la început
// domeniul corect (credit, program de sprijin sau nehotărât, cu excluderea
// fondurilor proprii), deci v4 aliniază bifa la politică, nu invers.
//
// Ce NU se schimbă: cererile pe fonduri proprii rămân în afara oricărei
// transmiteri către finanțatori, iar cele strânse sub v2 și v3 păstrează
// domeniul lor mai îngust. Consimțământul nu se extinde retroactiv, de aceea
// versiunea se scrie per cerere în coloana R. Filtrul e în lib/consent.ts.
const CONSENT_VERSION = 'v4-2026-08-17';

/**
 * Firmele cerute de client, ca nume din director. Formularul trimite slug-uri
 * (`firme`), din 21 aug 2026 până la MAX_REQUESTED_FIRMS deodată: până atunci
 * singura cale de a cere trei firme era să trimiți trei cereri, iar un client din
 * Sibiu exact asta a făcut. Numele se rezolvă aici, nu în browser, ca în Sheet
 * să nu intre niciodată text liber. Un formular vechi din cache mai poate
 * trimite `preselectedCompany` ca nume: îl acceptăm doar dacă e în director.
 */
function resolveRequestedFirms(body: { firme?: unknown; preselectedCompany?: unknown }): string[] {
  const companies = getCompanies();
  const slugs = Array.isArray(body.firme)
    ? body.firme.filter((s): s is string => typeof s === 'string').slice(0, MAX_REQUESTED_FIRMS)
    : [];
  const names = slugs
    .map((slug) => companies.find((c) => c.slug === slug)?.name)
    .filter((n): n is string => Boolean(n));
  if (!names.length && typeof body.preselectedCompany === 'string') {
    const legacy = body.preselectedCompany.trim();
    if (companies.some((c) => c.name === legacy)) names.push(legacy);
  }
  return names;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    // numeCompanie is optional — residential leads have no company name.
    const { numeContact, email, telefon, tipProiect, judet, gdpr } = body;

    // `field` = atributul name al controlului din formular: LeadForm scrollează
    // și focusează direct câmpul vinovat, mesajul rămâne și în toast.
    const missingBase =
      (!numeContact && 'numeContact') || (!email && 'email') || (!telefon && 'telefon') ||
      (!tipProiect && 'tipProiect') || (!judet && 'judet') || null;
    if (missingBase) {
      return NextResponse.json(
        { error: 'Toate câmpurile obligatorii trebuie completate.', field: missingBase },
        { status: 400 }
      );
    }

    // Aceeași verificare ca în formular (lib/phone), și pentru un formular vechi
    // din cache care n-o are. În Sheet intră numărul în forma curată.
    const telefonCurat = cleanPhone(String(telefon));
    if (!telefonCurat) {
      return NextResponse.json({ error: PHONE_ERROR, field: 'telefon' }, { status: 400 });
    }
    body.telefon = telefonCurat;

    // Finanțarea, termenul și puterea sunt obligatorii din 18 aug 2026, cu
    // răspuns onest de „nu știu" la fiecare. Motivul e măsurat pe cererile din
    // era formularului relaxat: cine sare peste pasul 4 nu mai completează
    // niciodată, iar cererea ajunge la firme fără exact ce întreabă ele prima
    // dată. Restul (acoperiș, consum, suprafață, fazare, stocare, wallbox,
    // localitate) rămâne opțional.
    // Din 17 aug 2026 cererea se trimite cu setul minim vandabil, iar detaliile
    // se strâng după trimitere, prin /api/leads/enrich, pe ecranul de
    // confirmare. Motivul e măsurat: din 182 de afișări ale formularului în
    // 30 de zile au ieșit 29 de cereri, deci 84% abandonau peretele de 15
    // câmpuri obligatorii. Un lead cu nume, telefon și județ e contactabil;
    // unul abandonat nu e nimic.
    //
    // În Sheet, câmpurile necompletate rămân celule goale — la fel ca vechea
    // bifă „Nu știu". Tot ce citește în aval (feedul /cereri, LeadCard,
    // lib/lead-match) tratează deja golul ca lipsă, nu ca eroare.
    // Listele au „nu știu" printre opțiuni, deci aici cerem doar să existe un
    // răspuns. Un formular vechi din cache poate trimite fără ele, de aceea
    // verificarea e și pe server, cu `field` pentru focus.
    const missingDetail =
      (!body.finantare && 'finantare') ||
      (!body.buget && 'buget') ||
      (!body.termen && 'termen') ||
      (!body.tipAcoperis && 'tipAcoperis') ||
      (!body.bransament && 'bransament') ||
      (!body.tipLucrare && 'tipLucrare') ||
      null;
    if (missingDetail) {
      return NextResponse.json(
        {
          error: {
            finantare: 'Alegeți cum finanțați investiția (sau „Nu știu încă").',
            buget: 'Alegeți un buget orientativ (sau „Nu știu încă").',
            termen: 'Alegeți cât de repede vreți instalarea (sau „Deocamdată mă informez").',
            tipAcoperis: 'Alegeți tipul de acoperiș (sau „Altul / nu știu").',
            bransament: 'Spuneți dacă există branșament electric (sau „Nu știu").',
            tipLucrare: 'Alegeți ce lucrare vă trebuie.',
          }[missingDetail],
          field: missingDetail,
        },
        { status: 400 },
      );
    }

    // Puterea e câmp liber, deci n-are „nu știu" în listă: vine ori cifra, ori
    // bifa care dezactivează inputul. În Sheet, bifa rămâne celulă goală —
    // coloana I e numerică peste tot în aval (/cereri, lib/lead-match).
    if (!body.putere && !body.putereNecunoscuta) {
      return NextResponse.json(
        { error: 'Completați puterea dorită sau bifați „Nu știu".', field: 'putere' },
        { status: 400 },
      );
    }

    if (!gdpr && gdpr !== 'on') {
      return NextResponse.json(
        { error: 'Trebuie să acceptați prelucrarea datelor personale.', field: 'gdpr' },
        { status: 400 }
      );
    }

    // Versiunea textului de consimțământ acceptat — dovadă GDPR per lead.
    // „Cât depinde proiectul de finanțare?” (16 nov 2026): doar cele trei
    // valori și doar la finanțarea prin program. Nu e cerută și pe server: un
    // formular vechi din cache, fără întrebare, ar rămâne blocat.
    body.dependentaFinantare = cleanDependenta(body.dependentaFinantare, body.finantare);
    // Invertorul existent (19 nov 2026): la „doar baterie”, extindere și „Baterii prin AFM”.
    // Obligatoriu doar în formular, din același motiv ca mai sus.
    body.invertorTip = cleanInvertorTip(body.invertorTip, body.tipLucrare, body.finantare);
    body.invertorModel = cleanInvertorModel(body.invertorModel, body.tipLucrare, body.finantare);
    // Luna montajului, doar la „peste 3 luni” (16 dec 2026): cererea stă în
    // „Programate” și intră în feed cu o lună înainte (lib/programare-shared).
    // Un formular vechi din cache trimite fără ea: atunci punem 3 luni de azi.
    const programata = (body.termen || '').trim() === 'peste-3-luni';
    body.lunaMontaj = programata
      ? isLunaAleasaValida((body.lunaMontaj || '').trim())
        ? body.lunaMontaj.trim()
        : lunaImplicita(new Date().toISOString())
      : '';

    const id = await saveLeadToSheet({
      ...body,
      firmeSolicitate: resolveRequestedFirms(body),
      gdprConsent: `da (${CONSENT_VERSION})`,
    });

    // Feedul /cereri are ISR de 5 minute, deci fără invalidare cererea abia
    // trimisă nu apare imediat nici după un reload forțat (cache-ul e pe
    // server, nu în browser). La 5-7 cereri pe săptămână, invalidarea costă o
    // regenerare per cerere și scutește firmele de așteptare.
    revalidatePath('/cereri');

    // Alertele pe județ pleacă DUPĂ răspuns: cererea e deja salvată, iar
    // clientul n-are de ce să aștepte după Sheets și Resend. Eșecul lor nu
    // atinge cererea, ca la restul notificărilor.
    // Cererea programată nu pleacă la nimeni acum, nici la abonatul pe județ:
    // intră la firme ca una nouă la data intrării (lib/programate, prin cron).
    if (!programata) {
      after(() => notifyCountyAlerts(body, id).catch((err) =>
        console.error('[leads] alerte județ:', err),
      ));
    }

    // Contul clientului (23 oct 2026): se creează singur din emailul cererii, iar
    // confirmarea cu linkul spre cerere pleacă doar cu CLIENT_EMAILS=on (lib/email-cont).
    // La „mă informez" pleacă deja întâmpinarea, la pasul 5, deci nu și asta.
    const testLead = (body.email || '').trim().toLowerCase().startsWith('routine-test-');
    if (!testLead) {
      after(async () => {
        await ensureAccount(body.email).catch((err) => console.error('[leads] cont client:', err));
        if (isSeInformeaza((body.termen || '').trim())) return;
        await sendConfirmationEmail({
          timestamp: id,
          numeContact: body.numeContact || '',
          numeCompanie: body.numeCompanie || '',
          email: body.email,
          judet: body.judet || '',
          localitate: body.localitate || '',
          tipLucrare: body.tipLucrare || '',
          putere: body.putere || '',
          lunaMontaj: body.lunaMontaj || '',
        }).catch((err) => console.error('[leads] confirmare client:', err));
      });
    }

    // `id` = timestamp-ul rândului, aceeași cheie folosită de /cereri și de
    // revendicări. Se întoarce ca să putem lega de cerere pozele trimise
    // ulterior; `photoToken` e dovada că cel care încarcă e chiar cel care
    // tocmai a trimis cererea (vezi lib/lead-photos). Lipsa lui nu strică
    // trimiterea: fără PORTAL_SECRET rămâne doar varianta pe email.
    let photoToken = '';
    try {
      photoToken = createLeadPhotoToken(id);
    } catch (err) {
      console.error('[leads] token poze:', err);
    }

    // Browserul care a trimis cererea o poate vedea în cont fără să-și dovedească
    // emailul (lib/client-auth, `client-lead`); celelalte cereri ale adresei, nu.
    const res = NextResponse.json({
      success: true,
      id,
      photoToken,
      ...(clientAccountLive()
        ? { contUrl: `/cont/cerere/${encodeURIComponent(id)}`, contEmail: clientEmailsLive() }
        : {}),
    });
    try {
      const grant = await leadGrantCookie(body.email, id, (await cookies()).get(CLIENT_LEAD_COOKIE)?.value);
      res.cookies.set(grant.name, grant.value, grant.options);
    } catch (err) {
      console.error('[leads] cookie cont:', err);
    }
    return res;
  } catch (err) {
    console.error('Lead API error:', err);
    await alertError({
      area: 'leads',
      kind: err instanceof Error ? `exceptie-${err.name}` : 'exceptie',
      message: 'Formularul de cerere a dat eroare 500: cererea s-a pierdut',
      details: { eroare: err instanceof Error ? err.message.slice(0, 300) : String(err), stack: err instanceof Error ? err.stack?.split('\n').slice(0, 6).join('\n') : undefined },
    });
    return NextResponse.json(
      { error: 'Eroare internă. Vă rugăm încercați din nou.' },
      { status: 500 }
    );
  }
}

/**
 * Emailul „a intrat o cerere în județul tău" către firmele care au bifat județul
 * în /portal. Datele trimise sunt cele din pasul 4 al formularului (putere,
 * acoperiș, finanțare, termen) — restul (consum, mesaj, suprafață, fazare,
 * baterie) vine prin /api/leads/enrich, adică după ce alerta a plecat deja, și
 * se vede pe /cereri. Alerta e un semnal de „intră și uită-te", nu fișa completă.
 */
async function notifyCountyAlerts(body: Record<string, string>, leadId: string) {
  // Cererile de test ale rutinei de sănătate (scripts/e2e-forms.mjs) intră pe
  // aceeași rută și se șterg singure din Sheet, dar un email plecat spre firme
  // nu se mai retrage. Prefixul e cel din script.
  if ((body.email || '').trim().toLowerCase().startsWith('routine-test-')) return;

  const judet = (body.judet || '').trim();
  const finantare = (body.finantare || '').trim();
  const tipLucrare = (body.tipLucrare || '').trim();
  const payload = {
    judet,
    tipProiectLabel: getProjectTypeLabel((body.tipProiect || '').trim()),
    segment: (body.segment || '').trim(),
    tipLucrareLabel:
      tipLucrare && tipLucrare !== 'sistem-nou' ? getWorkTypeShort(tipLucrare) : '',
    retrofit: isRetrofit(tipLucrare),
    putere: (body.putere || '').trim(),
    consumLunar: (body.consumLunar || '').trim(),
    acoperisLabel: body.tipAcoperis ? getRoofTypeLabel(body.tipAcoperis.trim()) : '',
    bransamentLabel: body.bransament ? getConnectionLabel(body.bransament.trim()) : '',
    finantareSlug: finantare,
    finantareLabel: finantare
      ? [getFinancingLabel(finantare), getDependentaLabel(body.dependentaFinantare || '')].filter(Boolean).join(' · ')
      : '',
    termenLabel: body.termen ? getTimelineLabel(body.termen.trim()) : '',
    intervalApelLabel: body.intervalApel ? getCallWindowLabel(body.intervalApel.trim()) : '',
    bugetLabel: getBudgetLabel((body.buget || '').trim()),
    // „Mă informez": alerta pleacă tot, dar cu prefix și cu îndemnul de a urmări,
    // nu de a revendica. Motivul lui vine abia la pasul 5, deci aici e gol.
    ...(isSeInformeaza((body.termen || '').trim()) ? { informez: { motiv: '' } } : {}),
  };

  // Abonamentul pe județ ia cererea primul, singur, pentru fereastra lui.
  // Coloana AE o scoate din /cereri și blochează revendicările altora; ceilalți
  // primesc alerta abia după expirare, prin cronul zilnic.
  const sub = findSubscriptionForCounty(await getLeadSubscriptions(), judet);
  if (sub) {
    const until = new Date(Date.now() + sub.windowHours * 60 * 60 * 1000).toISOString();
    await markLeadPriorityUntil(leadId, until);
    // Feedul are ISR de 5 minute: fără invalidare, cererea rezervată ar putea
    // apărea public în fereastra dintre salvare și regenerare.
    revalidatePath('/cereri');
    const sent = await sendCountyLeadAlert({ to: sub.email, ...payload, reservedUntil: until });
    if (sent.ok) await logLeadSends(leadId, [{ email: sub.email, openToken: sent.openToken }], 'creare', sub.firma);
    console.log(
      `[leads] ${judet}: rezervată pentru ${sub.firma} până ${until} (email: ${sent.ok ? 'trimis' : 'eșuat'})`,
    );
    return;
  }

  // Din 13 nov 2026, alerta imediată pleacă doar pe cererile gata de ofertă
  // (lib/lead-readiness). Restul rămân pe /cereri și ca număr în rezumatul de
  // luni; firmele au cerut mai puține emailuri cu cereri care nu se pot oferta
  // încă. Fără marcajul AF: nu a plecat nimic, iar cronul se uită doar la
  // cererile ținute pentru un abonat. Abonatul de mai sus primește tot, ca până
  // acum.
  // Segmentul gol se scrie în Sheet drept „comercial” (lib/sheets), deci la fel
  // îl citim și aici: la îndoială, alerta pleacă.
  const segment = (body.segment || '').trim() || 'comercial';
  if (
    !isReadyLead({
      finantare,
      termen: (body.termen || '').trim(),
      segment,
      dependentaFinantare: body.dependentaFinantare,
    })
  ) {
    console.log(`[leads] ${judet}: fără alertă imediată, cererea nu e gata de ofertă`);
    return;
  }

  const recipients = await getCountyAlertRecipients(judet);
  // Marcajul se scrie și când nu e nimeni abonat pe județ: altfel cronul ar
  // relua la nesfârșit cereri pentru care n-are cui trimite.
  await markLeadAlertsSent(leadId);
  if (!recipients.length) return;

  // Câte un email per firmă, nu un `to` cu toată lista: firmele n-au de ce să
  // vadă cine mai primește cererea.
  const results = await Promise.allSettled(
    recipients.map((to) => sendCountyLeadAlert({ to, ...payload })),
  );
  const failed = results.filter((r) => r.status === 'rejected' || !r.value.ok).length;
  await logLeadSends(leadId, sentFrom(recipients, results), 'creare');
  console.log(
    `[leads] alerte județ ${judet}: ${recipients.length - failed}/${recipients.length} trimise`,
  );
}
