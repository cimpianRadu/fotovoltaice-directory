import { NextResponse, after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { notifyClientFirmTook } from '@/lib/client-notify';
import {
  MAX_ACTIVE_CLAIMS_PER_FIRM,
  maxClaimsForLead,
  claimsHeldForLead,
  countActiveClaimsForFirm,
  findSubscriptionForCounty,
  firmIsConfirmed,
  getClaims,
  getFirmEmailGroup,
  getFullLeadById,
  getProbaClaims,
  getFirmIdentity,
  getLeadSubscriptions,
  hasPortalAccount,
  isFirmPaymentBlocked,
  isLeadClosed,
  isPriorityHeld,
  isSameFirm,
  saveClaimToSheet,
  saveFirmProfile,
} from '@/lib/sheets';
import { isProbaAccount, isValidEmail, normalizeEmail } from '@/lib/portal-auth';
import { peekPortalEmail } from '@/lib/portal-session';
import { acceptaAcorduri, acorduriLipsa, dovadaCerere } from '@/lib/acorduri';
import { alertError } from '@/lib/alert';
import { PLATA_EROARE_CONT, PLATA_EROARE_PUBLIC } from '@/lib/plata-restanta';
import { sanitizeAttribution } from '@/lib/attribution';
import { isFirmSource } from '@/lib/utils-shared';
import { cleanPhone, PHONE_ERROR } from '@/lib/phone';
import { sendClaimApprovedEmail, sendClaimNotification } from '@/lib/email';
import {
  getConnectionLabel,
  getProjectTypeLabel,
  getRoofTypeLabel,
  getPhaseLabel,
  getBudgetLabel,
  getScopLabel,
  getFinancingLabel,
} from '@/lib/utils-shared';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const leadId = String(body?.leadId || '').trim();
    let { numeFirma, numeContact, telefon, email } = body as Record<string, string>;
    // De unde vine firma: canalul sesiunii (automat) + ce spune ea (opțional).
    // Niciunul nu e condiție: revendicarea pleacă și cu ambele goale.
    const attribution = sanitizeAttribution(body);
    const cumAflatRaw = String(body?.cumAflat || '').trim().toLowerCase();
    const cumAflat = isFirmSource(cumAflatRaw) ? cumAflatRaw : '';

    // Firma cu cont în portal revendică dintr-un click: numele, contactul și
    // telefonul vin din ultima ei revendicare, emailul din sesiune. Nimic din
    // body nu e crezut pe drumul ăsta — altfel un cont ar putea trimite date
    // false sub identitatea lui. Fără sesiune sau fără revendicare anterioară,
    // clientul primește `needsForm` și deschide formularul complet.
    if (body?.fromAccount === true) {
      const sessionEmail = await peekPortalEmail();
      const identity = sessionEmail
        ? await getFirmIdentity(sessionEmail)
        : null;
      if (!sessionEmail || !identity) {
        return NextResponse.json(
          { error: 'Sesiunea a expirat. Completează datele firmei.', needsForm: true },
          { status: 401 },
        );
      }
      email = sessionEmail;
      numeFirma = identity.numeFirma;
      numeContact = identity.numeContact;
      telefon = identity.telefon;
    } else if (telefon?.trim()) {
      // Doar telefonul scris acum în formular. Cel din cont vine din revendicări
      // vechi: o firmă cu un număr vechi nestandard nu e blocată din revendicat.
      const telefonCurat = cleanPhone(telefon);
      if (!telefonCurat) {
        return NextResponse.json({ error: PHONE_ERROR }, { status: 400 });
      }
      telefon = telefonCurat;
    }

    if (!leadId || !numeFirma?.trim() || !numeContact?.trim() || !telefon?.trim() || !email?.trim()) {
      return NextResponse.json(
        { error: 'Toate câmpurile sunt obligatorii.' },
        { status: 400 }
      );
    }

    // Emailul e identitatea firmei în /portal — cu el își vede revendicările,
    // lasă note și renunță. Fără email valid, revendicarea ar rămâne orfană.
    if (!isValidEmail(email)) {
      return NextResponse.json(
        { error: 'Adresa de email nu este validă.' },
        { status: 400 }
      );
    }

    // Acordurile (20 nov 2026): termenii și grila de comision, bifate la
    // versiunea curentă, înainte de orice revendicare. Până acum grila se
    // confirma pe email și nimic nu verifica asta. Din cont bifa se dă în
    // modal; în formularul fără cont, în căsuța de lângă buton, iar bifa se
    // salvează pe emailul scris în formular.
    const lipsaAcorduri = await acorduriLipsa(email);
    const bifatInFormular = body?.fromAccount !== true && body?.acorduri === 'da';
    if (lipsaAcorduri.length > 0 && !bifatInFormular) {
      return NextResponse.json(
        {
          error:
            body?.fromAccount === true
              ? 'Acceptă întâi termenii și grila de comision. Reîncarcă pagina.'
              : 'Bifează acordul cu termenii și grila de comision.',
          needsAcorduri: true,
        },
        { status: 400 },
      );
    }

    // Lead-ul trebuie să existe în fereastra publică și să nu fie ascuns —
    // altfel un id inventat ar putea umple sheet-ul cu revendicări orfane.
    const lead = await getFullLeadById(leadId);
    if (!lead) {
      return NextResponse.json(
        { error: 'Cererea nu mai este activă.' },
        { status: 404 }
      );
    }

    // Cererea poate fi închisă între generarea feedului (ISR de 5 minute) și
    // click — clientul a semnat, a ales altă firmă sau a renunțat. Firma
    // află exact care din ele, nu un „s-a rezolvat" vag.
    if (isLeadClosed(lead.crmStatus)) {
      const motiv =
        lead.crmStatus === 'castigata'
          ? 'Clientul a semnat deja cu o firmă de pe platformă.'
          : lead.crmStatus === 'altundeva'
            ? 'Clientul a ales deja altă firmă.'
            : lead.crmStatus === 'renuntat'
              ? 'Clientul nu mai face lucrarea.'
              : 'Clientul nu a mai răspuns.';
      return NextResponse.json({ error: `${motiv} Cererea a fost închisă.` }, { status: 409 });
    }

    // Cererea rezervată unui abonat nu apare pe /cereri, dar id-ul ei poate fi
    // ghicit (e timestampul) sau reținut dintr-un feed vechi din cache. Fereastra
    // e obligație contractuală, deci se apără și pe server, nu doar prin feed.
    if (isPriorityHeld(lead)) {
      const sub = findSubscriptionForCounty(await getLeadSubscriptions(), lead.judet);
      if (!sub || sub.email !== normalizeEmail(email)) {
        return NextResponse.json(
          { error: 'Cererea nu e disponibilă acum. Revino în câteva ore.' },
          { status: 409 },
        );
      }
    }

    // Contul de probă se măsoară doar cu rândurile lui: regulile firmei rămân
    // (duplicat, plafonul pe firmă), dar nu ia locul nimănui. Vezi `isProbaAccount`.
    const proba = isProbaAccount(email);
    const allClaims = proba ? await getProbaClaims() : await getClaims();
    // Oprită până la plată (21 dec 2026). Motivul îl află doar firma logată: în
    // formularul public, oricine ar putea scrie numele altei firme și afla că
    // are datorii.
    if (!proba && (await isFirmPaymentBlocked(allClaims, { email, numeFirma, telefon }))) {
      return NextResponse.json(
        { error: body?.fromAccount === true ? PLATA_EROARE_CONT : PLATA_EROARE_PUBLIC },
        { status: 403 },
      );
    }
    // Renunțările nu ocupă locuri — dar rămân în `allClaimsForLead` pentru
    // regula de duplicat: cine a renunțat nu-și mai ia înapoi aceeași cerere
    // singur (ne scrie, o dăm manual — altfel renunțatul devine un buton de
    // ciclat cereri fără niciun apel dat).
    const allClaimsForLead = allClaims.filter((c) => c.leadId === leadId);
    const claimsForLead = claimsHeldForLead(allClaims, leadId);

    if (claimsForLead.length >= maxClaimsForLead(leadId)) {
      return NextResponse.json(
        { error: 'Cererea a fost deja revendicată de numărul maxim de firme.', full: true },
        { status: 409 }
      );
    }

    // Aceeași regulă de identificare ca la plafonul pe firmă, ca să nu poată o
    // firmă să treacă de una și să cadă în cealaltă cu aceleași date.
    const duplicate = allClaimsForLead.some((c) => isSameFirm(c, { numeFirma, telefon }));
    if (duplicate) {
      return NextResponse.json(
        { error: 'Firma ta a revendicat deja această cerere. Urmărește-o în Portalul Instalatorilor.' },
        { status: 409 }
      );
    }

    // Plafonul pe firmă, verificat DUPĂ duplicat: cine reîncearcă aceeași cerere
    // trebuie să afle că o are deja, nu că e plin. Vezi MAX_ACTIVE_CLAIMS_PER_FIRM.
    const active = countActiveClaimsForFirm(allClaims, { numeFirma, telefon });
    if (active >= MAX_ACTIVE_CLAIMS_PER_FIRM) {
      return NextResponse.json(
        {
          error:
            `Ai deja ${active} cereri pe care nu le-ai mișcat. Sună clienții și ` +
            'mută statusul din Portalul Instalatorilor („În discuții", „Ofertă trimisă"), ' +
            'iar locurile se eliberează pe loc. Scrie-ne la contact@instalatori-fotovoltaice.ro ' +
            'dacă ceva nu merge.',
          firmCapped: true,
        },
        { status: 409 },
      );
    }

    // Fără apel de confirmare (16 dec 2026, decizia lui Radu): firma care a
    // bifat termenii și grila primește datele clientului în secunda în care
    // revendică, și la prima cerere. Până atunci prima revendicare a unei firme
    // noi aștepta un telefon de la noi și un buton apăsat în /admin, iar asta
    // întârzia exact primul contact cu clientul. `isNewFirm` rămâne doar ca să
    // aflu imediat că a intrat o firmă nouă.
    const firmEmails = await getFirmEmailGroup(normalizeEmail(email));
    const isNewFirm =
      !proba &&
      !firmIsConfirmed(allClaims, {
        emails: firmEmails,
        numeFirma,
        telefon,
      });

    const claim = {
      leadId,
      numeFirma: numeFirma.trim(),
      numeContact: numeContact.trim(),
      telefon: telefon.trim(),
      source: 'self' as const,
      email: normalizeEmail(email),
      attribution,
      cumAflat,
      approvedAt: new Date().toISOString(),
      proba,
    };
    if (lipsaAcorduri.length > 0 && bifatInFormular) {
      try {
        await acceptaAcorduri({
          email: claim.email,
          ids: lipsaAcorduri,
          sursa: 'revendicare',
          firma: claim.numeFirma,
          ...dovadaCerere(request),
        });
      } catch (err) {
        // Bifa a fost dată, doar salvarea a picat: revendicarea merge mai departe.
        console.error('[claims] acorduri:', err);
        await alertError({
          area: 'acorduri',
          kind: 'salvare-revendicare',
          message: `Bifa de acord de la ${claim.email} nu s-a salvat în Neon: ${
            err instanceof Error ? err.message : String(err)
          }`.slice(0, 200),
        });
      }
    }
    const claimTs = await saveClaimToSheet(claim);

    // Firma logată care n-are încă profil completează formularul o singură
    // dată: datele de acum devin profilul, iar următoarea revendicare e dintr-un
    // click. Doar când nu există profil, ca „Altă firmă?" să nu-l suprascrie.
    if (body?.fromAccount !== true) {
      const sessionEmail = await peekPortalEmail();
      if (sessionEmail) {
        after(async () => {
          try {
            const existing = await getFirmIdentity(sessionEmail);
            if (!existing?.fromProfile) {
              await saveFirmProfile(sessionEmail, {
                numeFirma: claim.numeFirma,
                numeContact: claim.numeContact,
                telefon: claim.telefon,
              });
            }
          } catch (err) {
            console.error('[claims] profil firmă:', err);
          }
        });
      }
    }

    // Revendicarea dintr-o sesiune validă e cont prin definiție; restul se
    // verifică în jurnalul de acces.
    const firmHasPortalAccount =
      body?.fromAccount === true || (await hasPortalAccount(claim.email));

    const claimCount = claimsForLead.length + 1;

    const leadSummary = `${getProjectTypeLabel(lead.tipProiect)} · ${lead.judet}${
      lead.putere ? ` · ${lead.putere} kW` : ''
    }`;

    // Contul de probă primește emailul firmei și atât: clientul nu află, feedul
    // nu se schimbă, iar eu nu primesc notificarea de revendicare. Numărul de pe
    // card rămâne cel real, plus revendicarea asta, cum l-ar vedea o firmă.
    if (proba) {
      await sendClaimApprovedEmail({ to: claim.email, leadSummary });
      const realHeld = claimsHeldForLead(await getClaims(), leadId).length;
      return NextResponse.json({
        success: true,
        claims: realHeld + 1,
        hasAccount: true,
        unlocked: true,
      });
    }

    // Firma închide pagina și pleacă pe teren; fără email ar afla din portal
    // abia la următoarea intrare.
    await sendClaimApprovedEmail({ to: claim.email, leadSummary });
    // Și clientul află cine l-a preluat (contul de client, 23 oct 2026).
    after(() => notifyClientFirmTook(leadId, claimTs));

    // Fără asta, feedul rămâne pe ISR-ul de 5 minute și o altă firmă vede
    // cererea ca nerevendicată imediat după ce a fost luată.
    revalidatePath('/cereri');

    // Fail-open: revendicarea e salvată chiar dacă emailul pică (fără RESEND_API_KEY etc.)
    // Doar prima revendicare a unei firme noi îmi vine imediat, ca să știu că a
    // intrat cineva nou. Restul le văd seara, în rezumatul din cron/revendicari-zi.
    if (isNewFirm) await sendClaimNotification({
      claim,
      lead: {
        numeCompanie: lead.numeCompanie,
        numeContact: lead.numeContact,
        email: lead.email,
        telefon: lead.telefon,
        tipProiectLabel: getProjectTypeLabel(lead.tipProiect),
        judet: lead.judet,
        putere: lead.putere,
        suprafata: lead.suprafata,
        segment: lead.segment,
        timestamp: lead.timestamp,
        acoperisLabel: lead.tipAcoperis ? getRoofTypeLabel(lead.tipAcoperis) : '',
        fazareLabel: lead.fazare ? getPhaseLabel(lead.fazare) : '',
        consumLunar: lead.consumLunar,
        finantareLabel: lead.finantare ? getFinancingLabel(lead.finantare) : '',
        bransamentLabel: lead.bransament ? getConnectionLabel(lead.bransament) : '',
        bugetLabel: getBudgetLabel(lead.buget),
        scopLabel: getScopLabel(lead.scop, lead.scopDetalii),
      },
      claimCount,
      maxClaims: maxClaimsForLead(leadId),
      firmHasPortalAccount,
    });

    return NextResponse.json({
      success: true,
      claims: claimCount,
      hasAccount: firmHasPortalAccount,
      unlocked: true,
    });
  } catch (err) {
    console.error('Claims API error:', err);
    return NextResponse.json(
      { error: 'Eroare internă. Vă rugăm încercați din nou.' },
      { status: 500 }
    );
  }
}
