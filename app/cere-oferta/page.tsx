import type { Metadata } from 'next';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import LeadForm, { type FirmPick } from '@/components/forms/LeadForm';
import { generateBreadcrumbJsonLd } from '@/lib/seo';
import companiesData from '@/data/companies.json';
import { MAX_CLAIMS_PER_LEAD, MAX_REQUESTED_FIRMS } from '@/lib/sheets-shared';

export const metadata: Metadata = {
  // Titlul pe căutarea exactă (16 dec 2026): la „cerere oferta panouri fotovoltaice”
  // Google arăta /cereri, pagina pentru firme, iar Copilot din Bing recomanda alte
  // site-uri. Prima propoziție de sub titlu e răspunsul pe care îl citează.
  title: 'Cerere Ofertă Panouri Fotovoltaice: Gratuit, de la Instalatori Verificați',
  description:
    'Trimiteți o singură cerere de ofertă pentru panouri fotovoltaice, gratuit: până la 3 instalatori verificați din zona dumneavoastră vă sună cu oferte. Pentru casă sau firmă, fără obligații.',
  alternates: { canonical: '/cere-oferta' },
};

export default async function CereOfertaPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string }>;
}) {
  const { company: companySlug } = await searchParams;
  const preselected = companySlug
    ? companiesData.companies.find((c) => c.slug === companySlug)
    : undefined;

  // Lista pentru blocul „firme anume" din formular: doar ce-i trebuie ca să
  // filtreze pe județ și să afișeze numele (~185 firme, câteva zeci de KB în
  // payload, nu în bundle). Sediul + județele declarate ca acoperite, ca în
  // lib/lead-match. Nu trece prin lib/utils: formularul e client, iar pagina
  // server citește JSON-ul direct.
  const firms: FirmPick[] = companiesData.companies
    .map((c) => ({
      slug: c.slug,
      name: c.name,
      city: c.location.city,
      county: c.location.county,
      coverage: (c.coverage ?? []).filter((j) => j !== c.location.county),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ro'));

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Cerere ofertă', url: '/cere-oferta' },
        ])}
      />

      {/* Doar formularul (Radu, 12 dec 2026): fără footer, fără „Cum funcționează”
          și fără reclamă. Titlul dispare după primul răspuns (globals.css). */}
      <div data-fara-footer className="max-w-3xl mx-auto px-4 py-4 sm:py-6">
        <div data-intro-cerere className="mb-5 sm:mb-8">
          <div className="mb-6 hidden sm:block">
            <Breadcrumbs items={[{ label: 'Cerere ofertă' }]} />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Cerere ofertă panouri fotovoltaice
          </h1>
          <p className="text-gray-500 mt-2">
            Completați formularul o dată și până la {MAX_CLAIMS_PER_LEAD} instalatori verificați din zona dumneavoastră vă sună cu oferte, pentru casă sau pentru firmă. Gratuit și fără obligații.
          </p>
        </div>

        {preselected && (
          <div className="mb-4 rounded-lg bg-primary/5 border border-primary/20 px-4 py-3 text-sm text-gray-700">
            Cerere pentru <span className="font-semibold text-gray-900">{preselected.name}</span>
            {preselected.location?.county ? ` (${preselected.location.county})` : ''}. La pasul „Zonă" mai poți alege
            până la {MAX_REQUESTED_FIRMS - 1} firme, dintr-o singură cerere; primești oferte și de la alți instalatori potriviți din zona ta.
          </div>
        )}

        <div className="bg-white rounded-xl border border-border p-5 sm:p-6">
          <LeadForm firms={firms} preselectedSlug={preselected?.slug} />
        </div>
      </div>
    </>
  );
}
