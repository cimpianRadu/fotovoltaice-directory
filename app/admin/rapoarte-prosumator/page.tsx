import { LOCURI_GRATUITE, listaRapoarte, type Raport } from '@/lib/raport-prosumator';
import StatusRaport from './StatusRaport';

export const dynamic = 'force-dynamic';

// Rapoartele de prosumator (8 dec 2026): cine a cerut, ce fișiere a încărcat,
// ce s-a trimis. Rapoartele le facem de mână din factură + captură; după ce
// pleacă emailul cu raportul, se apasă „Trimis” (de atunci curg cele 30 de zile
// după care se șterg fișierele, cron-ul rapoarte-curatenie).

const STATUS: Record<Raport['status'], { label: string; cls: string }> = {
  loc: { label: 'Loc rezervat', cls: 'bg-amber-100 text-amber-900' },
  asteptare: { label: 'Așteptare', cls: 'bg-slate-100 text-slate-700' },
  trimis: { label: 'Trimis', cls: 'bg-emerald-100 text-emerald-800' },
  renuntat: { label: 'Renunțat', cls: 'bg-slate-100 text-slate-500' },
};

const zi = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';

export default async function RapoartePage() {
  const rapoarte = await listaRapoarte();
  const ocupate = rapoarte.filter((r) => r.status === 'loc' || r.status === 'trimis').length;
  const cuFactura = rapoarte.filter((r) => r.fisiere.some((f) => f.tip === 'factura')).length;
  const trimise = rapoarte.filter((r) => r.status === 'trimis').length;
  const asteptare = rapoarte.filter((r) => r.status === 'asteptare').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Rapoarte prosumator</h1>
        <p className="mt-1 text-sm text-slate-600">
          Locuri ocupate {ocupate}/{LOCURI_GRATUITE} · cu factură {cuFactura} · trimise {trimise} · pe lista de așteptare {asteptare}.
          Pagina publică: <a href="/raport-prosumator" className="text-blue-700 underline">/raport-prosumator</a>
        </p>
      </div>

      {rapoarte.length === 0 ? (
        <p className="text-sm text-slate-500">Nicio cerere încă.</p>
      ) : (
        <div className="space-y-3">
          {rapoarte.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS[r.status].cls}`}>
                    {STATUS[r.status].label}
                  </span>
                  <span className="font-medium text-slate-900">{r.email}</span>
                </div>
                <span className="text-xs text-slate-500">{zi(r.creatLa)}</span>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {r.putereKw ? `${r.putereKw} kW` : 'putere necunoscută'} ·{' '}
                {[r.localitate, r.judet].filter(Boolean).join(', ')}
                {r.montat && ` · montat ${r.montat}`}
                {r.costLei && ` · a costat ${r.costLei.toLocaleString('ro-RO')} lei`}
                {r.firma && ` · firma: ${r.firma}`}
                {r.sursa && <span className="text-slate-500"> · din {r.sursa}</span>}
              </p>
              <div className="mt-2 text-sm">
                {r.fisiereSterseLa ? (
                  <span className="text-slate-500">Fișierele au fost șterse pe {zi(r.fisiereSterseLa)}.</span>
                ) : r.fisiere.length === 0 ? (
                  <span className="text-slate-500">Fără fișiere încă.</span>
                ) : (
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {r.fisiere.map((f) => (
                      <li key={f.pathname}>
                        <a
                          href={`/api/admin/raport-prosumator?id=${encodeURIComponent(r.id)}&p=${encodeURIComponent(f.pathname)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 underline"
                        >
                          {f.tip === 'factura' ? 'Factură' : 'Invertor'}: {f.nume}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-3">
                <StatusRaport id={r.id} status={r.status} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
