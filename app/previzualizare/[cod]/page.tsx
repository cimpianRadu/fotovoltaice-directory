import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SponsorBanner from '@/components/sponsor/SponsorBanner';
import { PartnerCardPreview } from '@/components/promo/PartnerCarousel';
import sponsorsData from '@/data/sponsors.json';
import type { BannerSponsor } from '@/lib/sponsors-store';

/**
 * Pagina pe care partenerul își vede reclama înainte de lansare. Nu e legată de
 * nicăieri și nu se indexează; merge cât timp partenerul are `previewCode` și
 * `active: false`. După lansare dă 404, reclama se vede pe site.
 *
 * Linkurile de jos folosesc `?preview=<slug>`, deci paginile sunt cele reale,
 * iar vizitele partenerului nu intră în raportul lui.
 */
export const metadata: Metadata = {
  title: 'Previzualizare reclamă',
  robots: { index: false, follow: false },
};

const PAGES: { href: string; label: string; detail: string }[] = [
  { href: '/', label: 'Pagina principală', detail: 'Secțiunea Parteneri Recomandați' },
  {
    href: '/ghid/baterie-la-sistem-fotovoltaic-existent-cost-invertor-casa-verde-2026',
    label: 'Ghid: baterie la un sistem existent',
    detail: 'Reclama apare în toate ghidurile',
  },
  { href: '/pret-panouri-fotovoltaice', label: 'Prețuri panouri fotovoltaice', detail: 'Cine compară prețuri' },
  { href: '/calculator-casa-verde-baterii', label: 'Calculatorul pentru baterii', detail: 'Cine calculează o baterie' },
  { href: '/firme/judet/ilfov', label: 'Firmele din județ', detail: 'Pe paginile tuturor județelor' },
  { href: '/verificare-anre', label: 'Verificare ANRE', detail: 'Cine verifică un instalator' },
  { href: '/cereri', label: 'Cererile clienților', detail: 'Pagina pe care o citesc instalatorii' },
];

export default async function PrevizualizarePage({ params }: { params: Promise<{ cod: string }> }) {
  const { cod } = await params;
  const sponsor = (sponsorsData.sponsors as unknown as BannerSponsor[]).find(
    (s) => s.previewCode && s.previewCode === cod && !s.active,
  );
  if (!sponsor) notFound();

  const offers = (sponsor.promo?.offers ?? []).filter((o) => o.url);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
      <p className="text-sm font-medium text-primary-dark">Previzualizare, încă nepublicată</p>
      <h1 className="mt-1 text-2xl font-bold text-gray-900 sm:text-3xl">
        Reclama {sponsor.name} pe instalatori-fotovoltaice.ro
      </h1>
      <p className="mt-2 max-w-2xl text-gray-600">
        Butoanele și linkurile funcționează, le puteți încerca. Ce doriți să schimbăm ne scrieți ca
        răspuns la email.
      </p>

      {/* Bannerul își alege forma după lățime: pe un telefon ar ieși de două ori la fel. */}
      <section className="mt-8 hidden md:block">
        <h2 className="mb-3 text-lg font-semibold text-gray-900">Pe computer</h2>
        <SponsorBanner position="homepage" only={sponsor.slug} />
      </section>

      <div className="mt-8 grid gap-10 md:mt-10 md:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-semibold text-gray-900">Pe telefon</h2>
          <div className="max-w-[390px]">
            <SponsorBanner position="homepage" only={sponsor.slug} />
          </div>
        </section>
        <section>
          <h2 className="text-lg font-semibold text-gray-900">Fereastra din colț</h2>
          <p className="mb-3 mt-1 text-sm text-gray-600">
            Apare pe computer, în dreapta jos, pe toate paginile.
          </p>
          <PartnerCardPreview slug={sponsor.slug} />
        </section>
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold text-gray-900">Pe paginile site-ului</h2>
        <p className="mt-1 text-sm text-gray-600">
          Deschideți oricare pagină ca să vedeți reclama la locul ei.
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PAGES.map((page) => (
            <li key={page.href}>
              <a
                href={`${page.href}?preview=${sponsor.slug}`}
                target="_blank"
                rel="noopener"
                className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-border bg-white px-4 py-3 transition-colors hover:border-primary/50 hover:bg-primary/5"
              >
                <span>
                  <span className="block text-sm font-semibold text-gray-900">{page.label}</span>
                  <span className="block text-xs text-gray-500">{page.detail}</span>
                </span>
                <span aria-hidden className="text-primary-dark">
                  →
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      {offers.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold text-gray-900">Linkurile din reclamă</h2>
          <dl className="mt-3 space-y-3">
            {[...offers.map((o) => ({ label: o.title, url: o.url as string })), { label: 'Logoul și „Vezi site-ul”', url: sponsor.exactUrl ?? sponsor.baseUrl }].map(
              (row) => (
                <div key={row.label}>
                  <dt className="text-sm font-semibold text-gray-900">{row.label}</dt>
                  <dd className="break-all text-xs text-gray-600">{row.url}</dd>
                </div>
              ),
            )}
          </dl>
        </section>
      )}
    </div>
  );
}
