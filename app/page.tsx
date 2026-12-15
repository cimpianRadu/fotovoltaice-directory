import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { existsSync } from 'fs';
import { join } from 'path';

const HERO_IMAGE_EXTENSIONS = ['webp', 'png', 'jpg'];

function getHeroImage(slug: string): string | null {
  for (const ext of HERO_IMAGE_EXTENSIONS) {
    const filename = `${slug}.${ext}`;
    if (existsSync(join(process.cwd(), 'public', 'images', 'guides', filename))) {
      return `/images/guides/${filename}`;
    }
  }
  return null;
}
import FAQ from '@/components/seo/FAQ';
import JsonLd from '@/components/seo/JsonLd';
import HomeLeadHero from '@/components/home/HomeLeadHero';
import SponsorBanner from '@/components/sponsor/SponsorBanner';
import PremiumPoolSection from '@/components/promo/PremiumPoolSection';
import { getCompanies, getCountiesWithFirms, getPremiumCompanies, slugifyCounty } from '@/lib/utils';
import {
  calendarAgeDays,
  cerereAgeLabel,
  getProjectTypeLabel,
  getFinancingShort,
  getFinancingTone,
  type FinancingTone,
} from '@/lib/utils-shared';
import { getPublicLeads, getLeadsSince, getClaims, rethrowIfSheetsConfigured, type PublicLead } from '@/lib/sheets';
import { generateOrganizationJsonLd, generateWebSiteJsonLd, generateFAQJsonLd } from '@/lib/seo';
import { PRICING } from '@/lib/pricing';
import HomeInstalatoriCta from '@/components/home/HomeInstalatoriCta';
import HomeFindInstaller from '@/components/home/HomeFindInstaller';
import guidesData from '@/data/guides.json';

// Teaser-ul de cereri vine din Google Sheets — regenerare la 5 minute, ca /cereri.
export const revalidate = 300;


const COMPANY_COUNT = getCompanies().length;
const COUNTY_COUNT = getCountiesWithFirms().length; // „Județe acoperite”: sediu sau acoperire declarată
const ANRE_COUNT = getCompanies().filter((c) => c.anreMatch !== null).length;

// Lightweight client search index — firm name → page, county → judet page
const FIRM_INDEX = getCompanies().map((c) => ({ name: c.name, slug: c.slug }));
const COUNTY_INDEX = getCountiesWithFirms().map((name) => ({ name, slug: slugifyCounty(name) }));
// Toate județele acoperite, nu doar primele 6 (15 dec 2026, raportul de
// vizibilitate). Paginile de județ stau pe locul 8–18 la „panouri fotovoltaice
// + oraș”, iar home-ul e pagina cea mai puternică din site: un link de aici spre
// fiecare le ajută să urce. Alfabetic, ca omul să-și găsească județul repede.
const ALL_COUNTIES = [...COUNTY_INDEX].sort((a, b) => a.name.localeCompare(b.name, 'ro'));

// Cele mai citite ghiduri din Search Console (15 nov–13 dec 2026), nu ultimele
// publicate: un vizitator nou are mai mult de câștigat din ce caută lumea.
// De revăzut la raportul lunar de vizibilitate.
const MOST_READ_GUIDES = [
  'pret-kw-prosumator-2026-per-furnizor-eon-hidro-ppc-electrica-premier',
  'lista-firme-autorizate-afm-casa-verde-fotovoltaice-2026',
  'baterie-huawei-luna2000-modele-capacitati-casa-verde-2026',
];

export const metadata: Metadata = {
  alternates: {
    canonical: '/',
  },
};

const homeFaqs = [
  {
    question: 'Cum găsesc un instalator autorizat de panouri fotovoltaice în România?',
    answer: `Pe instalatori-fotovoltaice.ro poți compara ${COMPANY_COUNT} de firme de instalare panouri fotovoltaice verificate, cu date din registre publice. Filtrează după județ, specializare și certificări ANRE pentru a găsi instalatorul potrivit.`,
  },
  {
    question: 'Ce certificări trebuie să aibă un instalator de panouri fotovoltaice?',
    answer:
      'Un instalator autorizat trebuie să dețină atestat ANRE tip C2A (obligatoriu pentru sisteme fotovoltaice comerciale), și ideal certificări ISO 9001 (calitate) și ISO 14001 (mediu). Pe platforma noastră poți verifica certificările fiecărei firme.',
  },
  {
    question: 'Cât costă instalarea unui sistem fotovoltaic comercial?',
    answer:
      'Costul variază între 600-900 EUR/kWp instalat, în funcție de dimensiunea sistemului. Un sistem de 100 kWp pentru o hală medie costă între 65.000 și 85.000 EUR, cu amortizare în 4-6 ani. Cere ofertă de la mai mulți instalatori pentru cel mai bun preț.',
  },
  {
    question: 'Cât durează instalarea unui sistem fotovoltaic comercial?',
    answer:
      'De la evaluare până la punerea în funcțiune, procesul durează 4-12 săptămâni, în funcție de dimensiunea proiectului și de obținerea avizelor necesare.',
  },
  {
    question: 'Ce garanții primesc de la instalatorul de panouri fotovoltaice?',
    answer:
      'Standard: 25-30 ani pe panouri (garanție de performanță), 10-12 ani pe invertoare, 5-10 ani pe manoperă. Instalatorii autorizați de pe platforma noastră oferă garanții extinse și contract de mentenanță.',
  },
  {
    question: 'Cum funcționează statutul de prosumator pentru firme?',
    answer:
      'Ca prosumator comercial, produceți energie pentru consum propriu și vindeți surplusul la prețul pieței. Capacitatea maximă este de 400 kWp fără licență ANRE. Un instalator autorizat vă ajută cu dosarul de prosumator.',
  },
];

// Banda de cereri stă pe navy, deci tonurile de finanțare au nevoie de variante
// deschise. Perechea de mai jos ține aceleași trei stări ca pe /cereri.
const HOME_FINANCING_TEXT: Record<FinancingTone, string> = {
  ready: 'text-emerald-300',
  credit: 'text-sky-300',
  program: 'text-amber-300',
  unknown: 'text-white/50',
};

const HOME_FINANCING_DOT: Record<FinancingTone, string> = {
  ready: 'bg-emerald-400',
  credit: 'bg-sky-400',
  program: 'bg-amber-400',
  unknown: 'bg-white/30',
};

/**
 * Cereri active. Mutate sub hero pe 25 aug 2026, în locul celor trei bife generice
 * („Firme din zona ta", „Calculator potrivit", „Ghiduri pe înțelesul tău"), care nu
 * spuneau nimic verificabil. Din 1 nov 2026 stau în hero, în locul benzii „Sunteți
 * instalator?": firma vede direct ce ar putea prelua, iar pagina scapă de o secțiune.
 *
 * Din 16 sept 2026 blocul se adresează INSTALATORULUI: butonul mare duce în feedul
 * de cereri („Vezi toate cererile"), nu în formularul de ofertă. Clientul are deja
 * cardurile din hero și butonul „Cere oferte" din header. (Între 25 aug și 16 sept
 * butonul zicea „Cere și dumneavoastră o ofertă”, pe ideea că două audiențe lipite
 * se anulează; decizia userului a fost să dea secțiunea firmelor.)
 *
 * Cardurile duc din 3 sept 2026 în cererea respectivă din feed
 * (`/cereri?cerere=<id>`), nu tot în formular: cine dă click pe o cerere anume vrea
 * cererea aia, iar un click care ateriza în formularul de ofertă era o promisiune
 * ruptă. Instalatorul ajunge direct la butonul de revendicare; clientul ajunge
 * într-o pagină care îi explică ce e feedul și îi dă înapoi linkul spre Cere Ofertă.
 */
function RecentRequests({ cereri, total }: { cereri: PublicLead[]; total: number }) {
  return (
    <div className="mt-5 pt-4 sm:mt-6 sm:pt-5 border-t border-white/10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-3">
        <div>
          <p className="text-xs font-semibold text-primary-light uppercase tracking-wider mb-1">
            Cereri primite recent
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-white">
            {total} de cereri de ofertă în așteptare
          </h2>
          <p className="text-white/70 mt-0.5 text-sm">
            Oameni care caută instalator chiar acum. Firmele cu atestat ANRE le pot prelua
            gratuit, cu datele complete ale cererii.
          </p>
        </div>
        <Link
          href="/cereri"
          data-umami-event="home_cereri_click"
          data-umami-event-tinta="toate"
          className="hidden sm:inline-flex shrink-0 items-center gap-2 bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors"
        >
          Vezi toate cererile
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
          </svg>
        </Link>
      </div>

      {/* Cardurile și pe telefon, din 11 nov 2026 (cerut de Radu): până atunci
          apăreau doar de la `sm`, ca să nu coboare slotul de partener, iar
          instalatorul de pe telefon vedea un titlu fără nicio cerere sub el. Pe
          telefon fiecare card e strâns pe două rânduri, fără eticheta de segment
          (tipul de proiect o spune deja), iar butonul vine după carduri. */}
      <div className="grid gap-2 sm:gap-3 sm:grid-cols-3">
        {cereri.map((c) => (
          <Link
            key={c.id}
            href={`/cereri?cerere=${encodeURIComponent(c.id)}`}
            data-umami-event="home_cereri_click"
            data-umami-event-tinta="card"
            className="rounded-xl bg-white/5 border border-white/10 hover:border-primary/50 hover:bg-white/10 transition-all px-3 py-2.5 sm:p-3"
          >
            <div className="flex items-center justify-between gap-2 sm:mb-1.5">
              <span
                className={`hidden sm:inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  c.segment === 'rezidential'
                    ? 'bg-emerald-400/15 text-emerald-300'
                    : 'bg-primary/20 text-primary'
                }`}
              >
                {c.segment === 'rezidential' ? 'Rezidențial' : 'Comercial'}
              </span>
              <p className="sm:hidden min-w-0 truncate font-semibold text-white text-sm">
                {getProjectTypeLabel(c.tipProiect)}
              </p>
              <span className="shrink-0 text-xs text-white/50">{cerereAgeLabel(calendarAgeDays(c.id))}</span>
            </div>
            <p className="hidden sm:block font-semibold text-white text-sm">{getProjectTypeLabel(c.tipProiect)}</p>
            <p className="text-white/60 text-[13px] sm:text-sm mt-0.5">
              {[c.judet, c.putere ? `${c.putere} kW` : null, c.suprafata ? `${c.suprafata} mp` : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {/* Aceeași informație ca pe /cereri, dar pe fundal navy: tonurile
                din LeadCard sunt pentru fundal alb și n-ar avea contrast aici. */}
            {c.finantare && (
              <p
                className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${
                  HOME_FINANCING_TEXT[getFinancingTone(c.finantare)]
                }`}
              >
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 rounded-full ${
                    HOME_FINANCING_DOT[getFinancingTone(c.finantare)]
                  }`}
                />
                {getFinancingShort(c.finantare)}
              </p>
            )}
          </Link>
        ))}
      </div>

      <Link
        href="/cereri"
        data-umami-event="home_cereri_click"
        data-umami-event-tinta="toate"
        className="sm:hidden mt-3 flex w-full items-center justify-center gap-2 bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors"
      >
        Vezi toate cererile
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
        </svg>
      </Link>

      {/* Banda „Pentru firme de instalare” s-a mutat aici pe 15 dec 2026: avea un
          click în 30 de zile pe home, iar instalatorul care se uită la cereri e
          exact omul căruia îi folosește linkul. */}
      <p className="mt-3 text-sm text-white/70">
        Sunteți instalator? <HomeInstalatoriCta compact />
      </p>
    </div>
  );
}

export default async function HomePage() {
  const hasPremium = getPremiumCompanies().length > 0;

  // Fail-open: fără credențiale Sheets (build local) secțiunea de cereri dispare.
  let cereri: PublicLead[] = [];
  let cereriTotal = 0;
  try {
    const leads = await getPublicLeads();
    cereriTotal = leads.length;
    cereri = leads.slice(0, 3);
  } catch (err) {
    console.error('[home] failed to load cereri teaser:', err);
    rethrowIfSheetsConfigured(err);
  }

  // Dovada de activitate din capul paginii. Înainte stăteau acolo numărul de
  // instalatori și cel de atestate, adică inventar: câți sunt în raft. Cifrele
  // de mai jos spun altceva, că platforma chiar se mișcă în ambele sensuri, iar
  // pentru omul care tocmai a aterizat aia e întrebarea, nu câte firme avem.
  //
  // Ce NU punem aici, deliberat: „oferte trimise". Depinde de firmă să bifeze
  // „ofertat" în portal, iar la 25 aug 2026 erau 8 din 86 de revendicări. O
  // cifră pe care n-o controlăm și care arată mai rău decât e realitatea.
  //
  // Și de ce scrie „preluări", nu „contactări": o revendicare înseamnă că firma a
  // luat cererea, nu că a și sunat. Coloana „Contactat la" era completată la UNA
  // din 86 pe 25 aug 2026, deci „contactări" ar fi o afirmație pe care n-o putem
  // susține dacă ne-o cere cineva.
  //
  // Atestatul ANRE nu se pierde: rămâne în subtitlul de deasupra și în secțiunea
  // „De ce", unde e argumentat, nu doar numărat.
  let activity: { cereri: number; preluari: number } | null = null;
  try {
    const [toate, claims] = await Promise.all([getLeadsSince(new Date(0)), getClaims()]);
    // Ascunsele și duplicatele nu sunt cereri, sunt zgomot de registru.
    const reale = toate.filter((l) => l.status !== 'Ascuns' && !l.duplicatAl);
    if (reale.length > 0) {
      activity = { cereri: reale.length, preluari: claims.length };
    }
  } catch (err) {
    console.error('[home] failed to load activity stats:', err);
    rethrowIfSheetsConfigured(err);
  }

  return (
    <>
      <JsonLd data={generateWebSiteJsonLd()} />
      <JsonLd data={generateOrganizationJsonLd()} />
      <JsonLd data={generateFAQJsonLd(homeFaqs)} />

      {/* Hero — pasul 1 al formularului, direct în pagină. Vezi HomeLeadHero
          pentru cifrele care au scos ușile „Casa mea / Firma mea" de aici. */}
      <HomeLeadHero
        activity={activity}
        installerCount={COMPANY_COUNT}
        anreCount={ANRE_COUNT}
        requests={cereri.length > 0 ? <RecentRequests cereri={cereri} total={cereriTotal} /> : null}
      />

      {/* Sponsor. Prima oprire după hero, din 3 sept 2026. Înainte stătea deasupra
          titlului „Instalatori Recomandați", la 35% din pagină: pe telefon asta
          înseamnă 3,6 ecrane de derulat, adică un slot plătit pe care majoritatea
          vizitatorilor de pe mobil nu îl vedea niciodată. Regula care l-a pus acolo
          rămâne respectată — un partener care nu e instalator nu are voie să apară
          sub titlul „Instalatori Recomandați", fiindcă s-ar citi ca firmă
          recomandată din director — doar că acum e mult deasupra lui. */}
      <section className="max-w-7xl mx-auto px-4 py-8">
        <SponsorBanner position="homepage" />
      </section>

      {/* Căutarea după firmă sau județ, coborâtă aici din hero pe 21 sept 2026,
          când locul ei din hero l-au luat testimonialele. */}
      <section className="max-w-7xl mx-auto px-4 pb-14">
        <HomeFindInstaller firms={FIRM_INDEX} counties={COUNTY_INDEX} topCounties={ALL_COUNTIES} />
      </section>

      {/* Featured Companies — Premium pool when available, else promote ad packages */}
      <section className="max-w-7xl mx-auto px-4 py-16">
        {/* Calculatoarele, ca două linkuri spre paginile lor (15 dec 2026). Pe home
            erau widgeturi întregi cu taburi: 216 pași completați în 30 de zile, dar
            3 click-uri spre cerere. Pe paginile proprii au tot ce le trebuie. */}
        <div className="mb-12 grid gap-3 sm:grid-cols-2">
          {[
            {
              href: '/calculator-panouri-fotovoltaice',
              title: 'Calculator sistem fotovoltaic',
              body: 'Cât costă sistemul pentru consumul dumneavoastră și în câți ani se amortizează.',
            },
            {
              href: '/calculator-casa-verde-baterii',
              title: 'Calculator baterie Casa Verde',
              body: 'Ce capacitate vă trebuie și ce punctaj obțineți la programul de stocare.',
            },
          ].map((c) => (
            <Link
              key={c.href}
              href={c.href}
              data-umami-event="home_calculator_link"
              data-umami-event-tinta={c.href}
              className="group flex items-start gap-4 rounded-xl border border-border bg-white p-5 hover:border-primary/40 hover:shadow-md transition-all"
            >
              <span aria-hidden className="shrink-0 grid place-items-center w-10 h-10 rounded-lg bg-primary/10 text-primary-dark">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <rect x="5" y="3" width="14" height="18" rx="2" />
                  <path strokeLinecap="round" d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h4" />
                </svg>
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-gray-900 group-hover:text-primary-dark transition-colors">
                  {c.title} &rarr;
                </span>
                <span className="block text-sm text-gray-500 mt-0.5 leading-snug">{c.body}</span>
              </span>
            </Link>
          ))}
        </div>

        {hasPremium ? (
          <>
            <PremiumPoolSection
              title="Instalatori de Panouri Fotovoltaice Recomandați"
              subtitle="Firme partenere Premium — verificate cu atestat ANRE și experiență dovedită"
            />
            <div className="text-center">
              <Link
                href="/firme"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary-dark hover:text-primary transition-colors"
              >
                Vezi toate firmele &rarr;
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-gray-900">Instalatori de Panouri Fotovoltaice Recomandați</h2>
              <p className="text-gray-500 mt-1">Firme verificate cu atestat ANRE și experiență dovedită</p>
            </div>

            <Link
              href="/publicitate"
              className="block rounded-xl border-2 border-primary/30 bg-primary/5 p-5 sm:p-6 hover:border-primary/50 hover:shadow-md transition-all group"
            >
              <div className="flex items-center justify-between gap-4 mb-2">
                <p className="text-xs font-semibold text-primary-dark uppercase tracking-wider">
                  Promovează-ți firma pe platformă
                </p>
                <span className="text-xs text-primary-dark font-medium group-hover:underline hidden sm:inline">
                  Vezi pachetele &rarr;
                </span>
              </div>
              <p className="text-sm text-gray-700 leading-relaxed">
                Listare <strong>gratuită</strong> pentru instalatori. Pentru vizibilitate mai mare: Slot Popup <strong>{PRICING.popup.monthly}€</strong>, Premium <strong>{PRICING.premium.monthly}€</strong> (peste tot pe site) sau un studiu de caz colaborativ. Audiență din nișa fotovoltaică.
              </p>
            </Link>

            <div className="mt-6 text-center">
              <Link
                href="/firme"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary-dark hover:text-primary transition-colors"
              >
                Vezi toate firmele &rarr;
              </Link>
            </div>
          </>
        )}
      </section>


      {/* Încredere + verificare ANRE, strâns pe 10 septembrie 2026 dintr-un bloc
          pe două coloane (text lung, trei statistici, patru bife și un card mare)
          într-o singură bandă. Bifele repetau ce scrie deja în hero și în fișele
          de firmă; ce nu se găsea altundeva e verificatorul ANRE, care rămâne cu
          buton propriu. */}
      <section className="bg-surface border-y border-border">
        <div className="max-w-7xl mx-auto px-4 py-12">
          <div className="flex flex-col lg:flex-row lg:items-center gap-8 lg:gap-12">
            <div className="lg:flex-1">
              <h2 className="text-2xl font-bold text-gray-900 mb-3">
                Date verificate, nu liste copiate
              </h2>
              <p className="text-gray-600 text-sm leading-relaxed max-w-xl">
                Fiecare firmă are CUI verificat în registre publice, cifre financiare din
                bilanțurile oficiale și atestatul ANRE confirmat live din portal.anre.ro, nu copiat
                o dată și lăsat să se învechească.
              </p>
              <div className="grid grid-cols-3 gap-3 mt-6 max-w-md">
                <div className="text-center p-3 rounded-lg bg-white border border-border">
                  <div className="text-2xl font-bold text-primary-dark">{COMPANY_COUNT}</div>
                  <div className="text-xs text-gray-500 mt-0.5">Firme verificate</div>
                </div>
                <div className="text-center p-3 rounded-lg bg-white border border-border">
                  <div className="text-2xl font-bold text-primary-dark">{ANRE_COUNT}</div>
                  <div className="text-xs text-gray-500 mt-0.5">Cu atestat ANRE</div>
                </div>
                <div className="text-center p-3 rounded-lg bg-white border border-border">
                  <div className="text-2xl font-bold text-primary-dark">{COUNTY_COUNT}</div>
                  <div className="text-xs text-gray-500 mt-0.5">Județe acoperite</div>
                </div>
              </div>
            </div>

            <div className="lg:w-80 shrink-0 bg-white rounded-2xl border border-border shadow-sm p-6">
              <h3 className="font-bold text-gray-900 mb-1.5">Verificare atestat ANRE</h3>
              <p className="text-sm text-gray-500 mb-5 leading-relaxed">
                Căutați o firmă după nume sau CUI și vedeți certificările direct din registrul
                oficial. Gratuit, și pentru firme care nu sunt pe platformă.
              </p>
              <Link
                href="/verificare-anre"
                className="inline-flex items-center gap-2 bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-5 py-2.5 rounded-lg transition-colors"
              >
                Verificați un instalator
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                </svg>
              </Link>
              <p className="text-xs text-gray-400 mt-3">Date în timp real din portal.anre.ro</p>
            </div>
          </div>
        </div>
      </section>

      {/* Guides */}
      <section className="bg-surface border-y border-border">
        <div className="max-w-7xl mx-auto px-4 py-16">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">Cele mai citite ghiduri</h2>
              <p className="text-gray-500 mt-1">Informații verificate pentru decizii informate</p>
            </div>
            <Link
              href="/ghid"
              className="hidden sm:inline-flex text-sm font-medium text-primary-dark hover:text-primary transition-colors"
            >
              Toate ghidurile &rarr;
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MOST_READ_GUIDES.map((slug) => guidesData.guides.find((g) => g.slug === slug))
              .filter((g): g is (typeof guidesData.guides)[number] => !!g && g.published !== false)
              .map((guide) => {
                const heroImage = getHeroImage(guide.slug);
                return (
                  <Link
                    key={guide.slug}
                    href={`/ghid/${guide.slug}`}
                    className="flex flex-col rounded-xl border border-border hover:border-primary/30 hover:shadow-md transition-all bg-white overflow-hidden"
                  >
                    {heroImage && (
                      <Image
                        src={heroImage}
                        alt={guide.title}
                        width={600}
                        height={315}
                        className="w-full h-40 object-cover"
                      />
                    )}
                    <div className="p-5">
                      <h3 className="font-semibold text-gray-900 mb-2 text-sm leading-snug">
                        {guide.title}
                      </h3>
                      <p className="text-xs text-gray-500 line-clamp-2">{guide.heroDescription}</p>
                    </div>
                  </Link>
                );
              })}
          </div>

          <div className="mt-6 text-center sm:hidden">
            <Link
              href="/ghid"
              className="text-sm font-medium text-primary-dark hover:text-primary transition-colors"
            >
              Toate ghidurile &rarr;
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-3xl mx-auto px-4 py-16">
        <FAQ items={homeFaqs} title="Întrebări Frecvente" />
      </section>

    </>
  );
}
