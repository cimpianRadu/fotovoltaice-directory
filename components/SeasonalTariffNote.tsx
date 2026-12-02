import Link from 'next/link';

/**
 * Ce preț intră în calcul, spus explicit, plus tariful vară/iarnă de la E.ON ca să se
 * vadă că NU e folosit (Radu, 2 dec 2026: „să fie super clar când e preț de vară și de
 * iarnă și care e folosit în calcule"). Cifrele E.ON și sursele lor stau în ghid, la
 * secțiunea spre care duce linkul.
 */
export const SEASONAL_TARIFF_HREF =
  '/ghid/pret-kw-prosumator-2026-per-furnizor-eon-hidro-ppc-electrica-premier#tarif-vara-iarna';

const lei = (n: number) =>
  `${n.toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} lei`;

/** Rândul scurt, pentru lângă rezultat: aceleași prețuri în toate cele 12 luni. */
export function PriceUsedLine({ buy, sell, className = '' }: { buy: number; sell: number; className?: string }) {
  return (
    <p className={`text-xs leading-relaxed text-gray-600 ${className}`}>
      <b>Prețul folosit în calcul:</b> {lei(buy)} pe kWh cumpărat și {lei(sell)} pe kWh trimis în rețea, la fel vara și
      iarna.
    </p>
  );
}

export default function SeasonalTariffNote({
  buy,
  sell,
  className = '',
}: {
  buy: number;
  sell: number;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-xl border border-border text-xs leading-relaxed ${className}`}>
      <div className="bg-emerald-50 px-3.5 py-2.5 text-emerald-900">
        <span className="mr-1.5 inline-block whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
          Folosit în calcul
        </span>
        <b>{lei(buy)}</b> pe kWh cumpărat și <b>{lei(sell)}</b> pe kWh trimis în rețea.{' '}
        <b>Același preț vara și iarna, în toate cele 12 luni.</b>
      </div>
      <div className="border-t border-border bg-amber-50 px-3.5 py-2.5 text-amber-900">
        <span className="mr-1.5 inline-block whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">
          Nu intră în calcul: tarif vară/iarnă
        </span>
        <span>E.ON, oferta pe 2027 pentru prosumatori:</span>
        <table className="mt-2 w-full">
          <thead>
            <tr className="text-left text-[11px]">
              <th className="py-1 pr-2 font-semibold">pe 1 kWh</th>
              <th className="py-1 pr-2 font-semibold">Cumpărat</th>
              <th className="py-1 font-semibold">Trimis în rețea</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-amber-200">
              <th scope="row" className="py-1 pr-2 text-left font-normal">
                <b>Vara</b>, 1 apr – 30 sept
              </th>
              <td className="py-1 pr-2">0,94 lei</td>
              <td className="py-1">sub 0,145 lei</td>
            </tr>
            <tr className="border-t border-amber-200">
              <th scope="row" className="py-1 pr-2 text-left font-normal">
                <b>Iarna</b>, 1 oct – 31 mart
              </th>
              <td className="py-1 pr-2">2 lei</td>
              <td className="py-1">cel mult 1,02 lei</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1.5">
          La un astfel de contract, rezultatul e doar orientativ. Prețurile de iarnă sunt din presă.{' '}
          <Link href={SEASONAL_TARIFF_HREF} className="whitespace-nowrap font-semibold underline">
            Vezi articolul →
          </Link>
        </p>
      </div>
    </div>
  );
}
