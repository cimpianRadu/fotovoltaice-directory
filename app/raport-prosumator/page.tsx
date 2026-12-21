import type { Metadata } from 'next';
import Breadcrumbs from '@/components/seo/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateBreadcrumbJsonLd, generateFAQJsonLd } from '@/lib/seo';
import counties from '@/data/counties.json';
import {
  LOCURI_GRATUITE,
  getRaport,
  locuriRamase,
  verifyRaportToken,
} from '@/lib/raport-prosumator';
import RaportForm, { type RaportInitial } from './RaportForm';

// Pâlnia raportului de prosumator (8 dec 2026), pentru cine are deja panouri:
// „câți lei v-au adus panourile luna asta”, din factură și aplicația
// invertorului. Test cu 20 de rapoarte gratuite, făcute de mână; contorul e
// real (din baza Neon), iar după el formularul trece pe lista de așteptare.
// Prețul abonamentului lunar NU apare aici: îl spunem în emailul cu raportul.
//
// Cu `?id=…&t=…` (linkul din emailul de confirmare) formularul pornește direct
// la încărcarea facturii.

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Raport gratuit: câți lei v-au adus panourile fotovoltaice luna asta',
  description:
    'Pentru prosumatori: trimiteți factura de curent și o captură din aplicația invertorului și primiți gratuit raportul în lei, producția față de normal pentru zona dumneavoastră și când vă recuperați investiția.',
  alternates: { canonical: '/raport-prosumator' },
};

const FAQ = [
  {
    question: 'De ce e gratuit?',
    answer: `Testăm raportul pe primii ${LOCURI_GRATUITE} prosumatori. Primul raport e gratuit. Dacă vreți să-l primiți în fiecare lună, vă spunem în raport cât costă; nu vă abonăm la nimic fără să cereți.`,
  },
  {
    question: 'Ce faceți cu factura mea?',
    answer:
      'O folosim doar ca să facem raportul. Nu o trimitem firmelor de instalare și nu o publicăm. Factura și capturile le ștergem la 30 de zile după ce vă trimitem raportul.',
  },
  {
    question: 'Ce aplicație de invertor trebuie să am?',
    answer:
      'Oricare: FusionSolar (Huawei), SolisCloud, ShinePhone (Growatt), SEMS (GoodWe), Solarman (Deye), Fronius Solar.web, SolarEdge și altele. Ne trebuie ecranul cu producția pe luna trecută. Dacă nu aveți aplicație, trimiteți doar factura și estimăm producția pentru zona și puterea dumneavoastră.',
  },
  {
    question: 'În cât timp vine raportul?',
    answer: 'Pe email, în cel mult 5 zile lucrătoare de la factură.',
  },
  {
    question: 'Trebuie să-mi fac cont?',
    answer: 'Nu. Vă trebuie doar emailul, pe care vă trimitem raportul.',
  },
];

export default async function RaportProsumatorPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; t?: string; sursa?: string }>;
}) {
  const { id, t, sursa } = await searchParams;
  const ramase = await locuriRamase();

  let initial: RaportInitial | undefined;
  if (id && t && verifyRaportToken(t, id)) {
    const raport = await getRaport(id);
    if (raport && raport.status !== 'renuntat') {
      initial = {
        id: raport.id,
        token: t,
        status: raport.status,
        facturi: raport.fisiere.filter((f) => f.tip === 'factura').map((f) => f.nume),
        capturi: raport.fisiere.filter((f) => f.tip === 'invertor').map((f) => f.nume),
      };
    }
  }

  const judete = (counties as { counties: string[] }).counties;
  const ocupate = LOCURI_GRATUITE - ramase;

  return (
    <>
      <JsonLd
        data={generateBreadcrumbJsonLd([
          { name: 'Acasă', url: '/' },
          { name: 'Raport prosumator', url: '/raport-prosumator' },
        ])}
      />
      <JsonLd data={generateFAQJsonLd(FAQ)} />

      <div className="max-w-5xl mx-auto px-4 py-6">
        <Breadcrumbs items={[{ label: 'Raport prosumator' }]} />

        <div className="mt-6 grid gap-6 lg:gap-x-8 lg:grid-cols-[1fr_26rem] lg:items-start">
          <div className="lg:col-start-1 lg:row-start-1">
            <p className="text-sm font-semibold uppercase tracking-wide text-primary-dark">
              Pentru cine are deja panouri
            </p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold text-gray-900 leading-tight">
              Câți lei v-au adus panourile luna asta?
            </h1>
            <p className="mt-3 text-lg text-gray-600">
              Trimiteți factura de curent și o captură din aplicația invertorului. Primiți gratuit raportul:
              câți lei v-au adus panourile, dacă produc normal pentru zona dumneavoastră și când vă recuperați
              investiția.
            </p>

            <div className="mt-5 inline-flex items-center gap-3 rounded-xl border border-primary/40 bg-amber-50 px-4 py-3">
              <span className="text-2xl font-bold text-gray-900">{ramase > 0 ? ramase : 0}</span>
              <span className="text-sm text-gray-700 leading-snug">
                {ramase > 0 ? (
                  <>
                    din {LOCURI_GRATUITE} rapoarte gratuite au mai rămas.
                    <br />
                    Le facem pe rând, de aceea sunt puține.
                  </>
                ) : (
                  <>
                    Cele {LOCURI_GRATUITE} rapoarte gratuite s-au ocupat.
                    <br />
                    Intrați pe lista de așteptare.
                  </>
                )}
              </span>
            </div>

          </div>

          {/* Pe telefon formularul vine imediat după contor, înaintea exemplului. */}
          <div className="rounded-2xl border border-border bg-white p-5 sm:p-6 shadow-sm lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-24" id="formular">
            <RaportForm judete={judete} locuriRamase={ramase} sursa={sursa ?? ''} initial={initial} />
          </div>

          <div className="lg:col-start-1 lg:row-start-2">
            {/* Exemplul de raport: cifre ilustrative, spuse ca atare. */}
            <div className="rounded-2xl border border-border bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Exemplu de raport · 6 kW · Ilfov
                </p>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                  cifre ilustrative
                </span>
              </div>
              <p className="mt-3 text-4xl font-bold text-gray-900">268 lei</p>
              <p className="text-sm text-gray-600">v-au adus panourile în noiembrie</p>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                <div className="bg-primary" style={{ width: '80%' }} />
                <div className="bg-secondary-light" style={{ width: '20%' }} />
              </div>
              <div className="mt-2 flex justify-between text-xs text-gray-600">
                <span>folosit în casă: 165 kWh × 1,30 = 214 lei</span>
                <span>dat în rețea: 54 lei</span>
              </div>
              <ul className="mt-4 space-y-2 text-sm text-gray-800">
                <li>✓ Au produs 285 kWh, în intervalul normal pentru zona și puterea sistemului (255–330 kWh).</li>
                <li>⏳ Ați recuperat 1.180 lei din 28.000. La ritmul ăsta, vă scoateți banii în 2033–2035.</li>
                <li>💡 Mutați mașina de spălat și boilerul între 11 și 15: fiecare 10 kWh folosiți atunci, nu seara, înseamnă 8,50 lei în plus.</li>
              </ul>
            </div>
          </div>
        </div>

        <section className="mt-12">
          <h2 className="text-xl font-bold text-gray-900">Ce aflați din raport</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              ['💰', 'Câți lei, nu câți kWh', 'Cât valorează energia folosită în casă și cea dată în rețea, la prețurile din factura dumneavoastră.'],
              ['📈', 'Produce cât trebuie?', 'Comparăm cu producția normală pentru localitatea și puterea sistemului (date PVGIS, Comisia Europeană).'],
              ['⏳', 'Când vă scoateți banii', 'Cât ați recuperat până acum și în ce an ajungeți la amortizare, dacă ne spuneți cât a costat.'],
            ].map(([icon, titlu, text]) => (
              <div key={titlu} className="rounded-xl border border-border bg-surface p-4">
                <p className="text-2xl" aria-hidden="true">{icon}</p>
                <p className="mt-2 font-semibold text-gray-900">{titlu}</p>
                <p className="mt-1 text-sm text-gray-600">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-bold text-gray-900">Cum funcționează</h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            {[
              ['Spuneți-ne ce sistem aveți', 'Puterea și județul. Durează 20 de secunde.'],
              ['Încărcați factura', 'Și, dacă aveți, captura din aplicația invertorului.'],
              ['Primiți raportul pe email', 'În cel mult 5 zile lucrătoare.'],
            ].map(([titlu, text], i) => (
              <li key={titlu} className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-white">
                  {i + 1}
                </span>
                <div>
                  <p className="font-semibold text-gray-900">{titlu}</p>
                  <p className="text-sm text-gray-600">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-10 mb-6">
          <h2 className="text-xl font-bold text-gray-900">Întrebări</h2>
          <div className="mt-4 divide-y divide-border rounded-xl border border-border bg-white">
            {FAQ.map((q) => (
              <details key={q.question} className="group p-4">
                <summary className="cursor-pointer list-none font-semibold text-gray-900">
                  {q.question}
                </summary>
                <p className="mt-2 text-sm text-gray-600">{q.answer}</p>
              </details>
            ))}
          </div>
          {ocupate > 0 && ramase > 0 && (
            <p className="mt-4 text-sm text-gray-500">
              {ocupate === 1 ? 'Un loc s-a ocupat deja.' : `${ocupate} locuri s-au ocupat deja.`}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
