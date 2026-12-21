import Link from 'next/link';
import { ACTIVITY_DAYS, type CountyActivity } from '@/lib/county-activity';
import { countNoun } from '@/components/seo/LocalFacts';

/**
 * Cifrele de activitate de sub titlul paginilor de județ și de oraș (15 dec 2026).
 * Aceleași cifre ca în <title>, ca omul care a dat click pe rezultat să le
 * regăsească imediat, plus pasul următor: cererea gratuită.
 */
export default function CountyActivityLine({
  activity,
  place,
  sursa = 'judet',
}: {
  activity: CountyActivity;
  place: string;
  sursa?: string;
}) {
  const stats = [
    { value: countNoun(activity.cereri, 'cerere', 'cereri'), label: 'de ofertă primite' },
    ...(activity.preluate > 0
      ? [{ value: `${activity.preluate}`, label: activity.preluate === 1 ? 'preluată de instalatori' : 'preluate de instalatori' }]
      : []),
    ...(activity.putereTipica ? [{ value: `${activity.putereTipica} kW`, label: 'puterea tipică cerută' }] : []),
  ];

  return (
    <div className="mt-5 rounded-xl border border-primary/25 bg-primary/5 p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-4 md:gap-6">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-primary-dark uppercase tracking-wider">
          Din {place}, în ultimele {ACTIVITY_DAYS} de zile
        </p>
        <dl className="mt-2 grid grid-cols-3 gap-3 max-w-lg">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="sr-only">{s.label}</dt>
              <dd className="text-xl sm:text-2xl font-bold text-gray-900 leading-tight">{s.value}</dd>
              <dd className="text-xs text-gray-600 leading-snug mt-0.5">{s.label}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Link
        href={`/cere-oferta?sursa=${sursa}-activitate`}
        data-umami-event="judet_activitate_cta"
        className="shrink-0 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-5 py-2.5 shadow-sm transition-colors"
      >
        Cere oferte gratuit
      </Link>
    </div>
  );
}
