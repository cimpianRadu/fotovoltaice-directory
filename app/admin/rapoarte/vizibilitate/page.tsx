import RaportVizibilitateView from '@/components/rapoarte/RaportVizibilitateView';
import { getRapoarteVizibilitate } from '@/lib/rapoarte-vizibilitate';

export const dynamic = 'force-dynamic';

// Raportul lunar de vizibilitate (Google + ChatGPT), cerut de Radu pe 16 dec 2026:
// să stea în admin, cu pașii propuși și starea lor, ca să se vadă lună de lună
// dacă ce am făcut a mișcat ceva. Rutina `raport-vizibilitate-fotovoltaice` (5–9
// ale lunii) scrie raportul cu scripts/raport-vizibilitate.mjs.

export default async function VizibilitatePage({ searchParams }: { searchParams: Promise<{ luna?: string }> }) {
  const rapoarte = await getRapoarteVizibilitate();
  if (!rapoarte.length) {
    return <p className="text-sm text-slate-600">Niciun raport încă. Primul se scrie cu scripts/raport-vizibilitate.mjs.</p>;
  }
  const { luna } = await searchParams;
  const aleasa = rapoarte.some((r) => r.luna === luna) ? luna! : rapoarte.at(-1)!.luna;
  return <RaportVizibilitateView rapoarte={rapoarte} luna={aleasa} baza="/admin/rapoarte/vizibilitate" />;
}
