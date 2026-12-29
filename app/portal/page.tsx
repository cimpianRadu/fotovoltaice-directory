import type { Metadata } from 'next';
import Link from 'next/link';
import { getPortalEmail } from '@/lib/portal-session';
import {
  findSubscriptionForCounty,
  isAccountPaymentBlocked,
  getClaimsForAccount,
  getCountyAlertPrefs,
  resolveGroupAlertPref,
  firmAlertAddresses,
  getFirmEmailGroup,
  getLeadPhotos,
  getLeadSubscriptions,
  getLeadsSince,
  isLeadClosed,
  isLeadHidden,
  getFirmProfiles,
  latestClaimIdentity,
  groupPhone,
  resolveGroupProfile,
  isPriorityHeld,
  sanitizeMesajPublic,
  type NewLead,
  isLeadInformez,
  isTestLead,
} from '@/lib/sheets';
import { informezMotiv } from '@/lib/lead-alerts';
import { satelliteMapUrl } from '@/lib/lead-location-shared';
import { closedLeadNotice } from '@/lib/portal-release-reasons';
import { clientSignalFor } from '@/lib/portal-client-signal';
import { cvbEstimate } from '@/lib/cvb-score';
import { getWhatsappOpened } from '@/lib/whatsapp-verificare';
import { getLeadLocations, type LeadLocation } from '@/lib/lead-location';
import {
  CLAIM_STATUS_LABELS,
  MAX_ACTIVE_CLAIMS_PER_FIRM,
  claimLastActivity,
  claimUpdateAsk,
  countActiveClaimsForFirm,
  isPozeLink,
} from '@/lib/sheets-shared';
import { getFirmStatusMoves } from '@/lib/lead-history';
import { digestRow, isHotLead } from '@/lib/open-leads-digest';
import { NEW_LEADS_DAYS, newLeadFilter } from '@/lib/cereri-noi';
import {
  getCounties,
  getConnectionShort,
  getProjectTypeLabel,
  getRoofTypeLabel,
  getPhaseLabel,
  getInvertorLabel,
  isRetrofit,
  getFinancingLabel,
  getDependentaLabel,
  getYesNoLabel,
  getBudgetLabel,
  getScopLabel,
  getCallWindowLabel,
  getTimelineLabel,
  formatShortDate,
  calendarAgeDays,
  slugifyCity,
} from '@/lib/utils-shared';
import SponsorBanner from '@/components/sponsor/SponsorBanner';
import sponsorsData from '@/data/sponsors.json';
import { isRunning, type SponsorRun } from '@/lib/sponsor-run';
import { type PortalClaim } from './PortalClaimCard';
import { firmCanSendOffers, offersForFirm } from '@/lib/oferte';
import { clientOffersLive } from '@/lib/client-account';
import PortalClaimList from './PortalClaimList';
import PortalCountyAlerts from './PortalCountyAlerts';
import PortalFirmEmails from './PortalFirmEmails';
import RezumatAiToggle from '@/components/asistent/RezumatAiToggle';
import { MAX_FIRM_EMAILS } from '@/lib/portal-firm-emails';
import { getCompanies } from '@/lib/utils';
import PortalLanding from './PortalLanding';
import PortalRecommended, { type RecommendedLead } from './PortalRecommended';
import PortalReservedLeads, { type ReservedLead } from './PortalReservedLeads';
import LogoutButton from './LogoutButton';
import PortalTabs from './PortalTabs';
import PortalFirmProfile from './PortalFirmProfile';
import PortalNoutati from './PortalNoutati';
import { getNotePlatforma, type NotaPlatforma } from '@/lib/nota-platforma';
import { getClientUpdateSources } from '@/lib/client-updates';
import {
  clientUpdatesFor,
  isChosenFirm,
  type ClientEmailAnswer,
  type ClientFirmReportRow,
} from '@/lib/portal-client-updates';
import { firmDisplayName } from '@/lib/verificare-status';
import { numeFirmaPentru, stareAcorduriFirma, verificaAcorduri } from '@/lib/acorduri';
import PortalAcorduriGate from './PortalAcorduriGate';
import PortalAcorduri from './PortalAcorduri';
import PlataRestantaModal from '@/components/portal/PlataRestantaModal';

const RECOMMENDED_ROWS = 3;

// Datele firmei logate nu au voie în cache-ul static — mereu proaspete, per sesiune.
export const dynamic = 'force-dynamic';

// Metadata descrie pagina publică, nu tabloul de bord: Google vede mereu
// varianta delogată, iar firma logată se uită la conținut, nu la titlul din tab.
export const metadata: Metadata = {
  title: 'Portal Instalatori: alerte pe județ și cererile firmei tale',
  description:
    'Bifezi județele în care lucrezi și primești pe email fiecare cerere nouă de panouri fotovoltaice de acolo. Plus cererile revendicate, într-un singur loc. Gratuit, fără parolă.',
  alternates: { canonical: 'https://instalatori-fotovoltaice.ro/portal' },
};

function specsFor(lead: NewLead | undefined): { label: string; value: string }[] {
  if (!lead) return [];
  return [
    getScopLabel(lead.scop, lead.scopDetalii)
      ? { label: 'Vrea', value: getScopLabel(lead.scop, lead.scopDetalii) }
      : null,
    lead.putere ? { label: 'Putere', value: `${lead.putere} kW` } : null,
    lead.suprafata ? { label: 'Suprafață', value: `${lead.suprafata} mp` } : null,
    lead.tipAcoperis ? { label: 'Acoperiș', value: getRoofTypeLabel(lead.tipAcoperis) } : null,
    lead.fazare ? { label: 'Alimentare', value: getPhaseLabel(lead.fazare) } : null,
    // Invertorul existent (19 nov 2026), la retrofit și la AFM baterii; „(Watt AI)” când l-a confirmat în conversație.
    getInvertorLabel(lead.invertorTip, lead.invertorModel)
      ? {
          label: 'Invertor',
          value: `${getInvertorLabel(lead.invertorTip, lead.invertorModel)}${lead.invertorSursa === 'watt' ? ' (Watt AI)' : ''}`,
        }
      : null,
    lead.bransament ? { label: 'Branșament', value: getConnectionShort(lead.bransament) } : null,
    lead.consumLunar ? { label: 'Consum', value: lead.consumLunar } : null,
    lead.finantare
      ? {
          label: 'Finanțare',
          value: [getFinancingLabel(lead.finantare), getDependentaLabel(lead.dependentaFinantare)]
            .filter(Boolean)
            .join(' · '),
        }
      : null,
    getBudgetLabel(lead.buget) ? { label: 'Buget', value: getBudgetLabel(lead.buget) } : null,
    lead.stocare ? { label: 'Baterie', value: getYesNoLabel(lead.stocare) } : null,
    lead.wallbox ? { label: 'Stație auto', value: getYesNoLabel(lead.wallbox) } : null,
    lead.termen ? { label: 'Termen', value: getTimelineLabel(lead.termen) } : null,
    // De ce se informează, în cuvintele noastre: firma vede pe ce e blocat omul
    // (preț, buget, un program de finanțare) și decide singură cum îl abordează.
    isLeadInformez(lead) ? { label: 'Se informează', value: informezMotiv(lead) || 'nu a spus de ce' } : null,
    lead.reactivataLa ? { label: 'Reactivată', value: formatShortDate(lead.reactivataLa) } : null,
  ].filter(Boolean) as { label: string; value: string }[];
}

export default async function PortalPage() {
  // Fără sesiune ruta nu mai redirectează spre login, ci își arată fața
  // publică: /portal e adresa pe care o aud firmele în afara site-ului.
  const email = await getPortalEmail();
  if (!email) return <PortalLanding />;

  // Oprită până la plată (21 dec 2026): doar modalul, fără nicio dată de client
  // în pagină. Înaintea acordurilor, ca firma să nu bifeze degeaba.
  if (await isAccountPaymentBlocked(email)) {
    return (
      <div className="max-w-3xl mx-auto min-h-[70vh] px-4 pt-6 pb-10 sm:pt-8">
        <PlataRestantaModal />
      </div>
    );
  }

  // Acordurile (20 nov 2026): fără termeni și grila de comision bifate la
  // versiunea curentă, firma vede doar modalul. Înaintea oricărei citiri din
  // Sheets, ca poarta să nu coste din cotă.
  const acorduri = await verificaAcorduri(email);
  if (acorduri.lipsa.length > 0) {
    return (
      <div className="max-w-3xl mx-auto min-h-[70vh] px-4 pt-6 pb-10 sm:pt-8">
        <PortalAcorduriGate
          lipsa={acorduri.lipsa}
          actualizate={acorduri.actualizate}
          firma={await numeFirmaPentru(email)}
        />
      </div>
    );
  }

  // Adresele aceleiași firme: firmele revendică de pe adresa personală a
  // omului de vânzări și intră apoi cu cea de contact, iar cererea revendicată
  // trebuie să se vadă din oricare dintre ele. Fără legături, lista are un
  // singur element și portalul se poartă exact ca înainte.
  const emails = await getFirmEmailGroup(email);
  const mineEmails = new Set(emails);
  const linked = emails.filter((e) => e !== email);
  const acorduriFirma = await stareAcorduriFirma(emails);

  let mine: PortalClaim[] = [];
  let loadError = false;
  // Preferințele de alerte se citesc separat de revendicări: dacă tabul lor
  // lipsește sau pică, portalul trebuie să-și arate cererile mai departe.
  let alertCounties: string[] = [];
  // Adresele firmei la care pleacă alertele (cel mult două din 25 nov 2026).
  let alertTo: string[] = [email];

  try {
    const prefs = await getCountyAlertPrefs();
    alertCounties = resolveGroupAlertPref(prefs, emails)?.counties ?? [];
    alertTo = firmAlertAddresses(emails, prefs);
  } catch (err) {
    console.error('[portal] failed to load county alerts:', err);
  }

  let reserved: ReservedLead[] = [];
  let firmName = '';
  let profile = { numeFirma: '', numeContact: '', telefon: '' };
  let profileSaved = false;
  // Contul fără nicio identitate (nici profil, nici revendicare) nu vede
  // portalul până nu spune ce firmă e și la ce telefon o găsim.
  let needsProfile = false;
  let slotsUsed = 0;
  // Cereri revendicabile acum, din județele bifate, din ultima săptămână, pe
  // care firma nu le are deja: motivul de a deschide /cereri azi.
  let newInCounties = 0;
  let recommended: RecommendedLead[] = [];
  let recommendedTotal = 0;

  try {
    const [claims, leads, photos, profiles, firmOffers] = await Promise.all([
      getClaimsForAccount(email),
      getLeadsSince(new Date(0)),
      // Tabul „Poze" ține doar căile din Blob; fișierele ies numai prin
      // /api/portal/poza, care verifică din nou cine întreabă.
      getLeadPhotos(),
      getFirmProfiles(),
      // Ofertele trimise prin platformă (Neon, 23 oct 2026). Fără bază, portalul
      // merge mai departe, doar fără ele.
      offersForFirm([...mineEmails]).catch((err) => {
        console.error('[portal] oferte:', err);
        return [];
      }),
    ]);
    const offersLive = clientOffersLive();
    const offerFirmOn = offersLive && (await firmCanSendOffers(emails));
    const leadById = new Map(leads.map((l) => [l.timestamp, l]));
    const photosByLead = new Map<string, { pathname: string; fileName: string }[]>();
    for (const p of photos) {
      const list = photosByLead.get(p.leadId) || [];
      list.push({ pathname: p.pathname, fileName: p.fileName });
      photosByLead.set(p.leadId, list);
    }
    // Adresa montajului (Neon, 6 nov 2026), doar pe cererile firmei; pleacă
    // spre browser tot numai pe revendicările aprobate, ca telefonul.
    const locations = await getLeadLocations(
      claims.filter((c) => mineEmails.has(c.email)).map((c) => c.leadId),
    ).catch((err) => {
      console.error('[portal] locații:', err);
      return new Map<string, LeadLocation>();
    });

    // Cererile ținute pentru abonamentul firmei: încă în fereastră, încă
    // deschise și nepreluate de ea. Feedul public nu le arată nimănui, deci
    // ăsta e singurul loc din care abonatul le poate lua.
    const subs = await getLeadSubscriptions();
    const claimedByMe = new Set(
      claims.filter((c) => mineEmails.has(c.email)).map((c) => c.leadId),
    );
    reserved = leads
      .filter(
        (l) =>
          isPriorityHeld(l) &&
          !isLeadClosed(l.crmStatus) &&
          !isLeadHidden(l) &&
          !claimedByMe.has(l.timestamp) &&
          mineEmails.has(findSubscriptionForCounty(subs, l.judet)?.email || ''),
      )
      .map((l) => ({
        id: l.timestamp,
        tipLabel: getProjectTypeLabel(l.tipProiect),
        judet: l.judet,
        segment: l.segment,
        specs: specsFor(l),
        intervalApel: l.intervalApel ? getCallWindowLabel(l.intervalApel) : '',
        mesaj: l.mesajAscuns ? '' : sanitizeMesajPublic(l.mesaj, l),
        until: l.prioritarPanaLa,
      }))
      .reverse();

    const now = Date.now();
    const firmClaims = claims.filter((c) => mineEmails.has(c.email));
    const statusMoves = await getFirmStatusMoves(firmClaims.map((c) => c.timestamp));
    // „Ați găsit o ofertă bună?” pe WhatsApp, doar pe cererile unde firma are
    // ofertă trimisă. Fără bază, portalul merge mai departe, doar fără rândul
    // cu semnalul clientului.
    const offeredLeadIds = [
      ...new Set(
        firmClaims
          .filter((c) => !c.releasedAt && (c.firmStatus === 'ofertat' || Boolean(c.offeredAt)))
          .map((c) => c.leadId),
      ),
    ];
    const waAsked = await getWhatsappOpened(offeredLeadIds).catch((err) => {
      console.error('[portal] semnal client:', err);
      return new Map<string, string>();
    });

    // Nota platformei (19 nov 2026): ce am aflat noi de la client după ce
    // cererea a plecat. Fără bază, cardurile merg mai departe fără ea.
    const notePlatforma = await getNotePlatforma(firmClaims.map((c) => c.leadId)).catch((err) => {
      console.error('[portal] nota platformei:', err);
      return new Map<string, NotaPlatforma>();
    });
    // Ce a spus clientul despre firmă, din cont și din emailuri (23 nov 2026).
    // Fără bază, cardul arată doar nota.
    const clientSources = await getClientUpdateSources(firmClaims.map((c) => c.leadId)).catch((err) => {
      console.error('[portal] update-uri client:', err);
      return {
        reports: new Map<string, ClientFirmReportRow[]>(),
        emailAnswers: new Map<string, ClientEmailAnswer[]>(),
        maybeChosen: new Map<string, Set<string>>(),
      };
    });

    mine = firmClaims
      .map((c) => {
        const lead = leadById.get(c.leadId);
        const approved = Boolean(c.approvedAt);
        const claimOffers = firmOffers.filter((o) => o.leadId === c.leadId && o.claimTs === c.timestamp);
        // Ultima mișcare: notă, ofertă, apel sau statusul mutat. Revendicarea și
        // deblocarea datelor nu sunt mișcări ale firmei, de-aia `updatedDays` e
        // null până când ea chiar face ceva.
        const lastMoveAt = Math.max(
          claimLastActivity(c),
          statusMoves?.get(c.timestamp) || 0,
          ...claimOffers.map((o) => Date.parse(o.createdAt) || 0),
        );
        const moved = lastMoveAt > Math.max(Date.parse(c.timestamp) || 0, Date.parse(c.approvedAt) || 0);
        // Când a închis clientul cererea: răspunsul lui din `Leads!AT` sau, fără
        // el, scoaterea din lucru făcută de închidere.
        const [raspCode = '', raspAt = ''] = (lead?.raspunsClient || '').split(' ');
        const closedAt = ['semnat', 'aleasa', 'altafirma-altundeva'].includes(raspCode)
          ? raspAt
          : c.releasedAt && c.releaseReason.startsWith('Închisă de client')
            ? c.releasedAt
            : '';
        const clientUpdates = clientUpdatesFor({
          claimTs: c.timestamp,
          since: c.approvedAt || c.timestamp,
          firmStatus: c.firmStatus,
          firmStatusLabel: CLAIM_STATUS_LABELS[c.firmStatus] || c.firmStatus,
          firmName: firmDisplayName(c),
          leadCrmStatus: lead?.crmStatus || '',
          closedAt,
          maybeChosen: clientSources.maybeChosen.get(c.leadId)?.has(c.timestamp) ?? false,
          reports: clientSources.reports.get(c.leadId) ?? [],
          emailAnswers: clientSources.emailAnswers.get(c.leadId) ?? [],
          raspunsClient: lead?.raspunsClient || '',
          nota: notePlatforma.get(c.leadId) ?? null,
        });
        // Firma aleasă de client nu primește „a semnat cu altă firmă” cât încă
        // n-a mutat ea statusul pe Concretizat (23 nov 2026).
        const leadClosed = lead
          ? closedLeadNotice(lead.crmStatus, isChosenFirm(clientUpdates) ? 'castigat' : c.firmStatus)
          : null;
        // Ce a răspuns clientul când l-am întrebat de oferte, sau că încă tace.
        // Doar cu oferta trimisă și cu cererea încă deschisă: pe cele închise
        // vorbește `leadClosed`.
        const clientSignal =
          lead && approved && !c.releasedAt && !leadClosed && (c.firmStatus === 'ofertat' || Boolean(c.offeredAt))
            ? clientSignalFor({
                since: c.offeredAt || c.timestamp,
                askedAt: [lead.verificareStatusLa, lead.verificareRetrimisaLa, waAsked.get(c.leadId)],
                raspunsClient: lead.raspunsClient,
              })
            : null;
        return {
          clientSignal,
          clientUpdates,
          // Punctajul orientativ Casa Verde Baterii, ca pe cardul din /cereri.
          cvb: lead ? cvbEstimate(lead) : null,
          pozeCount: photosByLead.get(c.leadId)?.length || 0,
          cuPoze: photosByLead.has(c.leadId) || Boolean(lead?.poze.trim()),
          // Închisă de client sau de noi: cardul spune doar asta, fără nimic de
          // făcut (din 12 nov 2026 revendicarea iese singură din lucru).
          leadClosed,
          updatedDays: moved ? calendarAgeDays(new Date(lastMoveAt).toISOString()) : null,
          // Fără `lead_history` nu știm dacă statusul s-a mutat: mai bine nu
          // întrebăm nimic decât să întrebăm o firmă care tocmai l-a schimbat.
          update: statusMoves && !leadClosed?.final
            ? claimUpdateAsk(
                {
                  timestamp: c.timestamp,
                  approvedAt: c.approvedAt,
                  releasedAt: c.releasedAt,
                  firmStatus: c.firmStatus,
                  noteCount: c.firmNotes.length,
                  lastMoveAt,
                },
                now,
              )
            : null,
          claimTimestamp: c.timestamp,
          leadId: c.leadId,
          numeFirma: c.numeFirma,
          claimedAt: c.timestamp,
          releasedAt: c.releasedAt,
          releaseReason: c.releaseReason,
          contactedAt: c.contactedAt,
          approved,
          // Data deblocării, nu doar faptul ei: din ea se calculează de câte
          // zile stă cererea neatinsă, pentru bannerul de pe card.
          approvedAt: c.approvedAt,
          offeredAt: c.offeredAt,
          offers: claimOffers.map((o) => ({
            id: o.id,
            createdAt: o.createdAt,
            files: o.files.map((f) => ({ name: f.name, size: f.size })),
            clientOpenedAt: o.clientOpenedAt,
            clientLastOpenedAt: o.clientLastOpenedAt,
            clientOpens: o.clientOpens,
            notes: o.notes,
          })),
          // Firmele pornite din /admin/portal, cu CLIENT_OFFERS pornit (lib/oferte).
          // Contul de probă, doar pe cereri de test (vezi `offerClaimFor`).
          canSendOffer:
            approved &&
            !c.releasedAt &&
            offersLive &&
            (offerFirmOn || Boolean(c.proba && lead && isTestLead(lead))),
          firmStatus: c.firmStatus,
          notes: c.firmNotes,
          tipLabel: lead ? getProjectTypeLabel(lead.tipProiect) : 'Cerere',
          judet: lead?.judet || '',
          segment: lead?.segment || 'comercial',
          specs: specsFor(lead),
          // Separat de `specs`: nu e o caracteristică a proiectului, ci
          // instrucțiunea de apel. Se randează lângă butonul de sunat.
          intervalApel: lead?.intervalApel ? getCallWindowLabel(lead.intervalApel) : '',
          // Mesajul stă la vedere pe card, iar omul își poate scrie în el telefonul
          // sau numele: până la aprobare iese curățat, ca pe /cereri.
          mesaj:
            lead && !lead.mesajAscuns
              ? approved
                ? lead.mesaj
                : sanitizeMesajPublic(lead.mesaj, lead)
              : '',
          // Datele de contact ale clientului pleacă spre client DOAR pe
          // revendicările aprobate — gate-ul telefonic din /admin/crm.
          client: approved && lead
            ? {
                nume: lead.numeContact,
                companie: lead.numeCompanie,
                telefon: lead.telefon,
                email: lead.email,
                localitate: [lead.localitate, lead.judet].filter(Boolean).join(', '),
                // Locul lucrării, tot după aprobare, ca telefonul: e adresa
                // unei case. Doar coordonate, fără adresă: rămâne localitatea.
                adresa: locations.get(c.leadId)?.adresa
                  ? [locations.get(c.leadId)?.adresa, lead.localitate, lead.judet].filter(Boolean).join(', ')
                  : '',
                hartaUrl: satelliteMapUrl({
                  adresa: locations.get(c.leadId)?.adresa ?? '',
                  coordonate: locations.get(c.leadId)?.coordonate ?? '',
                  localitate: lead.localitate,
                  judet: lead.judet,
                }),
                // Trei surse, în ordinea încrederii: pozele urcate de client
                // din formular, un link pus de noi în coloana AD, sau doar
                // marcajul că există poze pe email. Ultimele două sunt
                // moștenirea de dinainte de încărcarea din pagină.
                pozeUrcate: photosByLead.get(c.leadId) || [],
                poze: isPozeLink(lead.poze) ? lead.poze.trim() : '',
                // Badge-ul „Cu poze" de pe /cereri se aprinde pe orice marcaj,
                // nu doar pe link. Fără rândul ăsta, firma care a revendicat
                // tocmai pentru poze n-ar găsi în portal nicio urmă de ele.
                pozePeEmail:
                  Boolean(lead.poze.trim()) &&
                  !isPozeLink(lead.poze) &&
                  !(photosByLead.get(c.leadId) || []).length,
              }
            : null,
        };
      })
      .reverse(); // cele mai noi primele

    // Profilul salvat în portal are întâietate; altfel precompletăm formularul
    // din ultima revendicare, ca firma veche doar să confirme datele.
    const saved = resolveGroupProfile(profiles, emails);
    const identity = saved ?? latestClaimIdentity(claims, emails);
    profileSaved = Boolean(saved);
    needsProfile = !identity;
    // Firma listată care intră prima dată cu adresa publică: îi precompletăm
    // numele și telefonul din director, ca doar să le confirme.
    const listed = needsProfile
      ? getCompanies().find((c) => mineEmails.has(c.contact.email?.trim().toLowerCase() || ''))
      : undefined;
    profile = {
      numeFirma: identity?.numeFirma || listed?.name || '',
      numeContact: identity?.numeContact || '',
      // Telefonul de la logare, dacă firma n-a completat încă restul.
      telefon: identity?.telefon || groupPhone(profiles, emails) || listed?.contact.phone || '',
    };
    firmName = identity?.numeFirma || '';
    slotsUsed = identity ? countActiveClaimsForFirm(claims, identity) : 0;

    const wanted = new Set(alertCounties);
    const isNewForFirm = newLeadFilter(claims, claimedByMe);
    newInCounties = leads.filter((l) => wanted.has(l.judet) && isNewForFirm(l)).length;

    // Fără județe bifate alegem după județele cererilor pe care le-a luat, ca în
    // rezumatul de luni. Cu locurile pline n-ar avea ce face cu o recomandare.
    if (slotsUsed < MAX_ACTIVE_CLAIMS_PER_FIRM) {
      const pool = alertCounties.length
        ? wanted
        : new Set(firmClaims.map((c) => leadById.get(c.leadId)?.judet || '').filter(Boolean));
      const fresh = leads
        .filter((l) => pool.has(l.judet) && isNewForFirm(l))
        .sort(
          (a, b) =>
            Number(isHotLead(b)) - Number(isHotLead(a)) ||
            (b.reactivataLa || b.timestamp).localeCompare(a.reactivataLa || a.timestamp),
        );
      recommendedTotal = fresh.length;
      recommended = fresh.slice(0, RECOMMENDED_ROWS).map((l) => {
        const { id, judet, titlu, detalii, ageDays } = digestRow(l);
        return { id, judet, titlu, detalii, ageDays };
      });
    }
  } catch (err) {
    console.error('[portal] failed to load claims:', err);
    loadError = true;
  }

  const cereriHref = alertCounties.length
    ? `/cereri?judet=${alertCounties.map(slugifyCity).join(',')}`
    : '/cereri';

  const recommendedBlock =
    recommended.length > 0 ? (
      <PortalRecommended
        leads={recommended}
        total={recommendedTotal}
        href={cereriHref}
        fromClaims={alertCounties.length === 0}
      />
    ) : null;

  // Cardul contului e mic intenționat (Radu, 23 nov 2026): firma intră pentru
  // cereri, nu pentru cont. Numele, cine revendică și locurile, pe câte un rând.
  const accountHeader = (withNoutati: boolean) => (
    <div className="flex items-start justify-between gap-3 max-sm:flex-col">
      <div className="min-w-0 max-sm:w-full">
        <h1 className="line-clamp-2 text-lg font-bold leading-tight text-gray-900 sm:text-xl">
          {firmName || 'Cererile firmei tale'}
        </h1>
        <p className="mt-0.5 truncate text-xs text-gray-500">
          {email}
          {linked.length > 0 && ` + ${linked.length} ${linked.length === 1 ? 'coleg' : 'colegi'}`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center">
        {withNoutati && <PortalNoutati />}
        <LogoutButton />
      </div>
    </div>
  );

  // Poarta: doar formularul, fără cereri, alerte sau adrese. După salvare
  // pagina se reîmprospătează și firma intră în portalul întreg.
  if (needsProfile) {
    return (
      <div data-fara-nav className="max-w-3xl mx-auto px-4 pt-6 pb-10 sm:pt-8">
        <section className="rounded-2xl border border-border bg-white p-4 sm:p-5">
          {accountHeader(false)}
          <PortalFirmProfile initial={profile} saved={false} gate />
        </section>
      </div>
    );
  }

  // Furnizorii (Premium) în coloana din dreapta, doar pe computer, ca pe /ghid
  // (Radu, 15 dec 2026). Jos, sub zeci de cereri, nu-i vedea nimeni, iar pe
  // telefon orice bloc în plus împinge lucrul în jos. Fără partener activ,
  // portalul rămâne pe o coloană, centrat ca înainte.
  const sidebar = hasPortalSponsor(new Date());
  return (
    <div
      data-fara-footer
      className={`max-w-3xl mx-auto px-4 pt-3 pb-10 sm:pt-8 ${
        sidebar ? 'lg:max-w-6xl lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8 lg:items-start' : ''
      }`}
    >
    <div className="min-w-0">
        <PortalTabs
          claimsCount={mine.length}
          settingsBadge={alertCounties.length === 0}
          // Contul: cine ești, cu ce date revendici, cât loc mai ai.
          account={
      <section className="rounded-2xl border border-border bg-white p-3.5 sm:p-4">
        {accountHeader(true)}

        {!loadError && <PortalFirmProfile initial={profile} saved={profileSaved} />}

        {firmName && (
          <div className="mt-3">
            <div className="flex items-center gap-3 text-xs text-gray-500">
              {/* Pe telefon eticheta scurtă, altfel bara se strânge la puncte. */}
              <span className="shrink-0">
                Locuri ocupate<span className="hidden sm:inline"> pentru revendicări</span>
              </span>
              <div className="flex flex-1 gap-1" aria-hidden>
                {Array.from({ length: MAX_ACTIVE_CLAIMS_PER_FIRM }, (_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 flex-1 rounded-full ${i < slotsUsed ? 'bg-primary' : 'bg-gray-200'}`}
                  />
                ))}
              </div>
              <span className="shrink-0 font-semibold text-gray-700 tabular-nums">
                {slotsUsed} din {MAX_ACTIVE_CLAIMS_PER_FIRM}
              </span>
            </div>
            {slotsUsed >= MAX_ACTIVE_CLAIMS_PER_FIRM && (
              <p className="mt-1.5 text-xs text-amber-700">
                Mută statusul cererilor la care ai sunat și se eliberează locuri.
              </p>
            )}
          </div>
        )}

        {/* Când sunt cereri de recomandat, rândurile lor iau locul butonului. */}
        {recommended.length === 0 && (
          <Link
            href={cereriHref}
            // Pe telefon, cererile noi au tabul lor în bara de jos.
            className="mt-4 hidden items-center justify-between gap-3 rounded-xl bg-primary px-4 py-3 text-white transition-colors hover:bg-primary-dark sm:flex"
          >
            <span className="text-sm font-semibold leading-snug">
              {alertCounties.length === 0
                ? 'Vezi cererile noi de pe site'
                : newInCounties > 0
                  ? `${newInCounties} ${newInCounties === 1 ? 'cerere nouă' : 'cereri noi'} în județele tale`
                  : 'Vezi cererile din județele tale'}
              {alertCounties.length > 0 && (
                <span className="block text-xs font-normal opacity-90">
                  {newInCounties > 0 ? `din ultimele ${NEW_LEADS_DAYS} zile, revendici dintr-un click` : 'nimic nou în ultimele 7 zile'}
                </span>
              )}
            </span>
            <span aria-hidden className="text-lg">→</span>
          </Link>
        )}
      </section>
          }
          reserved={reserved.length > 0 && <PortalReservedLeads leads={reserved} />}
          claims={
            <>
              {/* Pe ecran lat stă în cardul contului, cu bara locurilor. */}
              {!loadError && slotsUsed >= MAX_ACTIVE_CLAIMS_PER_FIRM && (
                <p className="mb-2.5 rounded-lg bg-amber-50 px-3 py-2 text-[13px] leading-snug text-amber-800 sm:hidden">
                  Ai {slotsUsed} din {MAX_ACTIVE_CLAIMS_PER_FIRM} locuri ocupate. Mută statusul cererilor la care ai sunat și
                  se eliberează.
                </p>
              )}
              {loadError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 mb-6">
                  Nu am putut încărca cererile. Reîmprospătează pagina.
                </div>
              )}

              {mine.length === 0 && recommendedBlock}

              {!loadError && mine.length === 0 && (
                <div className="bg-surface rounded-xl border border-border p-6 text-center sm:p-10">
                  <p className="text-gray-600 font-medium">Nicio cerere revendicată încă.</p>
                  <p className="text-sm text-gray-500 mt-2 leading-relaxed">
                    Revendică din{' '}
                    <Link href={cereriHref} className="text-primary-dark underline hover:no-underline">
                      cererile active
                    </Link>
                    : cât ești conectat, revendicarea e dintr-un click. Dacă ai revendicat înainte cu
                    alt email, scrie-ne la{' '}
                    <a
                      href="mailto:contact@instalatori-fotovoltaice.ro"
                      className="text-primary-dark underline hover:no-underline"
                    >
                      contact@instalatori-fotovoltaice.ro
                    </a>
                    .
                  </p>
                </div>
              )}

              {mine.length > 0 && (
                <PortalClaimList
                  claims={mine}
                  recommended={recommendedBlock}
                  // Pe telefon și tabletă, între cereri; pe computer stă în coloana din dreapta.
                  sponsor={
                    sidebar && (
                      <SponsorBanner
                        position="portal"
                        title="Furnizori pentru firma ta"
                        hideWhenEmpty
                        className="lg:hidden"
                      />
                    )
                  }
                />
              )}

              {mine.length > 0 && (
                <p className="mt-8 hidden text-xs text-gray-400 leading-relaxed sm:block">
                  Datele clienților apar pe loc când revendici, fără să mai aștepți nimic de la noi.
                  Statusul pe care îl setezi tu ne spune unde ești cu clientul. Locul se eliberează
                  când marchezi cererea „Neconcretizat”.
                </p>
              )}
            </>
          }
          alerts={
            <PortalCountyAlerts
              counties={getCounties()}
              initial={alertCounties}
              current={email}
              alertTo={emails.length > 1 ? alertTo : [email]}
            />
          }
          settings={
            <>
              <PortalFirmEmails current={email} addresses={emails} max={MAX_FIRM_EMAILS} />
              <RezumatAiToggle />
            </>
          }
          conditii={<div className="max-sm:mt-5"><PortalAcorduri acorduri={acorduriFirma} /></div>}
        />

    </div>
      {sidebar && (
        <aside className="hidden lg:block sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto [scrollbar-width:none]">
          <SponsorBanner position="portal" title="Furnizori pentru firma ta" hideWhenEmpty />
        </aside>
      )}
    </div>
  );
}

/** Are poziția „portal” un partener care rulează azi? Ceasul serverului, la cerere. */
function hasPortalSponsor(now: Date): boolean {
  return sponsorsData.sponsors.some(
    (s) =>
      s.active &&
      (s.positions === 'all' || (s.positions as string[]).includes('portal')) &&
      isRunning((s as { run?: SponsorRun }).run, now),
  );
}
