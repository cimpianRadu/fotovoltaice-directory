'use client';

import { Fragment, useRef, useState } from 'react';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { trackEvent } from '@/lib/analytics';
import {
  CLAIM_STATUSES,
  CLAIM_STATUS_HINTS,
  CLAIM_STATUS_LABELS,
  type ClaimStatus,
} from '@/lib/sheets-shared';
import PortalClaimCard, { StatusIcon, type ClaimPatch, type PortalClaim } from './PortalClaimCard';
import PortalBottomBar from './PortalBottomBar';
import { usePersistedToggle } from './usePersistedToggle';

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/**
 * Ce înseamnă fiecare status, scris pe ecran. Explicațiile existau doar ca
 * `title` pe pastile, adică invizibile pe telefon și pentru cine nu ține
 * mouse-ul pe buton. Un status pe care fiecare firmă îl interpretează altfel
 * nu e date, e zgomot. Se poate strânge: e text de citit o dată, nu în
 * fiecare zi, iar starea rămâne memorată pe browserul firmei.
 */
function StatusLegend() {
  const [open, setOpen] = usePersistedToggle('portal-legend-open', false);

  return (
    <div className="rounded-xl border border-border bg-surface">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
      >
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
          Ce înseamnă fiecare status
        </span>
        <span className="flex items-center gap-1 text-xs text-gray-400">
          {open ? 'Ascunde' : 'Arată'}
          <ChevronIcon open={open} />
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4">
          <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {CLAIM_STATUSES.map((s) => (
              <li key={s} className="flex items-start gap-2 text-[13px] leading-snug">
                <StatusIcon status={s} className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <span className="font-medium text-gray-800">{CLAIM_STATUS_LABELS[s]}</span>
                  <span className="text-gray-500"> — {CLAIM_STATUS_HINTS[s]}</span>
                </span>
              </li>
            ))}
          </ul>
          {/* Etichetele vin din constante, nu scrise de mână: dacă se redenumește
              un status, textul explicativ nu are voie să rămână în urmă. */}
          <p className="mt-3 border-t border-border pt-2.5 text-xs leading-relaxed text-gray-500">
            „{CLAIM_STATUS_LABELS.pierdut}" eliberează locul pentru altă firmă, după o confirmare.
            „{CLAIM_STATUS_LABELS.castigat}" ne spune să închidem cererea, ca să nu mai fie sunat
            clientul de altcineva.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Un singur filtru, cu text explicit (Radu, 2 nov 2026): grila de 9 căsuțe cu
 * cifre nu se citea ca un filtru și lua un ecran întreg pe telefon. Etichetele
 * sunt cele de pe carduri, ca aceeași stare să nu aibă două nume.
 */
// „Active” e lista de la intrare: fără cele închise sau renunțate (Radu, 15 dec
// 2026: „by default doar Active, cele care nu sunt închise”). „Toate” rămâne în filtru.
type View = 'active' | 'toate' | 'aprobare' | ClaimStatus | 'renuntate';

/** Ieșite din lucru: renunțate din portal sau marcate „Neconcretizat". Coboară la finalul listei. */
function isClosed(c: PortalClaim): boolean {
  return Boolean(c.releasedAt) || c.firmStatus === 'pierdut' || Boolean(c.leadClosed?.final);
}

/** Ieșite din lucru: renunțate de firmă sau închise de client (acestea ies singure). */
function isOut(c: PortalClaim): boolean {
  return Boolean(c.releasedAt) || Boolean(c.leadClosed?.final);
}

function inView(c: PortalClaim, view: View): boolean {
  switch (view) {
    case 'active':
      return !isClosed(c);
    case 'toate':
      return true;
    // Aceeași regulă ca pe card: ieșirea din lucru are întâietate față de status.
    case 'renuntate':
      return isOut(c);
    case 'aprobare':
      return !isOut(c) && !c.approved;
    default:
      return !isOut(c) && c.approved && c.firmStatus === view;
  }
}

const VIEWS: { id: View; label: string }[] = [
  { id: 'aprobare', label: 'Fără datele clientului' },
  ...CLAIM_STATUSES.map((s) => ({ id: s as View, label: CLAIM_STATUS_LABELS[s] })),
  { id: 'renuntate', label: 'Închise sau renunțate' },
];

const claimKey = (c: PortalClaim) => `${c.leadId}-${c.claimTimestamp}`;

/** Fără diacritice și mici, ca „Stefan” să găsească „Ștefan”. */
const fold = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Doar cifrele, fără prefixul de țară sau 0-ul din față: „+40 722…” = „0722…”. */
const phoneDigits = (s: string) => s.replace(/\D/g, '').replace(/^(40|0)/, '');

/**
 * Căutarea din portal (Radu, 23 nov 2026): firmele cu multe cereri caută clientul
 * care le-a sunat, după nume sau telefon. Merge doar pe cererile cu datele
 * clientului deblocate; pe celelalte nu avem ce căuta în browser.
 */
function matchesQuery(c: PortalClaim, query: string): boolean {
  const client = c.client;
  if (!client) return false;
  const digits = phoneDigits(query);
  if (digits.length >= 3 && /^[\d\s+().-]+$/.test(query.trim())) {
    return phoneDigits(client.telefon).includes(digits);
  }
  const hay = fold(
    [client.nume, client.companie, client.email, client.localitate, client.telefon].join(' '),
  );
  return fold(query).split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** Sub atâtea cereri, lista se vede dintr-o privire și căutarea doar ar încurca. */
const SEARCH_MIN_CLAIMS = 5;

export default function PortalClaimList({
  claims,
  recommended,
  sponsor,
}: {
  claims: PortalClaim[];
  /**
   * Bannerul furnizorilor, între cereri, sub a treia (Radu, 15 dec 2026: „la fel
   * și pe portal”, ca pe /cereri). Doar în lista de la intrare, nu la filtre.
   */
  sponsor?: React.ReactNode;
  /** Cererile noi de luat, între „De actualizat” și lista firmei. */
  recommended?: React.ReactNode;
}) {
  const [view, setView] = useState<View>('active');
  // Ce intră în filtru se fixează când îl alegi: un rând mutat pe alt status nu
  // dispare de sub mână, cât timp firma poate vrea să-i lase și o notă.
  const [viewKeys, setViewKeys] = useState<Set<string> | null>(null);
  const [patches, setPatches] = useState<Record<string, ClaimPatch>>({});
  const [oldOpen, setOldOpen] = useState(false);
  const [query, setQuery] = useState('');
  const topRef = useRef<HTMLDivElement>(null);

  const live = (c: PortalClaim): PortalClaim => ({ ...c, ...patches[claimKey(c)] });
  const patch = (key: string, p: ClaimPatch) =>
    setPatches((prev) => ({ ...prev, [key]: { ...prev[key], ...p } }));

  const count = (id: View) => claims.filter((c) => inView(live(c), id)).length;
  const filtering = view !== 'active';
  const searching = query.trim().length > 0;
  const showSearch = claims.length >= SEARCH_MIN_CLAIMS;

  // Rândurile rămân în „De actualizat” până la următoarea încărcare, cu „Am notat”
  // pe ele: dacă ar sări din listă la primul click, firma ar pierde rândul din ochi.
  const asks = claims.filter((c) => c.update?.recent);
  const oldAsks = claims.filter((c) => c.update && !c.update.recent);
  const pending = asks.filter((c) => !patches[claimKey(c)]).length;

  // În „Toate", cele la care s-a renunțat coboară la final: lista e de lucru.
  // La căutare intră și cele din „De actualizat”: firma caută un client anume,
  // nu contează în ce secțiune stă.
  const rows = claims
    // Fără filtru: doar active, după starea de la încărcare, ca un rând marcat acum
    // „Neconcretizat” să nu dispară de sub mână. Căutarea vede tot.
    .filter((c) =>
      filtering ? viewKeys?.has(claimKey(c)) : searching || (!c.update && !isClosed(c)),
    )
    .filter((c) => !searching || matchesQuery(live(c), query))
    .sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)));
  const showLegend = claims.some((c) => c.approved && !c.releasedAt);
  // A câta cerere din lista de la intrare („De actualizat”, apoi restul) are
  // bannerul sub ea: a treia, sau ultima dacă sunt mai puține.
  const listed = asks.length + rows.length;
  const sponsorAfter = sponsor && !filtering && !searching && listed > 0 ? Math.min(2, listed - 1) : -1;
  const sponsorBlock = <div className="py-1">{sponsor}</div>;

  // Doar stările în care firma chiar are cereri. Cea aleasă rămâne în listă și
  // dacă s-a golit, altfel filtrul ar arăta „Toate" peste o listă filtrată.
  const statusOptions = VIEWS.filter((v) => v.id === view || count(v.id) > 0).map((v) => ({
    value: v.id,
    label: `${v.label} (${count(v.id)})`,
  }));
  const activeCount = count('active');
  const closedCount = claims.length - activeCount;
  const options = [...statusOptions, { value: 'toate' as View, label: `Toate (${claims.length})` }];
  // Cu toate cererile active și în aceeași stare, filtrul n-ar avea ce să filtreze.
  const showFilter = statusOptions.length > 1 || closedCount > 0;

  function pick(value: string) {
    const next = (value || 'active') as View;
    setView(next);
    setViewKeys(
      next === 'active'
        ? null
        : new Set(claims.filter((c) => inView(live(c), next)).map(claimKey)),
    );
    // Doar dacă firma e deja în josul listei; de sus, filtrul schimbă lista pe loc.
    if ((topRef.current?.getBoundingClientRect().top ?? 0) < 0) toResults();
    if (next !== 'active') trackEvent('portal_filter_applied', { filtru: 'status', valoare: next });
  }

  // Căutarea și filtrele sunt la îndemână din orice loc al listei:
  // rezultatele încep de sus, altfel firma ar rămâne pe un ecran gol.
  function toResults() {
    if (!window.matchMedia('(max-width: 639px)').matches) return;
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: 'instant', block: 'start' }));
  }

  const searchBox = (id: string) => (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        Caută clientul după nume sau telefon
      </label>
      <svg
        className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
      </svg>
      <input
        id={id}
        type="search"
        enterKeyHint="search"
        value={query}
        onChange={(e) => {
          if (!searching && e.target.value.trim()) toResults();
          setQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        // Safari pe iPhone derulează pagina ca să aducă în ecran un câmp lipit jos,
        // iar lista fugea de sub ochi. Punem noi focusul, fără derulare; bara
        // urcă singură deasupra tastaturii.
        onTouchEnd={(e) => {
          if (document.activeElement === e.currentTarget) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
        }}
        // Doar faptul că s-a căutat, nu ce: în analytics nu ajung nume de clienți.
        onBlur={() => {
          if (searching) trackEvent('portal_filter_applied', { filtru: 'cautare' });
        }}
        placeholder="Caută clientul după nume sau telefon"
        autoComplete="off"
        // Fără corectare: iPhone-ul schimba numele („Sorin” în „Spring”).
        autoCorrect="off"
        spellCheck={false}
        className="h-11 w-full rounded-lg border border-gray-300 bg-white pl-10 pr-2 text-base text-gray-900 outline-none transition-colors placeholder:text-gray-500 focus:border-primary focus:ring-1 focus:ring-primary sm:h-auto sm:rounded-xl sm:py-3 sm:pl-11 sm:pr-3 sm:shadow-sm"
      />
    </div>
  );

  const renderRow = (c: PortalClaim, inAsks: boolean) => (
    <PortalClaimCard
      key={claimKey(c)}
      claim={live(c)}
      ask={inAsks ? c.update : null}
      acted={Boolean(patches[claimKey(c)])}
      sursa={inAsks ? 'de_actualizat' : 'lista'}
      onPatch={(p) => patch(claimKey(c), p)}
    />
  );

  // În „De actualizat” rândurile sunt înalte (notă, mesajul clientului, cererea
  // închisă), așa că o linie subțire între ele nu ajunge: fiecare e card separat.
  const renderAsk = (c: PortalClaim) => (
    <div key={claimKey(c)} className="rounded-lg border border-amber-200 bg-white shadow-sm">
      {renderRow(c, true)}
    </div>
  );

  return (
    <>
      {/* Căutarea pe tot rândul, prima: o firmă cu multe cereri caută clientul
          care tocmai a sunat (Radu, 23 nov 2026: „pe un rând, vizibil”). Pe telefon
          stă în bara de jos, mereu la îndemână. */}
      {showSearch && <div className="mb-3 hidden sm:block">{searchBox('portal-cauta')}</div>}
      {showFilter && (
        <div className="mb-4 hidden sm:block">
          <SearchableSelect
            name="portal-status"
            label="Filtrează cererile după status"
            placeholder={`Active (${activeCount})`}
            options={options}
            value={view === 'active' ? '' : view}
            onValueChange={pick}
            className="sm:max-w-xs"
          />
        </div>
      )}
      {/* Telefon: filtrele pe un rând derulabil, lipit sub antet, căutarea singură
          în bara de jos (Radu, 12 dec 2026). */}
      {showFilter && (
        <div
          role="group"
          aria-label="Filtrează după status"
          className="sticky top-16 z-20 -mx-4 mb-1 flex gap-2 overflow-x-auto overscroll-x-contain border-b border-border bg-white px-4 py-2 [scrollbar-width:none] sm:hidden [&::-webkit-scrollbar]:hidden"
        >
          {[{ value: 'active', label: `Active (${activeCount})` }, ...options].map((o) => {
            const on = view === o.value;
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={(e) => {
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                  pick(o.value);
                }}
                className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors ${
                  on
                    ? 'border-primary bg-primary font-semibold text-white'
                    : 'border-gray-300 bg-white font-medium text-gray-700 active:bg-gray-100'
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
      {showSearch && <PortalBottomBar>{searchBox('portal-cauta-jos')}</PortalBottomBar>}

      {/* Aici ajunge pagina când începe o căutare sau se schimbă filtrul. */}
      <div ref={topRef} className="scroll-mt-[7.25rem]" />
      {/* Cât un ecran și cu un singur rezultat: altfel pagina n-are cât să urce și
          rezultatul rămâne sub tastatură. */}
      <div className="max-sm:min-h-[calc(100dvh-8rem)] max-sm:pt-2">

      {searching && (
        <p className="mb-3 text-[13px] text-gray-600">
          {rows.length === 1 ? 'O cerere găsită' : `${rows.length} cereri găsite`}
          {filtering ? ' în statusul ales' : ''}.{' '}
          <button
            type="button"
            onClick={() => setQuery('')}
            className="font-medium text-primary-dark hover:underline"
          >
            Șterge căutarea
          </button>
        </p>
      )}

      {!filtering && !searching && (asks.length > 0 || oldAsks.length > 0) && (
        <section className="mb-5 rounded-xl border border-amber-300 bg-amber-50/60 p-2 sm:p-3">
          <div className="px-1 pb-2">
            <h2 className="text-sm font-semibold text-gray-900">
              {pending > 0
                ? `De actualizat (${pending})`
                : asks.length > 0
                  ? 'Gata, sunt la zi'
                  : 'De actualizat'}
            </h2>
            {(pending > 0 || asks.length === 0 || oldOpen) && (
              <p className="mt-0.5 text-[13px] leading-relaxed text-gray-700">
                Mută statusul sau lasă o notă. Nu mai lucrezi la una? Alege „
                {CLAIM_STATUS_LABELS.pierdut}”.
              </p>
            )}
          </div>

          {asks.length > 0 && (
            <div className="space-y-2 sm:space-y-3">
              {asks.map((c, i) => (
                <Fragment key={claimKey(c)}>
                  {renderAsk(c)}
                  {i === sponsorAfter && sponsorBlock}
                </Fragment>
              ))}
            </div>
          )}

          {oldAsks.length > 0 && (
            <button
              type="button"
              onClick={() => setOldOpen(!oldOpen)}
              aria-expanded={oldOpen}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-1 py-2 text-left text-[13px] font-medium text-amber-900 hover:underline ${
                asks.length > 0 ? 'mt-1' : ''
              }`}
            >
              {oldAsks.length === 1
                ? 'Încă o cerere mai veche de o lună, fără noutăți'
                : `Încă ${oldAsks.length} cereri mai vechi de o lună, fără noutăți`}
              <ChevronIcon open={oldOpen} />
            </button>
          )}

          {oldOpen && (
            <div className="mt-1 space-y-2 sm:space-y-3">{oldAsks.map(renderAsk)}</div>
          )}
        </section>
      )}

      {!filtering && !searching && recommended}

      {rows.length > 0 ? (
        <div>
          {/* Card separat pe cerere, ca în „De actualizat”: un rând deschis are
              notă, mesajul clientului și cererea închisă, iar o linie nu le desparte. */}
          <div className="space-y-2 sm:space-y-3">
            {rows.map((c, i) => (
              <Fragment key={claimKey(c)}>
                <div className="rounded-xl border border-border bg-white shadow-sm">
                  {renderRow(c, false)}
                </div>
                {asks.length + i === sponsorAfter && sponsorBlock}
              </Fragment>
            ))}
          </div>
        </div>
      ) : (
        (filtering || searching) && (
          <div className="bg-surface rounded-xl border border-border p-8 text-center text-sm text-gray-500">
            {searching
              ? 'Niciun client cu numele sau telefonul ăsta. Căutarea vede doar cererile cu datele clientului deblocate.'
              : 'Nicio cerere aici.'}
          </div>
        )
      )}

      {/* Cele închise nu se pierd: un tap le aduce înapoi, pe toate. */}
      {!filtering && !searching && closedCount > 0 && (
        <button
          type="button"
          onClick={() => {
            pick('toate');
            // Pe telefon, „Toate” e ultimul din rândul de filtre: îl aducem în ecran.
            document
              .querySelector('[aria-label="Filtrează după status"]')
              ?.scrollTo({ left: 10_000, behavior: 'smooth' });
          }}
          className="mt-3 flex h-11 w-full items-center justify-center rounded-xl border border-dashed border-gray-300 text-sm font-medium text-gray-600 hover:border-primary/50 hover:text-primary-dark sm:h-auto sm:py-3"
        >
          {closedCount === 1
            ? 'Arată și cererea închisă sau renunțată'
            : `Arată și cele ${closedCount} cereri închise sau renunțate`}
        </button>
      )}

      {showLegend && (
        <div className="mt-6">
          <StatusLegend />
        </div>
      )}
      </div>
    </>
  );
}
