import Link from 'next/link';
import { CLAIM_STATUS_LABELS, LEAD_STATUS_LABELS } from '@/lib/sheets-shared';
import { formatShortDate } from '@/lib/utils-shared';
import {
  FLAG_META,
  FLAG_ORDER,
  SITUATIE_DE_LA,
  getSituatie,
  type Flag,
  type SituatieEvent,
  type SituatieFirm,
  type SituatieRow,
} from '@/lib/situatie-cereri';

export const dynamic = 'force-dynamic';

// Board-ul „Situația cererilor” (7 dec 2026, cerut de Radu): pe fiecare cerere
// cu firmă pe ea sau întrebată de noi, ce a zis clientul (email, link,
// WhatsApp), firmele și pasul următor. Carduri grupate pe ce e de făcut, ca să
// se citească de sus în jos. Doar citire; închiderile se fac din pagina cererii.

// ── Grupurile, în ordinea în care le rezolvi ──────────────────────────────────
type GroupKey = 'acum' | 'firma' | 'necontactat' | 'decide' | 'tacere' | 'rest';

const GROUPS: { key: GroupKey; title: string; sub: string; flags: Flag[]; accent: string; dot: string }[] = [
  {
    key: 'acum',
    title: 'De rezolvat acum',
    sub: 'Comision posibil, cereri de închis, contradicții cu firma',
    flags: ['comision', 'de_inchis', 'contradictie'],
    accent: 'border-l-red-500',
    dot: 'bg-red-500',
  },
  {
    key: 'firma',
    title: 'Firma aleasă',
    sub: 'A ales pe altcineva: de aflat sau de notat cu cine',
    flags: ['de_aflat_firma', 'firma_afara'],
    accent: 'border-l-amber-500',
    dot: 'bg-amber-500',
  },
  {
    key: 'necontactat',
    title: 'Necontactați de noi',
    sub: 'Mai vechi de 10 zile, cu firmă pe ei, și nu le-am scris niciodată',
    flags: ['necontactat'],
    accent: 'border-l-orange-500',
    dot: 'bg-orange-500',
  },
  {
    key: 'decide',
    title: 'Încă decid sau vor oferte',
    sub: 'Ultimul lucru spus: se decide, încă vrea oferte, amână',
    flags: ['decide'],
    accent: 'border-l-violet-500',
    dot: 'bg-violet-500',
  },
  {
    key: 'tacere',
    title: 'N-au răspuns',
    sub: 'I-am întrebat și n-au zis nimic, nicăieri',
    flags: ['fara_raspuns'],
    accent: 'border-l-slate-400',
    dot: 'bg-slate-400',
  },
  {
    key: 'rest',
    title: 'Fără semnal',
    sub: 'Nimic de făcut deocamdată',
    flags: [],
    accent: 'border-l-slate-200',
    dot: 'bg-slate-200',
  },
];

function groupOf(r: SituatieRow): GroupKey {
  const first = r.flags[0];
  return GROUPS.find((g) => first && g.flags.includes(first))?.key ?? 'rest';
}

// ── Mărunțișuri ──────────────────────────────────────────────────────────────
function fmt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'short' });
}

const CANAL: Record<SituatieEvent['canal'], string> = {
  email: 'email',
  whatsapp: 'WhatsApp',
  link: 'link',
  crm: 'email',
};

const FIRM_TONE: Record<string, string> = {
  de_sunat: 'bg-slate-100 text-slate-600',
  nu_raspunde: 'bg-slate-100 text-slate-600',
  discutii: 'bg-sky-50 text-sky-800',
  ofertat: 'bg-blue-50 text-blue-800',
  castigat: 'bg-emerald-50 text-emerald-800',
};

function FlagBadge({ flag }: { flag: Flag }) {
  const m = FLAG_META[flag];
  return (
    <span title={m.hint} className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${m.tone}`}>
      {m.label}
    </span>
  );
}

function Firm({ f }: { f: SituatieFirm }) {
  if (f.releasedAt) {
    return (
      <li className="text-xs text-slate-400">
        <span className="line-through">{f.name}</span> · a renunțat {fmt(f.releasedAt)}
        {f.releaseReason && <span className="italic"> („{f.releaseReason}”)</span>}
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="font-medium text-slate-800">{f.name}</span>
      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${FIRM_TONE[f.status] ?? 'bg-slate-100 text-slate-600'}`}>
        {CLAIM_STATUS_LABELS[f.status]}
        {f.offeredAt ? ` · ${fmt(f.offeredAt)}` : ''}
      </span>
    </li>
  );
}

function Timeline({ title, events }: { title: string; events: SituatieEvent[] }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
      {events.length === 0 ? (
        <p className="text-xs text-slate-400">nimic</p>
      ) : (
        <ol className="space-y-1.5">
          {events.map((e, i) => (
            <li key={i} className="flex gap-2 text-xs leading-snug">
              <span className="w-12 shrink-0 text-slate-400">{fmt(e.at)}</span>
              {e.who === 'noi' ? (
                <span className="text-slate-500">Noi: {e.text}</span>
              ) : (
                <span className="text-slate-900">
                  <span className="font-semibold">Client{e.canal === 'link' ? ' (link)' : ''}:</span> {e.text}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── Cardul unei cereri ───────────────────────────────────────────────────────
function Card({ r, accent }: { r: SituatieRow; accent: string }) {
  const l = r.lead;
  const said = r.ultimaVorba;
  const asked = [...r.email, ...r.whatsapp].filter((e) => e.who === 'noi').length;
  return (
    <article className={`rounded-xl border border-slate-200 border-l-4 ${accent} bg-white shadow-sm`}>
      <div className="grid gap-4 p-4 md:grid-cols-[200px_minmax(0,1fr)_280px]">
        {/* Cererea */}
        <div>
          <Link
            href={`/admin/cereri/${encodeURIComponent(l.timestamp)}`}
            className="text-base font-bold text-slate-900 hover:underline"
          >
            {l.judet}
            {l.putere ? <span className="font-semibold text-slate-500"> · {l.putere} kW</span> : null}
          </Link>
          <div className="mt-0.5 text-sm text-slate-600">{l.numeContact || l.numeCompanie}</div>
          <div className="text-xs text-slate-400">cerere din {formatShortDate(l.timestamp)}</div>
          <span
            className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              r.open ? 'bg-blue-50 text-blue-800' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {r.open ? 'Deschisă' : 'Închisă'} · {LEAD_STATUS_LABELS[l.crmStatus] ?? l.crmStatus}
          </span>
        </div>

        {/* Ce a zis clientul */}
        <div className="min-w-0">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ce a zis clientul</div>
          {said ? (
            <blockquote className="rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-900">
              {said.text}
              <footer className="mt-1 text-xs text-slate-400">
                pe {CANAL[said.canal]}, {fmt(said.at)}
              </footer>
            </blockquote>
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">
              {asked ? `N-a răspuns la nimic (l-am întrebat de ${asked} ori).` : 'Nu l-am întrebat nimic.'}
            </p>
          )}
          {(r.email.length > 0 || r.whatsapp.length > 0) && (
            <details className="group mt-2">
              <summary className="cursor-pointer select-none text-xs font-medium text-blue-700 hover:underline">
                Istoric: {r.email.length} pe email, {r.whatsapp.length} pe WhatsApp
              </summary>
              <div className="mt-2 grid gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-2">
                <Timeline title="Email / link" events={r.email} />
                <Timeline title="WhatsApp" events={r.whatsapp} />
              </div>
            </details>
          )}
        </div>

        {/* Ce faci + firmele */}
        <div className="space-y-3">
          {r.actiune && (
            <div>
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ce faci</div>
              <p className="text-sm font-semibold leading-snug text-slate-900">{r.actiune}</p>
              {r.flags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {r.flags.map((f) => (
                    <FlagBadge key={f} flag={f} />
                  ))}
                </div>
              )}
              {r.motive.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {r.motive.map((m, i) => (
                    <li key={i} className="text-[11px] text-slate-500">
                      {m}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Firme</div>
            {r.firms.length === 0 ? (
              <p className="text-xs text-slate-400">nicio firmă</p>
            ) : (
              <ul className="space-y-1">
                {r.firms.map((f) => (
                  <Firm key={f.claimedAt} f={f} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

// ── Pagina ───────────────────────────────────────────────────────────────────
type View = 'deschise' | 'inchise' | 'toate' | Flag;

export default async function SituatiePage({
  searchParams,
}: {
  searchParams: Promise<{ f?: string; de?: string }>;
}) {
  const sp = await searchParams;
  const toate = sp.de === 'toate';
  const all = await getSituatie({ toate });
  const view: View = (FLAG_ORDER as string[]).includes(sp.f ?? '')
    ? (sp.f as Flag)
    : sp.f === 'toate' || sp.f === 'inchise'
      ? sp.f
      : 'deschise';

  const rows = all.filter((r) =>
    view === 'toate' ? true : view === 'deschise' ? r.open : view === 'inchise' ? !r.open : r.flags.includes(view),
  );
  const href = (v: View) => `/admin/situatie?f=${v}${toate ? '&de=toate' : ''}`;
  const open = all.filter((r) => r.open);

  const tab = (v: View, label: string, n: number, hint?: string) => (
    <Link
      key={v}
      href={href(v)}
      title={hint}
      className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition ${
        view === v
          ? 'border-slate-900 bg-slate-900 text-white'
          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
      }`}
    >
      {label} <span className={view === v ? 'text-slate-300' : 'text-slate-400'}>{n}</span>
    </Link>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Situația cererilor</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Pe fiecare cerere {toate ? '' : `din ${formatShortDate(SITUATIE_DE_LA)} încoace `}cu o firmă pe ea sau întrebată de
          noi: ce a zis clientul, ce firme sunt pe ea și ce e de făcut. Semnalele sunt citite din răspunsuri, deci
          verifică textul înainte să închizi ceva.{' '}
          <Link href={toate ? '/admin/situatie' : '/admin/situatie?de=toate'} className="text-blue-700 hover:underline">
            {toate ? 'Doar din 1 septembrie' : 'Arată și cererile mai vechi'}
          </Link>
        </p>
      </header>

      <nav className="flex flex-wrap gap-2">
        {tab('deschise', 'Deschise', open.length)}
        {tab('comision', FLAG_META.comision.label, all.filter((r) => r.flags.includes('comision')).length, FLAG_META.comision.hint)}
        {tab('de_inchis', FLAG_META.de_inchis.label, all.filter((r) => r.flags.includes('de_inchis')).length, FLAG_META.de_inchis.hint)}
        {tab('de_aflat_firma', FLAG_META.de_aflat_firma.label, all.filter((r) => r.flags.includes('de_aflat_firma')).length, FLAG_META.de_aflat_firma.hint)}
        {tab('necontactat', FLAG_META.necontactat.label, all.filter((r) => r.flags.includes('necontactat')).length, FLAG_META.necontactat.hint)}
        {tab('inchise', 'Închise', all.length - open.length)}
        {tab('toate', 'Toate', all.length)}
      </nav>

      {GROUPS.map((g) => {
        const list = rows
          .filter((r) => groupOf(r) === g.key)
          .sort((a, b) => b.lead.timestamp.localeCompare(a.lead.timestamp));
        if (list.length === 0) return null;
        const big = g.key === 'tacere' || g.key === 'rest' || (g.key === 'decide' && list.length > 15);
        const body = (
          <div className="space-y-3">
            {list.map((r) => (
              <Card key={r.lead.timestamp} r={r} accent={g.accent} />
            ))}
          </div>
        );
        return (
          <section key={g.key} className="space-y-3">
            {big ? (
              <details>
                <summary className="flex cursor-pointer list-none items-baseline gap-2 select-none">
                  <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} />
                  <h2 className="text-lg font-bold text-slate-900">
                    {g.title} <span className="font-normal text-slate-400">{list.length}</span>
                  </h2>
                  <span className="text-sm text-slate-500">{g.sub}</span>
                  <span className="ml-auto text-sm font-medium text-blue-700">arată ▾</span>
                </summary>
                <div className="mt-3">{body}</div>
              </details>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} />
                  <h2 className="text-lg font-bold text-slate-900">
                    {g.title} <span className="font-normal text-slate-400">{list.length}</span>
                  </h2>
                  <span className="text-sm text-slate-500">{g.sub}</span>
                </div>
                {body}
              </>
            )}
          </section>
        );
      })}

      {rows.length === 0 && <p className="py-10 text-center text-sm text-slate-500">Nicio cerere aici.</p>}
    </div>
  );
}
