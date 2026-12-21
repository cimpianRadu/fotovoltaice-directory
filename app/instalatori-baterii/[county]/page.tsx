import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import Button from '@/components/ui/Button';
import FAQ from '@/components/seo/FAQ';
import { generateBreadcrumbJsonLd, generateFAQJsonLd, generateItemListJsonLd } from '@/lib/seo';
import {
  getCountyBySlug,
  getCompaniesWorkingInCounty,
  getCountiesWithFirms,
  getCountySeat,
  isBatteryInstaller,
  slugifyCounty,
  slugifyCity,
} from '@/lib/utils';
import { clampMeta } from '@/lib/utils-shared';
import { hasActiveAnreCert } from '@/lib/anre';
import { isCasaVerde } from '@/lib/casa-verde';
import { isCasaVerdeBaterii, CVB_INSTALATORI_DATA } from '@/lib/casa-verde-baterii';
import { countNoun, countyPlace } from '@/components/seo/LocalFacts';
import CountyCompanyList from '@/app/firme/judet/[county]/CountyCompanyList';

/**
 * /instalatori-baterii/[județ]: firmele care montează baterii de stocare și lucrează în județ
 * (16 dec 2026). La „instalator baterie în Cluj” sau „baterie la sistemul existent, Ploiești”
 * ChatGPT cita pagini „baterii pe județ” ale altui director; noi n-aveam niciuna.
 * Firmă de baterii = eticheta „stocare-baterii” sau bateriile scrise în descriere.
 */

interface Props {
  params: Promise<{ county: string }>;
}

function batteryFirms(county: string) {
  const { local, others } = getCompaniesWorkingInCounty(county);
  return { local: local.filter(isBatteryInstaller), others: others.filter(isBatteryInstaller) };
}

export async function generateStaticParams() {
  return getCountiesWithFirms().map((county) => ({ county: slugifyCounty(county) }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { county: slug } = await params;
  const county = getCountyBySlug(slug);
  if (!county) return {};
  const { local, others } = batteryFirms(county);
  const n = local.length + others.length;
  if (n === 0) return {};
  return {
    title: `Instalatori Baterii Fotovoltaice ${county} 2026: ${countNoun(n, 'Firmă', 'Firme')}`,
    description: clampMeta(
      `${countNoun(n, 'firmă verificată', 'firme verificate')} care montează baterii de stocare pentru panouri fotovoltaice lucrează în ${countyPlace(county)}${local.length > 0 ? ` (${local.length} cu sediul aici)` : ''}. Baterie la sistem nou sau existent, Casa Verde Baterii. Cereți oferte gratuit.`,
    ),
    alternates: { canonical: `/instalatori-baterii/${slug}` },
  };
}

export default async function BatteryCountyPage({ params }: Props) {
  const { county: slug } = await params;
  const county = getCountyBySlug(slug);
  if (!county) notFound();
  const { local, others } = batteryFirms(county);
  const all = [...local, ...others];
  if (all.length === 0) notFound();

  const place = countyPlace(county);
  const n = all.length;
  const withAnre = all.filter((c) => hasActiveAnreCert(c.anreMatch)).length;
  const onAfm = all.filter((c) => isCasaVerde(c.cui)).length;
  const onCvb = all.filter((c) => isCasaVerdeBaterii(c.slug)).length;
  const seat = getCountySeat(county);

  const faqs = [
    {
      question: `Câte firme montează baterii pentru panouri fotovoltaice în ${county}?`,
      answer: `Pe platforma noastră, ${countNoun(n, 'firmă verificată care montează', 'firme verificate care montează')} baterii de stocare lucrează în ${place}: ${local.length} cu sediul aici și ${others.length} din alte județe. ${withAnre} au atestat ANRE valabil${onAfm > 0 ? `, iar ${onAfm} apar pe lista instalatorilor validați de AFM în Casa Verde Fotovoltaice` : ''}.${onCvb > 0 ? ` La Casa Verde Baterii, ${countNoun(onCvb, 'firmă e', 'firme sunt')} pe lista AFM a instalatorilor aprobați din ${CVB_INSTALATORI_DATA}.` : ''}`,
    },
    {
      question: `Pot pune o baterie la un sistem fotovoltaic pe care îl am deja în ${county}?`,
      answer: `Da. Bateria se leagă fie prin invertorul existent, dacă e hibrid și compatibil cu bateria, fie printr-un invertor de baterie separat, legat în curent alternativ. Ce variantă se potrivește și cât costă depinde de invertorul pe care îl aveți; detaliile sunt în ghidul despre baterie la sistemul existent.`,
    },
    {
      question: `Ce capacitate de baterie îmi trebuie?`,
      answer: `Se dimensionează după consumul de seară și de noapte, nu după puterea panourilor. Pentru programul Casa Verde Baterii contează și punctajul AFM, care urcă odată cu capacitatea până la 15 kWh. Calculatorul Casa Verde Baterii de pe site arată punctajul pe consumul dumneavoastră.`,
    },
    {
      question: `Cum primesc oferte pentru o baterie în ${county}?`,
      answer: `Completați cererea de ofertă, gratuit, și scrieți că vreți baterie. Cererea ajunge la firmele care lucrează în ${place}, iar cele interesate vă sună cu oferta.`,
    },
  ];

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Firme', url: '/firme' },
          { name: county, url: `/firme/judet/${slug}` },
          { name: 'Baterii', url: `/instalatori-baterii/${slug}` },
        ])}
      />
      <JsonLd
        data={generateItemListJsonLd(
          all.map((c) => ({ name: c.name, url: `/firme/${c.slug}` })),
          `Instalatori baterii fotovoltaice ${county}`,
        )}
      />
      <JsonLd data={generateFAQJsonLd(faqs)} />

      <div className="max-w-7xl mx-auto px-4 py-6">
        <Breadcrumbs
          items={[
            { label: 'Firme Instalatoare', href: '/firme' },
            { label: county, href: `/firme/judet/${slug}` },
            { label: 'Baterii' },
          ]}
        />

        <div className="mt-6 mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Instalatori Baterii Fotovoltaice în {county}
          </h1>
          <p className="text-gray-500 mt-2">
            {countNoun(n, 'firmă', 'firme')} care montează baterii de stocare lucrează în {place}
            {local.length > 0 && others.length > 0 && <> ({local.length} cu sediul aici)</>}
          </p>
          <div className="mt-4">
            <Button href="/cere-oferta?sursa=baterii-judet" size="lg">
              Cere oferte pentru baterie
            </Button>
          </div>
        </div>

        <CountyCompanyList
          companies={local}
          others={others}
          county={county}
          localTitle={`Cu sediul în ${place}`}
        />

        <section aria-labelledby="pe-scurt" className="mb-8 rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 id="pe-scurt" className="text-base font-semibold text-gray-900">
            Pe scurt: baterii de stocare în {place}
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-gray-700 list-disc pl-5">
            <li>
              {countNoun(n, 'firmă verificată', 'firme verificate')} care montează baterii pentru sisteme
              fotovoltaice lucrează în {place}: {local.length} cu sediul aici și{' '}
              {others.length} din alte județe, care au declarat că montează și aici.
            </li>
            <li>
              {withAnre} din {n} au atestat ANRE valabil pentru instalații electrice
              {onAfm > 0 && <>, iar {onAfm} apar pe lista instalatorilor validați de AFM (Casa Verde Fotovoltaice)</>}.
            </li>
            {onCvb > 0 && (
              <li>
                {countNoun(onCvb, 'firmă e', 'firme sunt')} pe lista AFM a instalatorilor aprobați la Casa Verde
                Baterii, publicată pe {CVB_INSTALATORI_DATA}:{' '}
                <Link href="/instalatori-casa-verde-baterii" className="text-primary-dark underline">
                  lista pe județe
                </Link>
                .
              </li>
            )}
            <li>
              Bateria se poate monta odată cu panourile sau la un sistem existent. Pentru Casa Verde Baterii,
              punctajul AFM ține de capacitate și de contribuția proprie:{' '}
              <Link href="/calculator-casa-verde-baterii" className="text-primary-dark underline">
                calculează-ți punctajul
              </Link>
              .
            </li>
          </ul>
          <p className="mt-4 text-xs text-gray-500">
            Surse: registrul ANRE, listele AFM Casa Verde Fotovoltaice și Casa Verde Baterii, ONRC și datele declarate de firme.
          </p>
        </section>

        <div className="mb-10">
          <FAQ items={faqs} title={`Întrebări frecvente: baterii fotovoltaice în ${county}`} />
        </div>

        <div className="bg-gray-50 rounded-xl p-6 sm:p-8 text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Vreți o baterie în {county}?</h2>
          <p className="text-sm text-gray-600 mb-4">
            Descrieți sistemul o dată și primiți oferte de la firmele care lucrează în zona dumneavoastră.
          </p>
          <Button href="/cere-oferta?sursa=baterii-judet" size="lg">
            Cere oferte gratuit
          </Button>
        </div>

        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">Ghiduri despre baterii</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ['/ghid/baterie-la-sistem-fotovoltaic-existent-cost-invertor-casa-verde-2026', 'Baterie la sistemul existent'],
              ['/ghid/ce-baterie-stocare-alegi-panouri-fotovoltaice-2026-comparativ-modele', 'Ce baterie alegi'],
              ['/ghid/casa-verde-baterii-2026-program-stocare-afm', 'Casa Verde Baterii 2026'],
            ].map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className="text-sm px-4 py-3 rounded-lg border border-border text-gray-700 hover:border-primary/30 hover:text-primary-dark transition-colors bg-white"
              >
                {label}
              </Link>
            ))}
          </div>
        </div>

        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Instalatori de panouri în {county}
          </h3>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/firme/judet/${slug}`}
              className="text-sm px-3 py-1.5 rounded-full border border-primary/20 bg-primary/5 text-primary-dark font-medium hover:bg-primary/10 transition-colors"
            >
              Toți instalatorii din {place}
            </Link>
            {seat && county !== 'București' && (
              <Link
                href={`/firme/oras/${slugifyCity(seat)}`}
                className="text-sm px-3 py-1.5 rounded-full border border-border text-gray-600 hover:border-primary/30 hover:text-primary-dark transition-colors"
              >
                {seat}
              </Link>
            )}
          </div>
        </div>

        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Baterii în alte județe
          </h3>
          <div className="flex flex-wrap gap-2">
            {getCountiesWithFirms()
              .filter((c) => c !== county)
              .map((c) => (
                <Link
                  key={c}
                  href={`/instalatori-baterii/${slugifyCounty(c)}`}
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
