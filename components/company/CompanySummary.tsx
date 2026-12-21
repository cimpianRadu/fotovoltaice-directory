import { type Company, formatCurrency, getCompanySegment } from '@/lib/utils-shared';
import { getAnreCodeLabel, type getCompanyAnreCerts } from '@/lib/anre';
import { isCasaVerde } from '@/lib/casa-verde';
import { isCasaVerdeBaterii, CVB_INSTALATORI_DATA } from '@/lib/casa-verde-baterii';
import { countNoun, countyPlace } from '@/components/seo/LocalFacts';

type AnreCerts = ReturnType<typeof getCompanyAnreCerts>;

/**
 * „Pe scurt” pe profilul firmei (16 dec 2026): datele profilului într-un paragraf de text,
 * forma pe care o citează un asistent AI la „firme de panouri în <oraș>”. Alt director câștiga
 * acolo cu un astfel de paragraf pe fiecare profil. Doar date pe care le avem, fiecare cu sursa.
 */
export default function CompanySummary({ company, anreCerts }: { company: Company; anreCerts: AnreCerts }) {
  const { name, location, founded } = company;
  const sentences: string[] = [];

  sentences.push(
    `${name} este o firmă de instalare panouri fotovoltaice din ${location.city}, ${countyPlace(location.county)}${founded ? `, înființată în ${founded}` : ''}.`,
  );

  const segment = getCompanySegment(company);
  const pentru =
    segment === 'rezidential'
      ? 'pentru case'
      : segment === 'ambele'
        ? 'pentru case și pentru firme'
        : 'pentru firme, hale și clădiri comerciale';
  const extra: string[] = [];
  if ((company.tags ?? []).includes('stocare-baterii') || /baterii|stocare/i.test(company.description ?? ''))
    extra.push('baterii de stocare');
  if ((company.tags ?? []).includes('statii-incarcare-ev')) extra.push('stații de încărcare');
  sentences.push(`Montează sisteme fotovoltaice ${pentru}${extra.length ? `, plus ${extra.join(' și ')}` : ''}.`);

  const cov = company.coverage ?? [];
  if (cov.length >= 40) sentences.push('Lucrează în toată țara.');
  else if (cov.length > 1)
    sentences.push(
      `Lucrează în ${countNoun(cov.length, 'județ', 'județe')}: ${cov.slice(0, 6).join(', ')}${cov.length > 6 ? ' și altele' : ''}.`,
    );
  else sentences.push(`Lucrează în ${countyPlace(cov[0] ?? location.county)}.`);

  if (anreCerts.length > 0) {
    const codes = [...new Set(anreCerts.map((c) => getAnreCodeLabel(c.code)))].join(', ');
    sentences.push(`Are atestat ANRE valabil (${codes}), în registrul oficial.`);
  }
  if (isCasaVerde(company.cui)) {
    sentences.push('Apare pe lista instalatorilor validați de AFM în Casa Verde Fotovoltaice.');
  }
  if (isCasaVerdeBaterii(company.slug)) {
    sentences.push(`Apare pe lista AFM a instalatorilor aprobați la Casa Verde Baterii, publicată pe ${CVB_INSTALATORI_DATA}.`);
  }

  const fin = company.financials;
  if (fin?.year && fin.revenue > 0) {
    const emp = fin.history?.find((h) => h.year === fin.year)?.employees ?? company.employees;
    sentences.push(
      `În ${fin.year} a avut o cifră de afaceri de ${formatCurrency(fin.revenue)}${emp ? ` și ${countNoun(emp, 'angajat', 'angajați')}` : ''}, după bilanțul depus la Ministerul Finanțelor.`,
    );
  }

  const maxKw = company.capacity?.maxProjectKw ?? 0;
  if (maxKw >= 10) {
    const size =
      maxKw >= 1000
        ? `${(maxKw / 1000).toLocaleString('ro-RO', { maximumFractionDigits: 1 })} MWp`
        : `${maxKw.toLocaleString('ro-RO')} kWp`;
    sentences.push(`Cea mai mare lucrare documentată: ${size}.`);
  }

  return (
    <section aria-labelledby="pe-scurt-firma" className="rounded-xl border border-border bg-white p-5 sm:p-6">
      <h2 id="pe-scurt-firma" className="text-lg font-bold text-gray-900">
        Pe scurt
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-gray-700">{sentences.join(' ')}</p>
      <p className="mt-3 text-xs text-gray-500">Surse: ONRC, registrul ANRE, lista AFM, bilanțuri, datele firmei.</p>
    </section>
  );
}
