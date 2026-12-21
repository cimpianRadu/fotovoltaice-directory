import type { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import InstallerCta from '@/components/InstallerCta';
import Button from '@/components/ui/Button';
import { generateBreadcrumbJsonLd, generateFAQJsonLd } from '@/lib/seo';
import { getOfertePublice, type OfertePublice, type PachetPublic } from '@/lib/oferte-firme';
import { MAX_CLAIMS_PER_LEAD } from '@/lib/sheets-shared';

// „Oferte panouri fotovoltaice” / „ofertă panouri fotovoltaice”: 590 de căutări pe
// lună fiecare (Google Ads RO, nov 2026), iar pe 16 dec 2026 nu aveam nicio pagină
// în primele rezultate. Pe prima pagină Google stau pachete cu preț (furnizori,
// magazine), deci răspunsul e tot pachete cu preț, dar din datele noastre: ofertele
// publicate de firmele de montaj, citite lunar (lib/oferte-firme). Ghidul
// `oferte-panouri-fotovoltaice-2026-cum-ceri-3-oferte-mesaj-model` rămâne „cum ceri
// și ce trimiți”; pagina asta e „ce oferte există acum și cât costă”.

export const revalidate = 86400;

const SURSA = 'oferte-panouri';
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];

function lunaText(luna: string): string {
  const [an, l] = luna.split('-').map(Number);
  return `${LUNI[l - 1]} ${an}`;
}
function ziText(zi: string): string {
  const [an, l, d] = zi.split('-').map(Number);
  return `${d} ${LUNI[l - 1]} ${an}`;
}
function lei(n: number): string {
  return `${n.toLocaleString('ro-RO', { useGrouping: 'always' } as Intl.NumberFormatOptions)} lei`;
}
function kw(n: number | null, unit: string): string {
  return n === null ? '' : `${String(Math.round(n * 100) / 100).replace('.', ',')} ${unit}`;
}
function pachet(data: OfertePublice | null, cheie: string): PachetPublic | undefined {
  return data?.pachete.find((p) => p.cheie === cheie);
}

function faqs(data: OfertePublice | null) {
  const s5 = pachet(data, 'sistem-5kw');
  const s10 = pachet(data, 'sistem-10kw');
  const b16 = pachet(data, 'baterie-16kwh-invertor');
  const luna = data ? lunaText(data.luna) : '';
  const items = [
    {
      question: 'Unde cer oferte de panouri fotovoltaice de la mai mulți instalatori?',
      answer: `Pe instalatori-fotovoltaice.ro trimiteți o singură cerere de ofertă, gratuit: până la ${MAX_CLAIMS_PER_LEAD} instalatori verificați din zona dumneavoastră vă sună cu oferte făcute pe casa dumneavoastră. Pentru casă sau pentru firmă, fără obligații.`,
    },
  ];
  if (s5) {
    items.push({
      question: 'Cât costă un sistem fotovoltaic de 5 kW cu montaj?',
      answer: `În ${luna}, ${s5.oferte.length} firme de montaj publică pentru un sistem de 5–6 kW, fără baterie, prețuri între ${lei(s5.min)} și ${lei(s5.max)} cu TVA și montaj inclus. La mijloc stă ${lei(s5.mediana)}.`,
    });
  }
  if (s10) {
    items.push({
      question: 'Cât costă un sistem fotovoltaic de 10 kW cu montaj?',
      answer: `În ${luna}, ${s10.oferte.length} firme de montaj publică pentru un sistem de 10 kW, fără baterie, prețuri între ${lei(s10.min)} și ${lei(s10.max)} cu TVA și montaj inclus. La mijloc stă ${lei(s10.mediana)}.`,
    });
  }
  if (b16) {
    items.push({
      question: 'Cât costă o baterie de 16 kWh cu invertor, montată?',
      answer: `În ${luna}, ${b16.oferte.length} firme de montaj publică pentru o baterie de 15–16 kWh cu invertor hibrid prețuri între ${lei(b16.min)} și ${lei(b16.max)} cu TVA și montaj inclus. La mijloc stă ${lei(b16.mediana)}.`,
    });
  }
  items.push(
    {
      question: 'Prețurile includ montajul și TVA?',
      answer: `Da. Intră aici doar ofertele la care firma scrie că montajul e inclus, iar prețurile afișate fără TVA sunt aduse la TVA ${data?.tva ?? 21}%. Pentru fiecare firmă și pachet trecem oferta ei cea mai mică.`,
    },
    {
      question: 'De ce oferta primită poate diferi de prețul de pe site?',
      answer:
        'Prețul de pe site e pentru un montaj obișnuit. Oferta pe casa dumneavoastră ține cont de acoperiș (tablă, țiglă, terasă), de distanța până la tablou, de rețeaua monofazată sau trifazată și de echipamentele alese.',
    },
  );
  return items;
}

export async function generateMetadata(): Promise<Metadata> {
  const data = await getOfertePublice();
  const s5 = pachet(data, 'sistem-5kw');
  const luna = data ? lunaText(data.luna) : '';
  const Luna = luna.charAt(0).toUpperCase() + luna.slice(1);
  const title = data
    ? `Oferte Panouri Fotovoltaice ${Luna}: Prețurile a ${data.firme} de Firme`
    : 'Oferte Panouri Fotovoltaice cu Montaj';
  const description = s5
    ? `Oferte panouri fotovoltaice cu montaj, ${luna}: sistem de 5 kW de la ${lei(s5.min)}, cu baterie, baterie cu invertor, din prețurile publicate de ${data!.firme} de firme. Cereți oferte gratuite pe casa dumneavoastră.`
    : 'Oferte panouri fotovoltaice cu montaj, din prețurile publicate de firmele de montaj. Cereți oferte gratuite pe casa dumneavoastră.';
  return {
    title,
    description,
    alternates: { canonical: '/oferte-panouri-fotovoltaice' },
    openGraph: { type: 'article', url: '/oferte-panouri-fotovoltaice', title, description },
  };
}

export default async function OfertePage() {
  const data = await getOfertePublice();
  const s5 = pachet(data, 'sistem-5kw');
  const items = faqs(data);
  const luna = data ? lunaText(data.luna) : '';

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Oferte panouri fotovoltaice', url: '/oferte-panouri-fotovoltaice' },
        ])}
      />
      <JsonLd data={generateFAQJsonLd(items)} />

      <article className="max-w-4xl mx-auto px-4 py-6">
        <Breadcrumbs items={[{ label: 'Oferte panouri fotovoltaice' }]} />

        <div className="mt-6 mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 leading-tight">
            Oferte panouri fotovoltaice{data ? `, ${luna}` : ''}
          </h1>
          {/* Prima propoziție răspunde la căutare (cifra), a doua spune unde primește
              omul oferta lui. Pe ea o citează Copilot și ChatGPT. */}
          <p className="text-gray-600 mt-3 text-lg leading-relaxed">
            {s5 ? (
              <>
                Un sistem fotovoltaic de 5–6 kW cu montaj costă între {lei(s5.min)} și {lei(s5.max)} cu
                TVA în ofertele publicate de {s5.oferte.length} firme de montaj, iar la mijloc stă{' '}
                {lei(s5.mediana)}.{' '}
              </>
            ) : null}
            Pentru o ofertă făcută pe casa dumneavoastră, trimiteți o singură cerere, gratuit: până
            la {MAX_CLAIMS_PER_LEAD} instalatori verificați din zona dumneavoastră vă sună.
          </p>
          <Button href={`/cere-oferta?sursa=${SURSA}`} variant="primary" size="lg" className="mt-5">
            Cere oferte gratuit
          </Button>
        </div>

        {data && data.pachete.length > 0 ? (
          <>
            <section className="mb-10">
              <h2 className="text-xl font-bold text-gray-900 mb-4">Cât cer firmele, pe pachete</h2>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm">
                  <thead className="bg-surface text-left">
                    <tr>
                      <th className="px-3 sm:px-4 py-2.5 font-semibold text-gray-900 text-xs uppercase tracking-wide">Pachet, cu montaj</th>
                      <th className="px-3 sm:px-4 py-2.5 font-semibold text-gray-900 text-xs uppercase tracking-wide">De la</th>
                      <th className="px-3 sm:px-4 py-2.5 font-semibold text-gray-900 text-xs uppercase tracking-wide">La mijloc</th>
                      <th className="px-3 sm:px-4 py-2.5 font-semibold text-gray-900 text-xs uppercase tracking-wide">Firme</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pachete.map((p) => (
                      <tr key={p.cheie}>
                        <td className="px-3 sm:px-4 py-2.5 border-b border-border/50">
                          <a href={`#${p.cheie}`} className="text-gray-900 font-medium hover:text-primary-dark">
                            {p.scurt}
                          </a>
                        </td>
                        <td className="px-3 sm:px-4 py-2.5 border-b border-border/50 font-semibold text-gray-900 whitespace-nowrap">{lei(p.min)}</td>
                        <td className="px-3 sm:px-4 py-2.5 border-b border-border/50 text-gray-700 whitespace-nowrap">{lei(p.mediana)}</td>
                        <td className="px-3 sm:px-4 py-2.5 border-b border-border/50 text-gray-600">{p.oferte.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-gray-500 leading-relaxed">
                Prețuri cu TVA {data.tva ?? 21}% și montaj inclus, din paginile firmelor de montaj, citite pe{' '}
                {ziText(data.cititLa)}. Pentru fiecare firmă trecem oferta ei cea mai mică pe pachet. Un pachet
                apare doar când îl publică cel puțin 4 firme.
              </p>
            </section>

            <InstallerCta
              sursa={SURSA}
              title="Vreți prețul pentru casa dumneavoastră?"
              description={`Trimiteți o singură cerere, gratuit, și până la ${MAX_CLAIMS_PER_LEAD} instalatori verificați din zona dumneavoastră vă sună cu oferte făcute pe acoperișul și consumul dumneavoastră.`}
              ctaLabel="Cere oferte gratuit"
            />

            {data.pachete.map((p) => (
              <section key={p.cheie} id={p.cheie} className="mb-10 scroll-mt-20">
                <h2 className="text-xl font-bold text-gray-900 mb-2">{p.titlu}</h2>
                <p className="text-sm text-gray-600 mb-4">
                  {p.oferte.length} firme, de la {lei(p.min)} la {lei(p.max)}. La mijloc: {lei(p.mediana)}.
                </p>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-surface text-left">
                      <tr>
                        <th className="px-3 sm:px-4 py-2 font-semibold text-gray-900 text-xs uppercase tracking-wide">Sistem</th>
                        <th className="px-3 sm:px-4 py-2 font-semibold text-gray-900 text-xs uppercase tracking-wide">Echipamente</th>
                        <th className="px-3 sm:px-4 py-2 font-semibold text-gray-900 text-xs uppercase tracking-wide text-right">Preț cu TVA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.oferte.map((o, i) => (
                        <tr key={i}>
                          <td className="px-3 sm:px-4 py-2 border-b border-border/50 text-gray-900">
                            {[kw(o.kwp, 'kW'), kw(o.kwh, 'kWh')].filter(Boolean).join(' + ')}
                            {o.faza ? <span className="block text-xs text-gray-500">{o.faza}</span> : null}
                          </td>
                          <td className="px-3 sm:px-4 py-2 border-b border-border/50 text-gray-600">
                            {o.echipamente.length ? o.echipamente.join(', ') : 'nespecificat'}
                          </td>
                          <td className="px-3 sm:px-4 py-2 border-b border-border/50 text-right font-semibold text-gray-900 whitespace-nowrap">
                            {lei(o.pret)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </>
        ) : (
          <p className="mb-10 text-gray-600">
            Prețurile din luna aceasta se actualizează. Între timp, puteți cere oferte direct de la instalatorii din zona
            dumneavoastră.
          </p>
        )}

        <section className="mb-10">
          <h2 className="text-xl font-bold text-gray-900 mb-4">Întrebări frecvente despre oferte</h2>
          <div className="space-y-5">
            {items.map((f) => (
              <div key={f.question}>
                <h3 className="font-semibold text-gray-900">{f.question}</h3>
                <p className="text-sm text-gray-600 leading-relaxed mt-1">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <InstallerCta sursa={SURSA} title="Primiți oferte pe casa dumneavoastră" ctaLabel="Cere oferte gratuit" />

        <div className="border-t border-border pt-8">
          <h3 className="font-bold text-gray-900 mb-4">Mai departe</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              href="/ghid/oferte-panouri-fotovoltaice-2026-cum-ceri-3-oferte-mesaj-model"
              className="p-4 rounded-lg border border-border hover:border-primary/30 hover:shadow-sm transition-all text-sm font-medium text-gray-900"
            >
              Ce trimiteți instalatorului și cum comparați ofertele
            </Link>
            <Link
              href="/pret-panouri-fotovoltaice"
              className="p-4 rounded-lg border border-border hover:border-primary/30 hover:shadow-sm transition-all text-sm font-medium text-gray-900"
            >
              Preț panouri fotovoltaice pe kWp
            </Link>
            <Link
              href="/calculator-panouri-fotovoltaice"
              className="p-4 rounded-lg border border-border hover:border-primary/30 hover:shadow-sm transition-all text-sm font-medium text-gray-900"
            >
              Calculator: cât produce și în cât se amortizează
            </Link>
            <Link
              href="/calculator-casa-verde-baterii"
              className="p-4 rounded-lg border border-border hover:border-primary/30 hover:shadow-sm transition-all text-sm font-medium text-gray-900"
            >
              Calculator Casa Verde Baterii
            </Link>
          </div>
        </div>
      </article>
    </>
  );
}
