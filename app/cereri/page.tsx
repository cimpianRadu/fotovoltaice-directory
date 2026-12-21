import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateBreadcrumbJsonLd } from '@/lib/seo';
import {
  claimOccupiesLeadSlot,
  getClaims,
  getPublicLeads,
  getWatches,
  rethrowIfSheetsConfigured,
  type PublicLead,
} from '@/lib/sheets';
import { informezMotiv } from '@/lib/lead-alerts';
import {
  calendarAgeDays,
  cerereAgeLabel,
  getProjectTypeLabel,
  getRoofTypeLabel,
  getPhaseLabel,
  getInvertorLabel,
  getConnectionShort,
  getFinancingShort,
  getDependentaLabel,
  getFinancingTone,
  getYesNoLabel,
  getBudgetLabel,
  getScopLabel,
  getCallWindowLabel,
  getWorkTypeShort,
  isRetrofit,
  formatShortDate,
} from '@/lib/utils-shared';
import { mountingForRoof, parseConsumLunar, sizeKwp } from '@/lib/pv-estimate';
import { PROGRAM, bracketFor } from '@/lib/battery-sizing';
import { cvbEstimate } from '@/lib/cvb-score';
import { hasReadyAnswers } from '@/lib/lead-readiness';
import { termenCuLuna } from '@/lib/lead-alerts';
import { type LeadCardData } from './LeadCard';
import LeadFeed from './LeadFeed';
import InstallerBanner from './InstallerBanner';
import SponsorBanner from '@/components/sponsor/SponsorBanner';

// Feedul se regenerează la cel mult 5 minute — destul de proaspăt pentru
// revendicări, fără să lovim Google Sheets la fiecare vizită.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Lead-uri pentru Instalatori Fotovoltaici: Cereri Active de la Clienți',
  description:
    'Cereri reale de instalare panouri fotovoltaice, primite prin formularul Cere Ofertă. Firmele de instalare pot revendica maxim 3 sloturi per cerere.',
  alternates: { canonical: '/cereri' },
};


// Zecimala are sens doar la sistemele mici, unde 0,5 kW chiar schimbă oferta.
// Peste 10 kW „≈155,2 kW" ar sugera o precizie pe care estimarea nu o are.
function formatKw(kwp: number): string {
  return kwp >= 10 ? String(Math.round(kwp)) : String(kwp).replace('.', ',');
}

// Câmpul e text liber în Sheets („10", „5,5", „10 kW"): contează primul număr.
function parsePutere(raw: string): number | null {
  const n = parseFloat(raw.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default async function CereriPage() {
  let leads: PublicLead[] = [];
  const claimCounts: Record<string, number> = {};
  // Câte firme urmăresc o cerere pe care clientul se informează. Nu e „loc
  // ocupat": e semnalul că altcineva așteaptă și el reactivarea.
  const watchCounts: Record<string, number> = {};

  try {
    const [publicLeads, claims, watches] = await Promise.all([getPublicLeads(), getClaims(), getWatches()]);
    leads = publicLeads;
    for (const c of claims) {
      // Renunțările și cererile marcate „neconcretizat" nu ocupă locuri —
      // aceeași regulă ca la revendicare (claimsHeldForLead), altfel feedul ar
      // arăta plină o cerere pe care API-ul o acceptă.
      if (!claimOccupiesLeadSlot(c)) continue;
      claimCounts[c.leadId] = (claimCounts[c.leadId] || 0) + 1;
    }
    for (const w of watches) {
      watchCounts[w.leadId] = (watchCounts[w.leadId] || 0) + 1;
    }
  } catch (err) {
    // Fără credențiale Sheets (build local, preview) pagina rămâne funcțională, cu feed gol.
    // Cu credențiale, o eroare trecătoare nu mai salvează pagina goală (12 oct 2026).
    console.error('[cereri] failed to load leads:', err);
    rethrowIfSheetsConfigured(err);
  }

  const cards: LeadCardData[] = leads.map((l) => {
    // O cerere reactivată („sunt gata", după ce omul se informa) se datează de
    // la reactivare: pentru firmă e o cerere de azi, nu una de acum două luni.
    // La fel cererea confirmată de client pe email („încă vreau oferte", 21 sept
    // 2026): urcă în feed de la confirmare. Contează ultimul semn de viață.
    // Și cererea programată, de la intrarea ei în feed (16 dec 2026): pentru firmă
    // e o cerere nouă, cu montajul peste o lună.
    const freshSince =
      [l.id, l.reactivataLa, l.confirmataLa, l.programataInFeedLa].filter(Boolean).sort().at(-1) || l.id;
    const dinProgramate = Boolean(l.programataInFeedLa) && freshSince === l.programataInFeedLa;
    // „Reactivată” nu are sens pe o cerere programată (clientul a ales o lună) și
    // nici după intrarea ei în feed, unde contează luna montajului.
    const reactivata = Boolean(l.reactivataLa) && !l.programata && !dinProgramate;
    // Pe cardul din „Programate” contează luna montajului, nu confirmarea de pe
    // email: „confirmată acum 2 zile” lângă „Montaj februarie” se citea ciudat
    // (Radu, 16 dec 2026). Acolo cardul spune doar când a venit cererea.
    const confirmata = !l.programata && Boolean(l.confirmataLa) && freshSince === l.confirmataLa;
    const ageDays = calendarAgeDays(freshSince);
    // 57% dintre cererile de după 18 aug 2026 vin fără putere: omul bifează „nu
    // știu, aștept recomandarea instalatorului", ceea ce e un răspuns corect,
    // dar lasă cardul fără niciun reper de dimensionare. Consumul îl completează
    // mai des, așa că de acolo scoatem puterea orientativă — aceeași formulă ca
    // în calculator (`sizeKwp`), marcată vizibil ca estimare.
    const consum = parseConsumLunar(l.consumLunar);
    // La retrofit puterea declarată e a sistemului pe care omul îl ARE deja, nu
    // a cererii, deci nu se estimează nimic din consum: ar fi dimensionarea unui
    // sistem pe care nu îl cere. Pentru „doar baterie" reperul util e cu totul
    // altul, capacitatea, și vine din tabelul de dimensionare din ghid.
    const retrofit = isRetrofit(l.tipLucrare);
    const kwpEstimat = !retrofit && !l.putere && consum
      ? sizeKwp(consum.kwhLunar, l.judet, mountingForRoof(l.tipAcoperis))
      : null;
    // Capacitatea de afișat la „doar baterie". Necesarul tehnic decide singur
    // doar pe fonduri proprii. Pe Casa Verde Baterii nu: programul finanțează de
    // la pragul lui în sus (10 kWh din 9 sept 2026, era 12), deci aia e
    // capacitatea pe care omul o va cumpăra, oricât
    // de mic i-ar fi consumul. Prosumatorul din București scrisese „15" în
    // formular exact ca să prindă pragul, iar un card care i-ar fi arătat firmei
    // „5-7 kWh" ar fi ratat singurul număr care contează la el.
    const doarBaterie = l.tipLucrare === 'doar-baterie';
    const baterie = doarBaterie && consum ? bracketFor(consum.kwhLunar) : null;
    const [bMin, bMax] = baterie ? baterie.capacity : [0, 0];
    const subPragAfm = l.finantare === 'afm-baterii' && bMax < PROGRAM.minKwh;
    return {
      id: l.id,
      tipLabel: getProjectTypeLabel(l.tipProiect),
      judet: l.judet,
      putereKw: retrofit ? null : parsePutere(l.putere) ?? kwpEstimat,
      putereLabel: l.putere
        ? `${retrofit ? 'are ' : ''}${l.putere} kW`
        : kwpEstimat
          ? `≈${formatKw(kwpEstimat)} kW`
          : '',
      putereEstimata: !l.putere && Boolean(kwpEstimat),
      // Cifra clientului bate orice calcul de-al nostru: dacă a spus câți kWh
      // vrea, aia e cererea. Estimarea intră doar când n-a spus, iar la AFM
      // pornește de la pragul programului, nu de la necesarul din consum.
      bateriaLabel: doarBaterie && l.capacitateBaterie
        ? `baterie ${l.capacitateBaterie} kWh`
        : !baterie
          ? ''
          : subPragAfm
            ? `baterie ≈${PROGRAM.minKwh} kWh (pragul AFM)`
            : `baterie ≈${bMin === bMax ? bMin : `${bMin}-${bMax}`} kWh`,
      bateriaEstimata: doarBaterie && !l.capacitateBaterie && Boolean(baterie),
      tipLucrare: l.tipLucrare,
      tipLucrareLabel: l.tipLucrare ? getWorkTypeShort(l.tipLucrare) : '',
      suprafata: l.suprafata,
      segment: l.segment,
      postedLabel: l.programata
        ? `trimisă pe ${formatShortDate(l.id).replace(` ${new Date().getFullYear()}`, '')}`
        : confirmata
        ? `confirmată ${cerereAgeLabel(ageDays)}`
        : reactivata
          ? `reactivată ${cerereAgeLabel(ageDays)}`
          : cerereAgeLabel(ageDays),
      ageDays,
      // Punctajul estimativ Casa Verde Baterii, doar când clientul a spus ce
      // capacitate vrea (lib/cvb-score).
      cvb: cvbEstimate(l),
      seInformeaza: l.seInformeaza,
      // Programata intrată în feed are montajul peste o lună: se judecă ca „în 1-3 luni”.
      gataDeOferta: hasReadyAnswers({ ...l, termen: dinProgramate ? '1-3-luni' : l.termen }) && !l.seInformeaza,
      programata: l.programata,
      lunaMontaj: l.programata || dinProgramate ? l.lunaMontaj : '',
      informezMotiv: l.seInformeaza ? informezMotiv({ blocaj: l.blocaj, finantare: l.finantare }) : '',
      reactivata,
      confirmata,
      confirmataLabel: confirmata ? formatShortDate(l.confirmataLa) : '',
      mesaj: l.mesaj,
      mesajComplet: l.mesajComplet,
      acoperisLabel: l.tipAcoperis ? getRoofTypeLabel(l.tipAcoperis) : '',
      fazareLabel: l.fazare ? getPhaseLabel(l.fazare) : '',
      // Invertorul existent (19 nov 2026), la retrofit și la „Baterii prin AFM”:
      // din formular sau confirmat cu Watt AI. Coloanele se scriu doar acolo.
      invertorLabel: getInvertorLabel(l.invertorTip, l.invertorModel),
      invertorWatt: l.invertorSursa === 'watt',
      bransamentLabel: l.bransament ? getConnectionShort(l.bransament) : '',
      // Firma gândește în kWh, clientul în factură: pe rezidențial arătăm și
      // cealaltă unitate. Pe comercial nu, tariful-ipoteză e cel casnic.
      consumLunar: !consum
        ? l.consumLunar
        : l.segment === 'rezidential'
          ? `${consum.label} (${consum.echivalent})`
          : consum.label,
      finantare: l.finantare || '',
      // „Baterii prin AFM · Face și fără finanțare” (16 nov 2026): răspunsul la
      // „Cât depinde proiectul de finanțare?”, lângă program.
      finantareLabel: l.finantare
        ? [getFinancingShort(l.finantare), getDependentaLabel(l.dependentaFinantare)].filter(Boolean).join(' · ')
        : '',
      finantareTone: getFinancingTone(l.finantare),
      stocareLabel: l.stocare ? getYesNoLabel(l.stocare) : '',
      wallboxLabel: l.wallbox ? getYesNoLabel(l.wallbox) : '',
      termen: l.termen || '',
      termenLabel: termenCuLuna(l),
      intervalApelLabel: l.intervalApel ? getCallWindowLabel(l.intervalApel) : '',
      bugetLabel: getBudgetLabel(l.buget),
      // Fără textul de la „Altceva”: pe feedul public rămâne doar eticheta.
      scopLabel: getScopLabel(l.scop),
      arePoze: l.arePoze,
      nrPoze: l.nrPoze,
      verificata: l.verificata,
    };
  });

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Cereri Clienți', url: '/cereri' },
        ])}
      />

      {/* Partenerii stau pe computer într-o coloană lipită în dreapta, ca pe ghiduri
          (Radu, 15 dec 2026): rămân pe ecran cât firma derulează cererile. Pe telefon
          și tabletă nu e loc de coloană, deci apar între cereri. Exemplarul ascuns nu
          numără impresii: un element cu `display: none` nu intersectează ecranul. */}
      <div className="max-w-7xl mx-auto px-4 py-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
      <div className="min-w-0">
        {/* Firma logată, pe telefon, vine aici din bara de jos: direct la cereri. */}
        <div data-doar-vizitatori>
          <Breadcrumbs items={[{ label: 'Cereri Clienți' }]} />
        </div>

        <div data-doar-vizitatori className="mt-6 mb-6 sm:mb-8 max-w-3xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Cereri active de la clienți
          </h1>
          {/* Scurt intenționat: pașii, plafonul de firme și condiția de acces
              sunt în caseta de mai jos, iar pe telefon intro-ul e singurul text
              care se vede până la prima cerere. */}
          <p className="text-gray-500 mt-2">
            Cereri reale din formularul{' '}
            <Link href="/cere-oferta" className="text-primary-dark underline hover:no-underline">
              Cere Ofertă
            </Link>
            . Revendici una și primești contactul clientului în portal.
          </p>
          {/* Google trimite aici și clienți care caută „cerere ofertă panouri
              fotovoltaice” (16 dec 2026): un rând care îi duce la formular. */}
          <p className="text-sm text-gray-500 mt-2">
            Căutați un instalator?{' '}
            <Link href="/cere-oferta?sursa=cereri" className="text-primary-dark font-medium underline hover:no-underline">
              Cerere ofertă panouri fotovoltaice, gratuit
            </Link>
          </p>
        </div>

        <InstallerBanner />

        {cards.length === 0 ? (
          <div className="bg-surface rounded-xl border border-border p-10 text-center">
            <p className="text-gray-600 font-medium">Nicio cerere activă momentan.</p>
            <p className="text-sm text-gray-500 mt-2">
              Cererile noi apar aici imediat ce clienții le trimit.{' '}
              <Link href="/listeaza-firma" className="text-primary-dark underline hover:no-underline">
                Listează-ți firma
              </Link>{' '}
              ca să fii notificat primul.
            </p>
          </div>
        ) : (
          /* Numărătoarea stă în LeadFeed, nu aici: feedul pornește pe o
             fereastră de vechime, iar un total server-side ar contrazice
             numărul de carduri de sub el. */
          <LeadFeed
            cards={cards}
            claimCounts={claimCounts}
            watchCounts={watchCounts}
            // Singura pagină cu audiență de instalatori, deci partenerii apar aici
            // cu mesajul lor B2B: între cereri pe telefon, în coloana din dreapta pe computer.
            sponsor={<SponsorBanner position="cereri" title="Parteneri pentru instalatori" />}
            sidebar
          />
        )}

      </div>
        {/* `max-h`: cardul cu poze și pachete poate trece de înălțimea unui laptop, iar
            fără limită butoanele de jos n-ar apărea niciodată pe un element lipit. */}
        <aside className="hidden lg:block sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto [scrollbar-width:none]">
          <SponsorBanner position="cereri" title="Parteneri pentru instalatori" />
        </aside>
      </div>
    </>
  );
}
