import type { Metadata } from 'next';
import Link from 'next/link';
import { getFullLeadById, isLeadClosed } from '@/lib/sheets';
import { clientLinkUrl, verifyClientToken } from '@/lib/lead-client-token';
import { dataIntrareLabel, isLuna, lunaLabel, lunaOptions, lunaScurta } from '@/lib/programare-shared';
import { formatShortDate } from '@/lib/utils-shared';
import ProgramareForm from './ProgramareForm';

// Pagina cererii cu montajul peste 3 luni (16 dec 2026, lib/programate), din
// linkurile emailurilor: „Da, rămâne martie” (`?v=ramane`), „Schimb luna” și
// „Vreau oferte de acum” (care duce pe /cerere/actualizare). Nimic nu se schimbă
// la simpla deschidere: unii clienți de email preîncarcă linkurile.

export const metadata: Metadata = {
  title: 'Luna montajului',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="max-w-xl mx-auto px-4 py-10 sm:py-14">
      <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{title}</h1>
      <div className="mt-4 text-gray-700 leading-relaxed">{children}</div>
    </div>
  );
}

function CerereNoua() {
  return (
    <Link href="/cere-oferta" className="mt-6 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-dark">
      Trimite o cerere nouă
    </Link>
  );
}

export default async function ProgramarePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; t?: string; v?: string }>;
}) {
  const { id = '', t = '', v = '' } = await searchParams;
  if (!id || !t || !verifyClientToken(t, id, 'programare')) {
    return (
      <Shell title="Legătura nu mai este validă">
        <p>
          Linkul din email a expirat sau a fost modificat. Scrieți-ne la{' '}
          <a href="mailto:contact@instalatori-fotovoltaice.ro" className="text-primary-dark underline">
            contact@instalatori-fotovoltaice.ro
          </a>{' '}
          și schimbăm noi luna, sau trimiteți o cerere nouă.
        </p>
        <CerereNoua />
      </Shell>
    );
  }

  const lead = await getFullLeadById(id);
  if (!lead || isLeadClosed(lead.crmStatus)) {
    return (
      <Shell title="Cererea este închisă">
        <p>Dacă vreți oferte, cel mai simplu e să trimiteți o cerere nouă, cu datele de acum.</p>
        <CerereNoua />
      </Shell>
    );
  }

  // Clientul a cerut deja oferte de acum: termenul nu mai e „peste 3 luni”.
  if (lead.termen !== 'peste-3-luni' || !isLuna(lead.lunaMontaj)) {
    return (
      <Shell title="Cererea este deja la firme">
        <p>
          Cererea dumneavoastră din județul {lead.judet} este deja la firmele de instalare, iar cele care o
          preiau vă sună direct. Dacă aveți întrebări, răspundeți la emailul nostru. Îl citește un om.
        </p>
      </Shell>
    );
  }

  const luna = lead.lunaMontaj;
  const inFeed = Boolean(lead.programataInFeedLa);

  return (
    <Shell title={`Montajul din ${lunaLabel(luna)}`}>
      <p>
        {inFeed
          ? `Cererea dumneavoastră a intrat pe ${formatShortDate(lead.programataInFeedLa)} la firmele de instalare din județul ${lead.judet}, iar cele care o preiau vă sună direct.`
          : `Pe ${dataIntrareLabel(luna)}, cererea dumneavoastră intră la firmele de instalare din județul ${lead.judet}. Cele care o preiau vă sună direct.`}
      </p>
      <ProgramareForm
        id={id}
        token={t}
        luna={luna}
        lunaScurta={lunaScurta(luna)}
        inFeed={inFeed}
        intreaba={v === 'ramane' && !inFeed}
        options={lunaOptions()}
        acumUrl={clientLinkUrl(id, 'actualizare')}
        renuntUrl={clientLinkUrl(id, 'renunt')}
        judet={lead.judet}
      />
    </Shell>
  );
}
