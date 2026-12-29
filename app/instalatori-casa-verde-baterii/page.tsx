import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import Button from '@/components/ui/Button';
import FAQ from '@/components/seo/FAQ';
import { generateBreadcrumbJsonLd, generateFAQJsonLd } from '@/lib/seo';
import { getCompanyBySlug } from '@/lib/utils';
import { clampMeta } from '@/lib/utils-shared';
import lista from '@/data/afm-baterii-instalatori.json';
import countiesData from '@/data/counties.json';
import ListaInstalatori, { type RandInstalator } from './ListaInstalatori';

/**
 * /instalatori-casa-verde-baterii (17 dec 2026): lista AFM a instalatorilor aprobați la Casa Verde
 * Baterii, pe județe, cu firmele noastre primele. AFM o dă doar ca PDF de 19 pagini, sortat după ora
 * depunerii. Datele: data/afm-baterii-instalatori.json, din scripts/afm-baterii-instalatori.py.
 * La lista următoare (firmele cu contract de participare semnat, apoi beneficiarii) se actualizează textul.
 */

const CTA = '/cere-oferta?segment=rezidential&sursa=instalatori-casa-verde-baterii';
const aprobati = lista.aprobati.length;
const respinsi = lista.respinsi;
const totalDosare = aprobati + respinsi;

const randuri: RandInstalator[] = lista.aprobati
  .map((r) => {
    const slug = 'slug' in r ? (r.slug as string) : undefined;
    const firma = slug ? getCompanyBySlug(slug) : undefined;
    return { nume: r.nume, judet: r.judet, ...(firma ? { slug, oras: firma.location.city } : {}) };
  })
  // Firmele cu pagină la noi primele, apoi restul; în fiecare grup, pe județe și alfabetic.
  .sort(
    (a, b) =>
      Number(!a.slug) - Number(!b.slug) ||
      a.judet.localeCompare(b.judet, 'ro') ||
      a.nume.localeCompare(b.nume, 'ro'),
  );
const peSite = randuri.filter((r) => r.slug).length;

const peJudet = new Map<string, number>();
for (const r of randuri) peJudet.set(r.judet, (peJudet.get(r.judet) ?? 0) + 1);
const judete = countiesData.counties.filter((j) => peJudet.has(j));
const top = [...peJudet.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
const fara = countiesData.counties.filter((j) => !peJudet.has(j));

const nr = (n: number, sg: string, pl: string) => `${n} ${n === 1 ? sg : n % 100 >= 20 || n % 100 === 0 ? `de ${pl}` : pl}`;

export const metadata: Metadata = {
  title: 'Instalatori Casa Verde Baterii 2026: Lista AFM pe Județe',
  description: clampMeta(
    `Lista AFM din 17 decembrie 2026: ${aprobati} de instalatori aprobați la Casa Verde Baterii, pe județe. ${peSite} au pagină verificată la noi. Cereți oferte gratuit de la firmele din județul dumneavoastră.`,
  ),
  alternates: { canonical: '/instalatori-casa-verde-baterii' },
  openGraph: {
    type: 'website',
    url: '/instalatori-casa-verde-baterii',
    title: 'Instalatori Casa Verde Baterii 2026: Lista AFM pe Județe',
    description: `${aprobati} de instalatori aprobați de AFM, pe județe, cu ${peSite} firme verificate pe Instalatori Fotovoltaice.`,
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'Instalatori Casa Verde Baterii 2026' }],
  },
};

const faqs = [
  {
    question: 'Care sunt instalatorii aprobați la Casa Verde Baterii 2026?',
    answer: `AFM a aprobat ${aprobati} de instalatori, în ședința Comitetului director din 17 decembrie 2026. Lista completă, pe județe, e pe această pagină, iar ${peSite} dintre firme au pagină verificată pe Instalatori Fotovoltaice, cu atestatul ANRE și județele în care lucrează. Pentru oferte, completați o cerere gratuită: o primesc firmele care lucrează în județul dumneavoastră.`,
  },
  {
    question: 'Firmele de pe listă sunt deja instalatori validați?',
    answer:
      'Încă nu toate. Lista din 17 decembrie cuprinde instalatorii aprobați care urmează să încheie contractul de participare cu AFM. Potrivit ghidului de finanțare, instalator validat este firma care are contractul semnat, iar firma are 10 zile să îl semneze după ce apare în aplicație. Alegerea finală o faceți în aplicația AFM, doar dintre firmele validate.',
  },
  {
    question: 'A apărut și lista beneficiarilor aprobați?',
    answer:
      'Nu. La 17 decembrie 2026, AFM a publicat doar rezultatele validării instalatorilor. Lista persoanelor fizice aprobate nu e publicată și nu are o dată anunțată. După ce apare, aveți 90 de zile să alegeți în aplicație un instalator validat.',
  },
  {
    question: 'Pot alege un instalator din alt județ?',
    answer:
      'Lista AFM arată județul sediului, nu județele în care lucrează firma. Multe firme montează și în județele vecine. Pe Instalatori Fotovoltaice, fiecare firmă și-a declarat zonele, iar cererea dumneavoastră ajunge la firmele care lucrează în județul în care e casa.',
  },
  {
    question: 'Ce fac instalatorii respinși?',
    answer: `AFM a respins ${respinsi} de dosare din cele ${totalDosare} depuse în sesiunea 16–20 noiembrie 2026. Firmele respinse pot depune contestație în 30 de zile de la publicarea listei, online, în aplicația AFM, cu semnătură electronică calificată.`,
  },
  {
    question: 'Pot cere oferte înainte să apară lista beneficiarilor?',
    answer:
      'Da, și vă ajută: în ziua rezultatelor știți deja cu ce firmă mergeți. Spuneți-i firmei de la început că oferta e pentru Casa Verde Baterii și păstrați capacitatea și contribuția declarate la înscriere. Nu cumpărați și nu montați nimic înainte de aprobare, pentru că acele cheltuieli nu se decontează.',
  },
];

export default function InstalatoriCasaVerdeBateriiPage() {
  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Instalatori Casa Verde Baterii', url: '/instalatori-casa-verde-baterii' },
        ])}
      />
      <JsonLd data={generateFAQJsonLd(faqs)} />

      <div className="max-w-4xl mx-auto px-4 py-6">
        <Breadcrumbs items={[{ label: 'Instalatori Casa Verde Baterii' }]} />

        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mt-4">
          Instalatori Casa Verde Baterii 2026: Lista AFM pe Județe
        </h1>
        <p className="text-sm text-gray-500 mt-1">Lista publicată de AFM pe 17 decembrie 2026</p>

        <p className="mt-5 text-gray-800 leading-relaxed">
          <strong>
            AFM a aprobat {aprobati} de instalatori pentru Casa Verde Baterii, iar {peSite} dintre ei au pagină
            verificată pe Instalatori Fotovoltaice.
          </strong>{' '}
          Cereți oferte gratuit și le primiți de la firmele care montează baterii în județul dumneavoastră, cel
          mult 3 pe cerere, fără obligația de a semna.
        </p>
        <div className="mt-5">
          <Button href={CTA} size="lg" className="w-full sm:w-auto">
            Cere oferte pentru baterie
          </Button>
        </div>

        <section aria-labelledby="pe-scurt" className="mt-8 rounded-xl border border-border bg-white p-5 sm:p-6">
          <h2 id="pe-scurt" className="text-base font-semibold text-gray-900">
            Pe scurt
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-gray-700 list-disc pl-5">
            <li>
              {nr(totalDosare, 'dosar', 'dosare')} depuse în sesiunea de validare din 16–20 noiembrie 2026:{' '}
              <strong>{aprobati} aprobate</strong>, {respinsi} respinse.
            </li>
            <li>
              Cele mai multe firme aprobate au sediul în{' '}
              {top.map(([j, n], i) => (
                <span key={j}>
                  {i > 0 && (i === top.length - 1 ? ' și ' : ', ')}
                  {j} ({n})
                </span>
              ))}
              .{fara.length > 0 && <> Fără nicio firmă cu sediul acolo: {fara.join(', ')}.</>}
            </li>
            <li>
              Firmele aprobate semnează acum contractul de participare cu AFM. Abia cu contractul semnat devin
              instalatori validați, dintre care alegeți în aplicație.
            </li>
            <li>
              Lista beneficiarilor aprobați <strong>nu e publicată</strong> la 17 decembrie 2026. De la publicarea ei
              aveți 90 de zile să alegeți instalatorul.
            </li>
          </ul>
        </section>

        <section aria-labelledby="lista" className="mt-10">
          <h2 id="lista" className="text-xl font-bold text-gray-900 mb-1">
            Lista instalatorilor aprobați, pe județe
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Alegeți județul sau căutați firma după nume. Firmele cu pagină verificată la noi sunt primele.
          </p>
          <ListaInstalatori randuri={randuri} judete={judete} />
          <p className="mt-3 text-xs text-gray-500">
            Sursa:{' '}
            <a href={lista.sursa} target="_blank" rel="noopener noreferrer" className="underline">
              lista AFM a instalatorilor aprobați
            </a>
            , publicată pe 17 decembrie 2026. Județul e cel al sediului firmei.
          </p>
        </section>

        <section className="mt-10 rounded-xl bg-gray-50 p-6 sm:p-8 text-center">
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Aveți deja oferta când apare lista beneficiarilor</h2>
          <p className="text-sm text-gray-600 mb-4">
            Descrieți o dată sistemul și bateria pe care o vreți. Vă sună firmele din județul dumneavoastră.
          </p>
          <Button href={CTA} size="lg" className="w-full sm:w-auto">
            Cere oferte gratuit
          </Button>
        </section>

        <div className="mt-10">
          <FAQ items={faqs} title="Întrebări frecvente" />
        </div>

        <div className="mt-10">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">Ghiduri Casa Verde Baterii</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ['/ghid/cum-alegeti-instalator-casa-verde-baterii-lista-afm-2026', 'Cum alegeți instalatorul de pe listă'],
              ['/ghid/rezultate-casa-verde-baterii-2026-lista-afm', 'Rezultate Casa Verde Baterii 2026'],
              ['/calculator-casa-verde-baterii', 'Calculează-ți punctajul'],
              ['/ghid/casa-verde-baterii-2026-program-stocare-afm', 'Casa Verde Baterii 2026: tot programul'],
              ['/ghid/casa-verde-baterii-instalatori-validati-afm-2026-cum-ajung-beneficiarii', 'Pentru instalatori: ce urmează după validare'],
              ['/ghid/casa-verde-fotovoltaice-2026#casa-verde-2027', 'Casa Verde 2027: ce se știe'],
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
      </div>
    </>
  );
}
