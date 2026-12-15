import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import CompanyHeader from '@/components/company/CompanyHeader';
import CompanySummary from '@/components/company/CompanySummary';
import CompanyContact from '@/components/company/CompanyContact';
import FinancialStability from '@/components/company/FinancialStability';
import CompanyTestimonials from '@/components/company/CompanyTestimonials';
import Badge from '@/components/ui/Badge';
import Link from 'next/link';
import {
  getCompanyBySlug,
  getCompanies,
  getSpecializationLabel,
  getCertificationLabel,
  getCertificationDescription,
  getTagLabel,
} from '@/lib/utils';
import {
  getCompanyAnreCerts,
  getAnreCodeLabel,
  getAnreCodeDescription,
  formatAnreDate,
} from '@/lib/anre';
import { generateLocalBusinessJsonLd, generateBreadcrumbJsonLd } from '@/lib/seo';
import { clampMeta } from '@/lib/utils-shared';
import guidesData from '@/data/guides.json';
import ReportIssueButton from '@/components/report/ReportIssueButton';

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return getCompanies().map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const company = getCompanyBySlug(slug);
  if (!company) return {};

  // Forma juridică iese din titlu (lumea caută „Enera", nu „Enera S.R.L."), orașul intră:
  // e al doilea cuvânt după nume în căutările de firmă.
  const shortName = company.name.replace(/\s+S\.?\s?(R\.?\s?L|A)\.?(?=\s|$)/i, '').trim();

  return {
    title: `${shortName}: Panouri Fotovoltaice ${company.location.city}`,
    description: clampMeta(`${company.name} din ${company.location.city}: ${company.description}`),
    alternates: { canonical: `/firme/${slug}` },
    openGraph: {
      type: 'profile',
      url: `/firme/${slug}`,
      title: `${company.name} - Instalator Panouri Fotovoltaice`,
      description: company.description,
      images: [
        {
          url: '/og-image.png',
          width: 1200,
          height: 630,
          alt: `${company.name} - Instalator Fotovoltaice`,
        },
      ],
    },
  };
}

export default async function CompanyDetailPage({ params }: Props) {
  const { slug } = await params;
  const company = getCompanyBySlug(slug);
  if (!company) notFound();

  const anreCerts = getCompanyAnreCerts(company.anreMatch);
  const isoCerts = (company.certifications || []).filter((c) => !c.startsWith('ANRE-'));
  const hasAnyCert = anreCerts.length > 0 || isoCerts.length > 0;

  // Fallbacks when we don't have verified data yet:
  // — Coverage: firma sigur acoperă cel puțin județul în care e sediul
  // — Specializations: toate firmele din director au CAEN 4321 + ANRE C1A/C2A,
  //   deci „hale-industriale" e cea mai onestă specializare de bază
  const coverageList = company.coverage.length > 0 ? company.coverage : [company.location.county];
  const specializationsList =
    company.specializations.length > 0 ? company.specializations : ['hale-industriale'];
  const isCoverageInferred = company.coverage.length === 0;
  const isSpecInferred = company.specializations.length === 0;

  return (
    <>
      <JsonLd data={generateLocalBusinessJsonLd(company)} />
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Firme', url: '/firme' },
          { name: company.name, url: `/firme/${company.slug}` },
        ])}
      />

      <div className="max-w-7xl mx-auto px-4 py-6">
        <Breadcrumbs
          items={[
            { label: 'Firme Instalatoare', href: '/firme' },
            { label: company.name },
          ]}
        />

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main content */}
          <div className="lg:col-span-2 space-y-8">
            <CompanyHeader company={company} />
            <CompanySummary company={company} anreCerts={anreCerts} />
            <FinancialStability company={company} />

            {/* Specializations */}
            <div>
              <h2 className="text-lg font-bold text-gray-900 mb-3">Specializări</h2>
              <div className="flex flex-wrap gap-2">
                {specializationsList.map((spec) => (
                  <Badge key={spec} variant="primary" size="md">
                    {getSpecializationLabel(spec)}
                  </Badge>
                ))}
              </div>
              {isSpecInferred && (
                <p className="text-xs text-gray-500 mt-2">
                  Specializare de bază inferată din CAEN și atestatele ANRE. Contactează firma pentru detalii.
                </p>
              )}
            </div>

            {/* Coverage */}
            <div>
              <h2 className="text-lg font-bold text-gray-900 mb-3">Acoperire Județe</h2>
              <div className="flex flex-wrap gap-2">
                {coverageList.map((county) => (
                  <Badge key={county} variant="outline" size="md">
                    {county}
                  </Badge>
                ))}
              </div>
              {isCoverageInferred && (
                <p className="text-xs text-gray-500 mt-2">
                  Sediul firmei e în județul {company.location.county}. Întreabă firma pentru acoperire extinsă.
                </p>
              )}
            </div>

            {/* Certifications */}
            <div>
              <h2 className="text-lg font-bold text-gray-900 mb-3">Certificări</h2>
              {hasAnyCert ? (
                <div className="space-y-3">
                  {anreCerts.map((cert) => (
                    <div key={cert.code} className="flex items-start gap-3 p-3 rounded-lg bg-surface border border-border">
                      <Badge variant="success" size="md">
                        {getAnreCodeLabel(cert.code)}
                      </Badge>
                      <div className="flex-1 min-w-0 pt-0.5">
                        <p className="text-sm text-gray-600">
                          {getAnreCodeDescription(cert.code)}
                        </p>
                        <p className="text-xs text-gray-500 mt-1">
                          Nr. atestat {cert.nrAtestat}
                          {cert.variant ? ` (${cert.variant})` : ''}
                          {' · '}emis {formatAnreDate(cert.dataEmitere)}
                          {' · '}valabil până la {formatAnreDate(cert.dataExpirare)}
                        </p>
                      </div>
                    </div>
                  ))}
                  {isoCerts.map((cert) => (
                    <div key={cert} className="flex items-start gap-3 p-3 rounded-lg bg-surface border border-border">
                      <Badge variant="primary" size="md">
                        {getCertificationLabel(cert)}
                      </Badge>
                      <p className="text-sm text-gray-600 pt-0.5">
                        {getCertificationDescription(cert)}
                      </p>
                    </div>
                  ))}
                  {anreCerts.length > 0 && (
                    <p className="text-xs text-gray-500">
                      Sursa atestatelor ANRE:{' '}
                      <a
                        href="https://portal.anre.ro/cautare_atestate"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary-dark hover:underline"
                      >
                        portal.anre.ro
                      </a>
                      {' · '}
                      <Link href="/verificare-anre" className="text-primary-dark hover:underline">
                        cum verificăm datele
                      </Link>
                    </p>
                  )}
                  {company.documentsUrl && (
                    <p className="text-xs text-gray-500">
                      Documentele publicate de firmă:{' '}
                      <a
                        href={company.documentsUrl}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="text-primary-dark hover:underline"
                      >
                        atestate și certificate
                      </a>
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-500">Nicio certificare ANRE sau ISO confirmată.</p>
              )}
            </div>

            {/* Tags */}
            {company.tags.length > 0 && (
              <div>
                <h2 className="text-lg font-bold text-gray-900 mb-3">Caracteristici</h2>
                <div className="flex flex-wrap gap-2">
                  {company.tags.map((tag) => (
                    <Badge key={tag} variant="default" size="md">
                      {getTagLabel(tag)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Testimonials */}
            <CompanyTestimonials company={company} />

            {/* Data correction notice */}
            <div className="rounded-lg bg-blue-50 border border-blue-100 px-4 py-3 flex items-start gap-3">
              <span className="text-blue-500 mt-0.5 shrink-0" aria-hidden="true">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z" clipRule="evenodd" />
                </svg>
              </span>
              <p className="text-sm text-blue-800">
                Datele sunt incorecte sau incomplete?{' '}
                <a href="mailto:contact@instalatori-fotovoltaice.ro?subject=Actualizare%20profil%20{encodeURIComponent(company.name)}" className="font-medium underline hover:text-blue-900">
                  Contactează-ne
                </a>{' '}
                și le actualizăm imediat.
              </p>
            </div>
            <div className="-mt-5">
              <ReportIssueButton
                variant="link"
                kind="date-gresite"
                subject={company.name}
                source="profil"
                label="Ai văzut o informație greșită despre firmă? Spune-ne direct de aici"
              />
            </div>
          </div>

          {/* Sidebar */}
          <div className="lg:col-span-1">
            <div className="sticky top-20 space-y-4">
              <CompanyContact company={company} />

              {/* Related guides */}
              {(() => {
                const relatedGuides = guidesData.guides.filter((g) =>
                  g.relatedSpecializations?.some((s: string) => specializationsList.includes(s))
                );
                if (relatedGuides.length === 0) return null;
                return (
                  <div className="bg-white border border-border rounded-xl p-5">
                    <h3 className="text-sm font-semibold text-gray-900 mb-3">Ghiduri relevante</h3>
                    <ul className="space-y-2">
                      {relatedGuides.slice(0, 3).map((guide) => (
                        <li key={guide.slug}>
                          <Link
                            href={`/ghid/${guide.slug}`}
                            className="text-sm text-primary-dark hover:underline"
                          >
                            {guide.title.split(' - ')[0]}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
