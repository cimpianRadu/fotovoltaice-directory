import type { MetadataRoute } from 'next';
import companiesData from '@/data/companies.json';
import guidesData from '@/data/guides.json';
import { getCaseStudies } from '@/lib/case-studies';
import { getCountiesWithFirms, slugifyCounty, slugifyCity, CITY_PAGES } from '@/lib/utils';

const BASE_URL = 'https://instalatori-fotovoltaice.ro';

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages = [
    { url: BASE_URL, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 1.0 },
    { url: `${BASE_URL}/firme`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.9 },
    { url: `${BASE_URL}/clasament`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${BASE_URL}/ghid`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.8 },
    { url: `${BASE_URL}/studii-de-caz`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.7 },
    { url: `${BASE_URL}/pentru-instalatori`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.8 },
    { url: `${BASE_URL}/listeaza-firma`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${BASE_URL}/publicitate`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.7 },
    { url: `${BASE_URL}/publicitate/premium`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.7 },
    { url: `${BASE_URL}/cere-oferta`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.6 },
    { url: `${BASE_URL}/raport-prosumator`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.6 },
    { url: `${BASE_URL}/cereri`, lastModified: new Date(), changeFrequency: 'daily' as const, priority: 0.6 },
    { url: `${BASE_URL}/portal`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.6 },
    { url: `${BASE_URL}/intrebari-frecvente`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.7 },
    { url: `${BASE_URL}/despre`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.5 },
    { url: `${BASE_URL}/verificare-anre`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.7 },
    { url: `${BASE_URL}/calculator-panouri-fotovoltaice`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${BASE_URL}/calculator-casa-verde-baterii`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.8 },
    { url: `${BASE_URL}/instalatori-casa-verde-baterii`, lastModified: new Date('2026-12-17'), changeFrequency: 'weekly' as const, priority: 0.8 },
    { url: `${BASE_URL}/finantare`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.8 },
    { url: `${BASE_URL}/finantare/firme`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.7 },
    { url: `${BASE_URL}/parteneri`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.4 },
    { url: `${BASE_URL}/parteneri/electroprep`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.5 },
    { url: `${BASE_URL}/pret-panouri-fotovoltaice`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.9 },
    { url: `${BASE_URL}/oferte-panouri-fotovoltaice`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.9 },
    { url: `${BASE_URL}/rezidential`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.4 },
    { url: `${BASE_URL}/politica-confidentialitate`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
    { url: `${BASE_URL}/termeni-conditii`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
    { url: `${BASE_URL}/politica-cookies`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
  ];

  const companyPages = companiesData.companies.map((company) => ({
    url: `${BASE_URL}/firme/${company.slug}`,
    lastModified: new Date(company.updatedAt),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  const guidePages = guidesData.guides.filter((g) => g.published !== false).map((guide) => ({
    url: `${BASE_URL}/ghid/${guide.slug}`,
    lastModified: new Date(guide.updatedAt || guide.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const caseStudyPages = getCaseStudies().map((study) => ({
    url: `${BASE_URL}/studii-de-caz/${study.slug}`,
    lastModified: new Date(study.publishedAt),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }));

  const countyPages = getCountiesWithFirms().map((county) => ({
    url: `${BASE_URL}/firme/judet/${slugifyCounty(county)}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  const cityPages = Object.keys(CITY_PAGES).map((city) => ({
    url: `${BASE_URL}/firme/oras/${slugifyCity(city)}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  const batteryPages = getCountiesWithFirms().map((county) => ({
    url: `${BASE_URL}/instalatori-baterii/${slugifyCounty(county)}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.7,
  }));

  return [
    ...staticPages,
    ...companyPages,
    ...guidePages,
    ...caseStudyPages,
    ...countyPages,
    ...cityPages,
    ...batteryPages,
  ];
}
