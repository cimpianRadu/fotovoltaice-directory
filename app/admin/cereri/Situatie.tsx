import { FLAG_META, type Flag, type SituatieEvent, type SituatieRow } from '@/lib/situatie-cereri';

// Ce a zis clientul (email, link, WhatsApp), semnalele și cum au fost legate
// datele, în „Toate cererile” și pe pagina cererii. Până pe 8 dec 2026 stăteau
// într-o pagină separată („Situația cererilor”); Radu le-a vrut lângă filtre.

function fmt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString('ro-RO', {
    timeZone: 'Europe/Bucharest',
    day: 'numeric',
    month: 'short',
  });
}

const CANAL: Record<SituatieEvent['canal'], string> = {
  email: 'email',
  whatsapp: 'WhatsApp',
  link: 'link',
  crm: 'email',
};

export function FlagBadge({ flag }: { flag: Flag }) {
  const m = FLAG_META[flag];
  return (
    <span
      title={m.hint}
      className={`inline-block rounded-full border px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap ${m.tone}`}
    >
      {m.label}
    </span>
  );
}

function Timeline({ title, events }: { title: string; events: SituatieEvent[] }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">{title}</div>
      {events.length === 0 ? (
        <p className="text-[11px] text-slate-400">nimic</p>
      ) : (
        <ol className="space-y-1">
          {events.map((e, i) => (
            <li key={i} className="flex gap-2 text-[11px] leading-snug">
              <span className="w-11 shrink-0 text-slate-400">{fmt(e.at)}</span>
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

function FirmaNumita({ r }: { r: SituatieRow }) {
  if (!r.firmaNumita) return null;
  // Când „numele” e tot răspunsul de pe WhatsApp, citatul de mai jos îl arată deja.
  const inQuote = r.ultimaVorba?.text.startsWith(r.firmaNumita.replace(/…$/, ''));
  if (inQuote && !r.firmaDeLaNoi)
    return <div className="text-[11px] font-semibold text-sky-800">Firma e numită în răspunsul de mai jos</div>;
  return r.firmaDeLaNoi ? (
    <div className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-800">
      <span className="font-semibold">Firma: {r.firmaDeLaNoi}</span> (de pe cerere)
    </div>
  ) : (
    <div className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-800" title={r.firmaNumita}>
      <span className="font-semibold">Firma numită:</span> <span className="line-clamp-2">{r.firmaNumita}</span>
    </div>
  );
}

function askedCount(r: SituatieRow): number {
  return [...r.email, ...r.whatsapp].filter((e) => e.who === 'noi').length;
}

/** Coloana din listă: semnale, firma numită, ultima vorbă, motivele, pasul următor, istoricul. */
export function SituatieCell({ r }: { r: SituatieRow | undefined }) {
  if (!r) return <span className="text-slate-400">nu l-am întrebat</span>;
  const said = r.ultimaVorba;
  const asked = askedCount(r);
  const hasHistory = r.email.length > 0 || r.whatsapp.length > 0;
  return (
    <div className="min-w-0 space-y-1">
      {r.flags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {r.flags.map((f) => (
            <FlagBadge key={f} flag={f} />
          ))}
        </div>
      )}
      <FirmaNumita r={r} />
      {said ? (
        <blockquote
          className="border-l-2 border-slate-300 pl-2 text-[11px] leading-snug text-slate-800"
          title={said.text}
        >
          <span className="line-clamp-3">{said.text}</span>
          <span className="text-slate-400">
            {' '}
            · {CANAL[said.canal]}, {fmt(said.at)}
          </span>
        </blockquote>
      ) : (
        <p className="text-[11px] text-slate-400">
          {asked ? `N-a răspuns (întrebat de ${asked} ${asked === 1 ? 'dată' : 'ori'})` : 'Nu l-am întrebat nimic'}
        </p>
      )}
      {r.motive.length > 0 && (
        <ul className="space-y-0.5 text-[10px] leading-snug text-slate-500">
          {r.motive.map((m, i) => (
            <li key={i}>↳ {m}</li>
          ))}
        </ul>
      )}
      {r.flags.length > 0 && r.actiune && (
        <p className="text-[11px] leading-snug font-medium text-slate-900">→ {r.actiune}</p>
      )}
      {hasHistory && (
        <details>
          <summary className="cursor-pointer text-[11px] font-medium text-blue-700 select-none hover:underline">
            Istoric: {r.email.length} pe email, {r.whatsapp.length} pe WhatsApp
          </summary>
          <div className="mt-1.5 space-y-2 rounded-lg border border-slate-100 bg-white p-2">
            <Timeline title="Email / link" events={r.email} />
            <Timeline title="WhatsApp" events={r.whatsapp} />
          </div>
        </details>
      )}
    </div>
  );
}

/** Caseta de pe pagina cererii: același lucru, cu istoricul desfăcut. */
export function SituatieBox({ r }: { r: SituatieRow | undefined }) {
  if (!r) return null;
  const said = r.ultimaVorba;
  const asked = askedCount(r);
  return (
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="mr-1 text-sm font-semibold text-slate-900">Ce a zis clientul</h2>
        {r.flags.map((f) => (
          <FlagBadge key={f} flag={f} />
        ))}
      </div>
      <div className="mt-2 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-2">
          {said ? (
            <blockquote className="rounded-lg bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-900">
              {said.text}
              <footer className="mt-1 text-xs text-slate-400">
                pe {CANAL[said.canal]}, {fmt(said.at)}
              </footer>
            </blockquote>
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400">
              {asked
                ? `N-a răspuns la nimic (l-am întrebat de ${asked} ${asked === 1 ? 'dată' : 'ori'}).`
                : 'Nu l-am întrebat nimic.'}
            </p>
          )}
          <FirmaNumita r={r} />
          {r.motive.length > 0 && (
            <div>
              <div className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">De unde semnalele</div>
              <ul className="mt-0.5 space-y-0.5 text-xs text-slate-600">
                {r.motive.map((m, i) => (
                  <li key={i}>↳ {m}</li>
                ))}
              </ul>
            </div>
          )}
          {r.actiune && <p className="text-sm font-semibold text-slate-900">→ {r.actiune}</p>}
        </div>
        <div className="space-y-3 rounded-lg border border-slate-100 p-3">
          <Timeline title="Email / link" events={r.email} />
          <Timeline title="WhatsApp" events={r.whatsapp} />
        </div>
      </div>
    </section>
  );
}
