import Link from 'next/link';
import { OPENS_SINCE, getEmailEfficiency, type EmailEfficiency, type FirmEmailStats } from '@/lib/email-firme';
import { firmDisplayName } from '@/lib/client-account';
import { cerereHref, fmtDateTime, fmtDay } from '../cereri/shared';
import { EMAIL_CLICKS_SINCE } from '@/lib/lead-sends';
import { OPEN_STATE, OpenStateChip } from '../cereri/SentFirms';

export const dynamic = 'force-dynamic';

// Emailurile cu cereri către firme: unde ajung, cine le deschide și ce urmează
// după ele (21 dec 2026). Regulile de numărare sunt în lib/email-firme.

const PERIODS = [
  { value: '7', label: '7 zile', days: 7 },
  { value: '30', label: '30 de zile', days: 30 },
  { value: 'tot', label: 'De la 12 noiembrie', days: null },
];

const KIND_LABEL: Record<string, string> = {
  creare: 'Cerere nouă',
  retrimitere: 'Cerere reactivată sau confirmată de client',
  rezumat: 'Rezumatul de luni',
  deblocare: 'După rezervarea abonatului',
};

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');

function hours(h: number | null): string {
  if (h === null) return '–';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  return h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} zile`;
}

/** Ce spune rândul firmei, când spune ceva clar. Sub 5 emailuri nu trag concluzii. */
function verdict(f: FirmEmailStats): { text: string; tone: string } | null {
  if (f.emails < 5) return null;
  const acts = f.claimed + f.clicked + f.emailClicks > 0;
  if (f.opened + f.maybe === 0) {
    return acts
      ? { text: 'Nu se vede deschiderea, dar lucrează cererile', tone: 'bg-slate-100 text-slate-600' }
      : { text: 'Niciun semn că le citește', tone: 'bg-red-50 text-red-700' };
  }
  if (!acts) return { text: 'Deschide, dar nu apasă pe nicio cerere', tone: 'bg-amber-50 text-amber-800' };
  return null;
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-2xl font-bold text-slate-900 tabular-nums">{value}</div>
      <div className="text-xs text-slate-500">{note}</div>
    </div>
  );
}

function FirmRow({ f }: { f: FirmEmailStats }) {
  const v = verdict(f);
  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="px-3 py-2.5">
        <details className="group">
          <summary className="cursor-pointer list-none select-none">
            <span className="mr-1 inline-block text-slate-400 transition group-open:rotate-90">▸</span>
            <span className="font-medium text-slate-900">{firmDisplayName(f.name)}</span>
            {v && (
              <span className="mt-0.5 block pl-4">
                <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${v.tone}`}>{v.text}</span>
              </span>
            )}
          </summary>
          <div className="mt-2 space-y-2 pl-4 text-xs text-slate-600">
            <ul>
              {f.addresses.map((a) => (
                <li key={a.email}>
                  <span className="text-slate-800">{a.email}</span> · {a.opened} din {a.emails} deschise
                  {a.maybe > 0 && `, ${a.maybe} poate`} · ultimul {fmtDay(a.lastSent)}
                </li>
              ))}
            </ul>
            <ul className="space-y-0.5 border-t border-slate-100 pt-2">
              {f.recent.map((r) => (
                <li key={r.leadId}>
                  <Link href={cerereHref(r.leadId)} className="text-slate-800 hover:underline">
                    {r.label || 'cerere'}
                  </Link>{' '}
                  · trimisă {fmtDay(r.sentAt)} ·{' '}
                  <OpenStateChip state={r.state}>
                    {OPEN_STATE[r.state].label}
                    {r.openedAt && ` ${fmtDateTime(r.openedAt)}`}
                  </OpenStateChip>
                  {r.claimedAt && <span className="font-medium text-emerald-700"> · revendicată {fmtDay(r.claimedAt)}</span>}
                </li>
              ))}
            </ul>
          </div>
        </details>
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">{f.emails}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        {f.opened} <span className="text-xs text-slate-400">{pct(f.opened, f.emails)}</span>
        {f.maybe > 0 && <span className="block text-xs text-slate-400">+{f.maybe} poate</span>}
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        {f.linked ? (
          <>
            {f.emailClicks} <span className="text-xs text-slate-400">{pct(f.emailClicks, f.linked)}</span>
          </>
        ) : (
          <span className="text-slate-400">–</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap text-slate-600">{hours(f.medianHours)}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{f.leads}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">{f.clicked}</td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        <span className={f.claimed ? 'font-semibold text-emerald-700' : 'text-slate-400'}>{f.claimed}</span>{' '}
        <span className="text-xs text-slate-400">{pct(f.claimed, f.leads)}</span>
      </td>
      <td className="px-3 py-2.5 text-right text-xs whitespace-nowrap text-slate-500">
        {f.lastOpened ? fmtDay(f.lastOpened) : 'niciodată'}
      </td>
    </tr>
  );
}

function Report({ r }: { r: EmailEfficiency }) {
  const t = r.totals;
  return (
    <>
      <section className="grid gap-5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Emailuri trimise" value={String(t.emails)} note={`la ${t.firms} firme, despre ${t.leads} cereri`} />
        <Stat
          label="Deschise"
          value={pct(t.opened, t.emails)}
          note={`${t.opened} sigur${t.maybe ? `, încă ${t.maybe} poate` : ''}`}
        />
        <Stat
          label="Click pe link"
          value={pct(t.emailClicks, t.linked)}
          note={
            t.linked
              ? `${t.emailClicks} din ${t.linked} trimise din ${fmtDay(EMAIL_CLICKS_SINCE)}`
              : `se măsoară din ${fmtDay(EMAIL_CLICKS_SINCE)}`
          }
        />
        <Stat
          label="Cereri revendicate după email"
          value={pct(t.claimed, t.pairs)}
          note={`${t.claimed} din ${t.pairs} primite, ${t.claimed48} în 48 de ore`}
        />
        <Stat
          label="Revendicări venite după un email"
          value={pct(r.claims.afterEmail, r.claims.total)}
          note={`${r.claims.afterEmail} din ${r.claims.total}; celelalte ${r.claims.noEmail}, fără email înainte`}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900">Contează dacă îl deschid?</h2>
          <p className="mt-0.5 text-xs text-slate-500">Câte cereri a revendicat firma, după cum a deschis emailul înainte.</p>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1 font-medium">Emailul</th>
                <th className="py-1 text-right font-medium">Cereri primite</th>
                <th className="py-1 text-right font-medium">Revendicate</th>
              </tr>
            </thead>
            <tbody>
              {(['apasat', 'deschis', 'poate', 'nedeschis'] as const).map((s) => (
                <tr key={s} className="border-t border-slate-100">
                  <td className="py-1.5">
                    <OpenStateChip state={s} />
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{r.byOpen[s].pairs}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {r.byOpen[s].claimed}{' '}
                    <span className="text-xs text-slate-400">{pct(r.byOpen[s].claimed, r.byOpen[s].pairs)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900">Pe fel de email</h2>
          <p className="mt-0.5 text-xs text-slate-500">Revendicarea se trece la ultimul email primit înainte de ea.</p>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1 font-medium">Fel</th>
                <th className="py-1 text-right font-medium">Trimise</th>
                <th className="py-1 text-right font-medium">Deschise</th>
                <th className="py-1 text-right font-medium">Revendicări</th>
              </tr>
            </thead>
            <tbody>
              {r.byKind.map((k) => (
                <tr key={k.kind} className="border-t border-slate-100">
                  <td className="py-1.5">{KIND_LABEL[k.kind] ?? k.kind}</td>
                  <td className="py-1.5 text-right tabular-nums">{k.emails}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {k.opened} <span className="text-xs text-slate-400">{pct(k.opened, k.emails)}</span>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{k.claimed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[52rem] text-sm">
          <thead className="bg-slate-50 text-left text-[11px] tracking-wide text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2 font-medium">Firma</th>
              <th className="px-3 py-2 text-right font-medium">Emailuri</th>
              <th className="px-3 py-2 text-right font-medium">Deschise</th>
              <th
                className="px-3 py-2 text-right font-medium"
                title={`Emailuri în care a apăsat pe linkul spre cereri, din cele trimise din ${fmtDay(EMAIL_CLICKS_SINCE)}`}
              >
                Click
              </th>
              <th className="px-3 py-2 text-right font-medium" title="Jumătate din deschideri au venit în cel mult atâta timp">
                Deschide în
              </th>
              <th className="px-3 py-2 text-right font-medium" title="Cereri diferite primite pe email">
                Cereri
              </th>
              <th className="px-3 py-2 text-right font-medium" title="Cereri pe care a apăsat în /cereri după email, logată în portal">
                Apăsate pe site
              </th>
              <th className="px-3 py-2 text-right font-medium">Revendicate după</th>
              <th className="px-3 py-2 text-right font-medium">Ultima deschidere</th>
            </tr>
          </thead>
          <tbody>
            {r.firms.map((f) => (
              <FirmRow key={f.key} f={f} />
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

export default async function EmailuriFirmePage({ searchParams }: { searchParams: Promise<{ zile?: string }> }) {
  const { zile } = await searchParams;
  const period = PERIODS.find((p) => p.value === zile) ?? PERIODS[1];
  const result = await getEmailEfficiency(period.days).then(
    (r) => ({ r, error: '' }),
    (err: unknown) => ({ r: null, error: err instanceof Error ? err.message : String(err) }),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Emailuri către firme</h1>
          <p className="mt-1 max-w-3xl text-xs text-slate-500">
            Deschiderile se măsoară din {fmtDay(OPENS_SINCE)} și sunt un minim: unele programe de email blochează imaginea
            prin care le vedem. Click-ul pe link se numără din {fmtDay(EMAIL_CLICKS_SINCE)} și e semnul cel mai sigur. „Revendicată după email” nu înseamnă neapărat din cauza lui, firma poate intra și singură pe
            /cereri.
          </p>
        </div>
        <nav className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs">
          {PERIODS.map((p) => (
            <Link
              key={p.value}
              href={`/admin/emailuri-firme?zile=${p.value}`}
              className={`rounded-md px-3 py-1.5 transition ${
                p === period ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </div>
      {result.r ? (
        <Report r={result.r} />
      ) : (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Nu am putut citi datele: {result.error}
        </p>
      )}
    </div>
  );
}
