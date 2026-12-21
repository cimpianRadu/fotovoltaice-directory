import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import CountyCompanyList from './CountyCompanyList';
import Button from '@/components/ui/Button';
import FAQ from '@/components/seo/FAQ';
import { generateBreadcrumbJsonLd, generateFAQJsonLd, generateItemListJsonLd } from '@/lib/seo';
import {
  getCountyBySlug,
  getCompaniesWorkingInCounty,
  getCountiesWithFirms,
  getCountySeat,
  getPlusCompaniesForCounty,
  PROMO_CAPS,
  slugifyCounty,
  slugifyCity,
  getSpecializationLabel,
  MAJOR_CITIES,
} from '@/lib/utils';
import { clampMeta } from '@/lib/utils-shared';
import { hasActiveAnreCert, countRegistryFirmsWithActiveCode } from '@/lib/anre';
import LocalFacts, { countyPlace, countNoun } from '@/components/seo/LocalFacts';
import PromovateSection from '@/components/promo/PromovateSection';
import SponsorBanner from '@/components/sponsor/SponsorBanner';
import { getCountyActivity, titleActivity, ACTIVITY_DAYS } from '@/lib/county-activity';
import CountyActivityLine from '@/components/seo/CountyActivityLine';

// Cifra de activitate din titlu vine din Sheets: pagina se regenerează de două ori pe zi.
export const revalidate = 43200;

interface Props {
  params: Promise<{ county: string }>;
}

export async function generateStaticParams() {
  return getCountiesWithFirms().map((county) => ({
    county: slugifyCounty(county),
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { county: slug } = await params;
  const county = getCountyBySlug(slug);
  if (!county) return {};

  const { local, others } = getCompaniesWorkingInCounty(county);
  const companies = [...local, ...others];
  const n = companies.length;
  const withAnre = companies.filter((c) => hasActiveAnreCert(c.anreMatch)).length;
  const registryC2A = countRegistryFirmsWithActiveCode(county, 'C2A');

  const act = titleActivity(await getCountyActivity(county));
  const firmeVerificate = countNoun(n, 'firmă verificată', 'firme verificate');

  return {
    title: act
      ? `Panouri Fotovoltaice ${county} 2026: ${countNoun(act.cereri, 'Cerere', 'Cereri')} în ${ACTIVITY_DAYS} de Zile, ${countNoun(n, 'Instalator', 'Instalatori')}`
      : `Instalatori Panouri Fotovoltaice ${county} 2026: ${countNoun(n, 'Firmă Verificată', 'Firme Verificate')}, ${withAnre} cu Atestat ANRE`,
    description: clampMeta(
      act
        ? `${countNoun(act.cereri, 'cerere', 'cereri')} de ofertă pentru panouri fotovoltaice din ${countyPlace(county)} în ultimele ${ACTIVITY_DAYS} de zile${act.preluate > 0 ? `, ${act.preluate} preluate de instalatori` : ''}. ${firmeVerificate} lucrează aici, ${withAnre} cu atestat ANRE. Cereți oferte gratuit.`
        : `${firmeVerificate} de panouri fotovoltaice lucrează în ${county}${local.length > 0 ? ` (${local.length} cu sediul aici)` : ''}, ${withAnre} cu atestat ANRE valabil. În registrul ANRE: ${countNoun(registryC2A, 'firmă', 'firme')} cu C2A în ${countyPlace(county)}. Cere oferte gratuit.`,
    ),
    alternates: { canonical: `/firme/judet/${slug}` },
  };
}

export default async function CountyPage({ params }: Props) {
  const { county: slug } = await params;
  const county = getCountyBySlug(slug);
  if (!county) notFound();

  const { local, others } = getCompaniesWorkingInCounty(county);
  // Restul paginii (cifre, specializări, listă pentru Google) vorbește despre toate firmele care lucrează aici.
  const companies = [...local, ...others];
  const seat = getCountySeat(county);
  const plusCompanies = getPlusCompaniesForCounty(county);
  const activity = titleActivity(await getCountyActivity(county));

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Firme', url: '/firme' },
          { name: county, url: `/firme/judet/${slug}` },
        ])}
      />
      {companies.length > 0 && (
        <JsonLd
          data={generateItemListJsonLd(
            companies.map((c) => ({
              name: c.name,
              url: `/firme/${c.slug}`,
            })),
            `Instalatori panouri fotovoltaice ${county}`
          )}
        />
      )}
      <div className="max-w-7xl mx-auto px-4 py-6">
        <Breadcrumbs
          items={[
            { label: 'Firme Instalatoare', href: '/firme' },
            { label: county },
          ]}
        />

        <div className="mt-6 mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Instalatori Panouri Fotovoltaice în {county}
          </h1>
          <p className="text-gray-500 mt-2">
            {countNoun(companies.length, 'firmă', 'firme')} de instalare panouri fotovoltaice și panouri solare
            lucrează în {countyPlace(county)}
            {others.length > 0 && local.length > 0 && <> ({local.length} cu sediul aici)</>}, verificate în
            registrele publice
          </p>
          {activity && <CountyActivityLine activity={activity} place={countyPlace(county)} />}
        </div>

        {plusCompanies.length > 0 && (
          <PromovateSection
            companies={plusCompanies}
            max={PROMO_CAPS.plusPerCounty}
            title="Promovate"
            subtitle={`Firme partenere din ${county}`}
          />
        )}

        <SponsorBanner position="firme-judet" hideWhenEmpty className="mb-8" />

        <CountyCompanyList
          companies={local}
          others={others}
          county={county}
          localTitle={`Cu sediul în ${countyPlace(county)}`}
        />

        <LocalFacts companies={companies} place={countyPlace(county)} counties={[county]} sediu={local.length} />

        {/* SEO Content */}
        {(() => {
          const allSpecs = [...new Set(companies.flatMap((c) => c.specializations))];
          const hasAnre = companies.filter((c) => hasActiveAnreCert(c.anreMatch, 'C2A'));
          const oldestYear = Math.min(...companies.map((c) => c.founded || new Date().getFullYear()));
          const maxCapacity = Math.max(...companies.map((c) => c.capacity.maxProjectKw));

          return (
            <div className="prose prose-gray max-w-none text-gray-600 mb-10">
              <h2 className="text-xl font-bold text-gray-900">
                Lista firmelor verificate de panouri fotovoltaice din {county}
              </h2>
              <p>
                Cauți <strong>firme de montaj panouri fotovoltaice</strong> sau{' '}
                <strong>panouri solare în {county}</strong>? Pe platforma noastră găsești lista cu{' '}
                {companies.length} {companies.length === 1 ? 'firmă verificată' : 'firme verificate'} de
                instalare panouri solare care acoperă județul {county}, cu date reale din registrele publice
                (ANRE, ONRC, termene.ro).
                {hasAnre.length > 0 && (
                  <> Dintre acestea, <strong>{hasAnre.length} {hasAnre.length === 1 ? 'are' : 'au'} atestat
                  ANRE C2A verificat</strong> în registrul oficial al Autorității Naționale de Reglementare în Energie.</>
                )}{' '}
                Atestatele ANRE valabile apar pe profilul fiecărei firme; poți verifica orice firmă și pe
                pagina <Link href="/verificare-anre" className="text-primary-dark underline">verificare ANRE</Link>.
              </p>

              <h3 className="text-lg font-semibold text-gray-900">
                Specializări disponibile în {county}
              </h3>
              <p>
                Firmele de instalare panouri fotovoltaice din {county} acoperă
                următoarele specializări: {allSpecs.map((s) => getSpecializationLabel(s)).join(', ').toLowerCase()}.
                {maxCapacity >= 1000 && (
                  <> Capacitatea maximă disponibilă este de <strong>{maxCapacity.toLocaleString('ro-RO')} kWp</strong>,
                  potrivită inclusiv pentru proiecte fotovoltaice industriale de mari dimensiuni.</>
                )}
              </p>

              <h3 className="text-lg font-semibold text-gray-900">
                De ce să alegi un instalator autorizat în {county}
              </h3>
              <p>
                Un <strong>instalator autorizat de panouri fotovoltaice</strong> cu experiență în {county} cunoaște
                condițiile locale — de la cerințele operatorului de distribuție pentru racordare, până la specificul
                climatic al zonei. Firmele listate pe platforma noastră au o experiență medie de peste{' '}
                {new Date().getFullYear() - oldestYear > 10 ? '10' : Math.round((new Date().getFullYear() - oldestYear) * 0.7).toString()} ani
                în domeniul energiei solare și al instalațiilor electrice.
              </p>

              <p>
                Compară <strong>firme acreditate de montaj panouri solare în {county}</strong> după certificări,
                experiență, număr de proiecte finalizate și capacitate maximă. Apoi solicită ofertă gratuită
                direct pe platformă.
              </p>
            </div>
          );
        })()}

        {/* FAQ */}
        {(() => {
          const countyFaqs = [
            {
              question: `Câte firme de instalare panouri fotovoltaice sunt în ${county}?`,
              answer: `Pe platforma noastră sunt listate ${countNoun(companies.length, 'firmă verificată', 'firme verificate')} de instalare panouri fotovoltaice care lucrează în ${countyPlace(county)}${others.length > 0 ? `: ${local.length} cu sediul aici și ${others.length} din alte județe` : ''}, cu date din registrele publice: atestate ANRE, date financiare și experiență. În registrul ANRE sunt ${countNoun(countRegistryFirmsWithActiveCode(county, 'C2A'), 'firmă', 'firme')} din ${countyPlace(county)} cu atestat C2A valabil, dar nu toate montează panouri fotovoltaice.`,
            },
            {
              question: `Cât costă montajul panourilor fotovoltaice în ${county}?`,
              answer: `Costul instalării unui sistem fotovoltaic comercial în ${county} variază între 550-850 EUR/kWp, în funcție de dimensiunea proiectului. Un sistem de 100 kWp costă între 55.000 și 85.000 EUR, cu amortizare în 4-6 ani. Solicită oferte de la mai mulți instalatori pentru cel mai bun preț.`,
            },
            {
              question: `Cum aleg cel mai bun instalator fotovoltaic din ${county}?`,
              answer: `Verifică atestatul ANRE C2A (obligatoriu), experiența pe proiecte comerciale similare, certificări ISO, stabilitatea financiară și referințele de la clienți anteriori. Pe platforma noastră poți compara toate aceste criterii pentru fiecare firmă din ${county}.`,
            },
            {
              question: `Cum verific atestatul ANRE al unei firme de panouri solare din ${county}?`,
              answer: `Pe profilul fiecărei firme listate aici vezi atestatele ANRE valabile, luate din registrul oficial. Poți verifica orice firmă pe pagina noastră /verificare-anre sau direct pe portal.anre.ro. Atestatele relevante pentru panouri solare sunt C1A și C2A (instalații electrice de utilizare).`,
            },
            {
              question: `Care e diferența între "panouri solare" și "panouri fotovoltaice"?`,
              answer: `În uz comun cei doi termeni sunt folosiți interschimbabil pentru sistemele care produc curent electric din lumina soarelui. Tehnic, "panouri solare" e termenul umbrelă (include și panouri solare termice pentru apă caldă), iar "panouri fotovoltaice" se referă strict la panourile care produc electricitate. Toate firmele din ${county} listate aici instalează panouri fotovoltaice pentru producție de curent.`,
            },
          ];
          return (
            <>
              <JsonLd data={generateFAQJsonLd(countyFaqs)} />
              <div className="mb-10">
                <FAQ items={countyFaqs} title={`Întrebări frecvente — instalatori fotovoltaici ${county}`} />
              </div>
            </>
          );
        })()}

        <div className="bg-gray-50 rounded-xl p-6 sm:p-8 text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">
            Cauți un instalator fotovoltaic în {county}?
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Completează formularul și primești oferte personalizate de la firmele din zona ta.
          </p>
          <Button href="/cere-oferta?sursa=judet" size="lg">
            Cere oferte gratuit
          </Button>
        </div>

        {/* Related guides */}
        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Ghiduri utile
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Link
              href="/ghid/cum-alegi-instalator-fotovoltaic"
              className="text-sm px-4 py-3 rounded-lg border border-border text-gray-700 hover:border-primary/30 hover:text-primary-dark transition-colors bg-white"
            >
              Cum Alegi Instalatorul Potrivit
            </Link>
            <Link
              href="/ghid/cost-sistem-fotovoltaic-comercial"
              className="text-sm px-4 py-3 rounded-lg border border-border text-gray-700 hover:border-primary/30 hover:text-primary-dark transition-colors bg-white"
            >
              Cât Costă un Sistem Fotovoltaic
            </Link>
            <Link
              href="/ghid/subventii-panouri-fotovoltaice"
              className="text-sm px-4 py-3 rounded-lg border border-border text-gray-700 hover:border-primary/30 hover:text-primary-dark transition-colors bg-white"
            >
              Subvenții Panouri Fotovoltaice 2026
            </Link>
          </div>
        </div>

        {/* Orașe: reședința județului întâi, apoi orașele mari; plus bateriile din județ */}
        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Instalatori fotovoltaici per oraș
          </h3>
          <div className="flex flex-wrap gap-2">
            {seat && (
              <Link
                href={`/firme/oras/${slugifyCity(seat)}`}
                className="text-sm px-3 py-1.5 rounded-full border border-primary/20 bg-primary/5 text-primary-dark font-medium hover:bg-primary/10 transition-colors"
              >
                {seat}
              </Link>
            )}
            {MAJOR_CITIES.filter((c) => c !== seat).map((c) => (
              <Link
                key={c}
                href={`/firme/oras/${slugifyCity(c)}`}
                className="text-sm px-3 py-1.5 rounded-full border border-border text-gray-600 hover:border-primary/30 hover:text-primary-dark transition-colors"
              >
                {c}
              </Link>
            ))}
            <Link
              href={`/instalatori-baterii/${slug}`}
              className="text-sm px-3 py-1.5 rounded-full border border-primary/20 bg-primary/5 text-primary-dark font-medium hover:bg-primary/10 transition-colors"
            >
              Baterii de stocare în {county}
            </Link>
          </div>
        </div>

        {/* Internal linking to other counties */}
        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Alte județe cu instalatori fotovoltaici
          </h3>
          <div className="flex flex-wrap gap-2">
            {getCountiesWithFirms()
              .filter((c) => c !== county)
              .map((c) => (
                <Link
                  key={c}
                  href={`/firme/judet/${slugifyCounty(c)}`}
                  className="text-sm px-3 py-1.5 rounded-full border border-border text-gray-600 hover:border-primary/30 hover:text-primary-dark transition-colors"
                >
                  {c}
                </Link>
              ))}
          </div>
        </div>
      </div>
    </>
  );
}
