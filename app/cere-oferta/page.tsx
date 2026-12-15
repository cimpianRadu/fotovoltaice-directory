import type { Metadata } from 'next';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import LeadForm, { type FirmPick } from '@/components/forms/LeadForm';
import { generateBreadcrumbJsonLd } from '@/lib/seo';
import companiesData from '@/data/companies.json';
import { MAX_REQUESTED_FIRMS } from '@/lib/sheets-shared';

export const metadata: Metadata = {
  title: 'Cere Oferte de la Mai Mulți Instalatori Fotovoltaici, Gratuit',
  description:
    'Completează formularul o dată și primești oferte de la instalatori verificați de panouri fotovoltaice, pentru casă sau pentru firmă, din zona ta.',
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
          { name: 'Cere Oferte', url: '/cere-oferta' },
        ])}
      />

      {/* Doar formularul (Radu, 12 dec 2026): fără footer, fără „Cum funcționează”
          și fără reclamă. Titlul dispare după primul răspuns (globals.css). */}
      <div data-fara-footer className="max-w-3xl mx-auto px-4 py-4 sm:py-6">
        <div data-intro-cerere className="mb-5 sm:mb-8">
          <div className="mb-6 hidden sm:block">
            <Breadcrumbs items={[{ label: 'Cere Oferte' }]} />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">
            Cere Oferte Gratuit
          </h1>
          <p className="text-gray-500 mt-2">
            Completează formularul o dată, iar cererea ta ajunge la mai mulți instalatori verificați din zona ta, pentru casă sau pentru firmă. Gratuit și fără obligații.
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
