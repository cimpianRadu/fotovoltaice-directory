'use client';

// Pozele clientului sunt private: le servește /api/portal/poza după ce verifică
// sesiunea, deci n-au URL public pe care next/image să-l poată optimiza.
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import PortalOfferBox, { OfferForm, dayTime } from './PortalOfferBox';
import RezumatFirma from '@/components/asistent/RezumatFirma';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { trackEvent } from '@/lib/analytics';
import {
  RELEASE_REASONS,
  type ClosedLeadNotice,
  type ReleaseReasonId,
} from '@/lib/portal-release-reasons';
import type { ClientSignal } from '@/lib/portal-client-signal';
import { hasLostUpdate, type ClientUpdate } from '@/lib/portal-client-updates';
import ClientUpdates from './ClientUpdates';
import type { CvbEstimate } from '@/lib/cvb-score';
import { CvbScoreLine } from '@/components/cvb/CvbScore';
import {
  CLAIM_STATUSES,
  CLAIM_STATUS_HINTS,
  CLAIM_STATUS_LABELS,
  type ClaimStatus,
  type ClaimUpdateAsk,
  type LeadNote,
} from '@/lib/sheets-shared';

export interface PortalOffer {
  id: number;
  createdAt: string;
  files: { name: string; size: number }[];
  clientOpenedAt: string | null;
  clientLastOpenedAt: string | null;
  clientOpens: number;
  /** Ce a scris clientul despre oferta asta. */
  notes: { id: number; text: string; at: string }[];
}

export interface PortalClaim {
  claimTimestamp: string;
  leadId: string;
  numeFirma: string;
  claimedAt: string;
  releasedAt: string;
  releaseReason: string;
  contactedAt: string;
  approved: boolean;
  /** ISO — când i s-au deblocat datele clientului. Gol pe cele neaprobate. */
  approvedAt: string;
  offeredAt: string;
  /** Ofertele trimise prin platformă și când le-a deschis clientul (din 23 oct 2026). */
  offers: PortalOffer[];
  /** Firma poate urca o ofertă aici: pornită din admin, cu datele clientului deblocate. */
  canSendOffer: boolean;
  firmStatus: ClaimStatus;
  notes: LeadNote[];
  tipLabel: string;
  judet: string;
  segment: string;
  specs: { label: string; value: string }[];
  /** Intervalul cerut de client pentru apel. Gol pe cererile de dinainte de 21 aug 2026. */
  intervalApel: string;
  mesaj: string;
  /** Câte poze a urcat clientul. Numărul se vede și pe rândul blocat, ca pe /cereri. */
  pozeCount: number;
  /** Are poze, chiar dacă nu știm câte: moștenirea cu link sau cu poze pe email. */
  cuPoze: boolean;
  /** Cererea s-a închis cât firma încă o avea în lucru. Null pe cele deschise. */
  leadClosed: ClosedLeadNotice | null;
  /** După ofertă: ce a răspuns clientul când l-am întrebat, sau că încă tace. */
  clientSignal: ClientSignal | null;
  /**
   * „Update de la client” (23 nov 2026): ce a spus clientul despre firmă, din
   * cont și din emailuri, plus nota noastră de după WhatsApp. Cel mai nou primul.
   */
  clientUpdates: ClientUpdate[];
  /** Punctajul orientativ Casa Verde Baterii; null fără AFM sau fără capacitate declarată. */
  cvb: CvbEstimate | null;
  /** Zile de la ultima mișcare a firmei. `null` = n-a mișcat nimic de la revendicare. */
  updatedDays: number | null;
  /** „Mai lucrezi la ea?”. Calculat pe server, o dată la încărcarea paginii. */
  update: ClaimUpdateAsk | null;
  /** Doar pe revendicările aprobate — altfel null, datele nu pleacă spre browser. */
  client: {
    nume: string;
    companie: string;
    telefon: string;
    email: string;
    localitate: string;
    /** Adresa montajului, dacă a dat-o clientul (BD), cu localitatea și județul după. */
    adresa: string;
    /** Google Maps pe satelit, din coordonate sau din adresă. Null fără niciuna. */
    hartaUrl: string | null;
    /** Pozele urcate de client din formular. Se cer prin /api/portal/poza. */
    pozeUrcate: { pathname: string; fileName: string }[];
    /** Moștenire: link pus de noi în coloana AD, pentru pozele venite pe email. */
    poze: string;
    /** Poze primite, dar încă neurcate: semnal, ca firma să știe că există. */
    pozePeEmail: boolean;
  } | null;
}

/** Ce schimbă firma de pe rând. Stă în listă, ca filtrul să vadă statusul de acum. */
export type ClaimPatch = Partial<
  Pick<PortalClaim, 'firmStatus' | 'offeredAt' | 'notes' | 'releasedAt' | 'updatedDays'>
>;

const STATUS_TONE: Record<ClaimStatus, string> = {
  de_sunat: 'text-slate-500',
  nu_raspunde: 'text-amber-500',
  discutii: 'text-indigo-500',
  ofertat: 'text-sky-600',
  castigat: 'text-emerald-600',
  pierdut: 'text-rose-600',
};

const PHONE_PATH =
  'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z';

const STATUS_GLYPH: Record<ClaimStatus, React.ReactNode> = {
  de_sunat: <path d={PHONE_PATH} />,
  nu_raspunde: (
    <>
      <path d={PHONE_PATH} />
      <path d="m23 1-6 6M17 1l6 6" />
    </>
  ),
  discutii: (
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
  ),
  ofertat: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  castigat: (
    <>
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <path d="M22 4 12 14.01l-3-3" />
    </>
  ),
  pierdut: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
};

/** Iconița statusului, aceeași pe rând, în listă și în legendă. Culoarea singură nu spune destul. */
export function StatusIcon({
  status,
  className = 'h-4 w-4 shrink-0',
}: {
  status: ClaimStatus;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} ${STATUS_TONE[status]}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {STATUS_GLYPH[status]}
    </svg>
  );
}

const STATUS_OPTIONS = CLAIM_STATUSES.map((s) => ({
  value: s,
  label: CLAIM_STATUS_LABELS[s],
  icon: <StatusIcon status={s} />,
}));

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/Bucharest',
  });
}

/** „9 zile”, „25 de zile”: de la 20 în sus româna cere „de”. */
function zile(n: number): string {
  if (n === 1) return 'o zi';
  const rest = n % 100;
  return rest === 0 || rest >= 20 ? `${n} de zile` : `${n} zile`;
}

function updatedLabel(days: number): string {
  if (days <= 0) return 'actualizat azi';
  if (days === 1) return 'actualizat ieri';
  return `actualizat acum ${zile(days)}`;
}

function askText(ask: ClaimUpdateAsk): string {
  return ask.kind === 'neatinsa'
    ? `Ai datele clientului de ${zile(ask.days)} lucrătoare. Mai ești interesat?`
    : `Fără noutăți de ${zile(ask.days)}. Mai lucrezi la ea?`;
}

/**
 * Un rând de text tăiat cu „…”: se citește întreg la hover (Radu, 3 nov 2026) și
 * la expand. Telefonul n-are hover, deci acolo apăsarea deschide rândul. Fereastra
 * apare doar dacă textul chiar a fost tăiat, altfel ar repeta același rând.
 */
function EllipsisLine({
  label,
  text,
  accent,
  onClick,
}: {
  label: string;
  text: string;
  accent?: boolean;
  onClick: () => void;
}) {
  const lineRef = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const measure = () => {
    const el = lineRef.current;
    if (el) setCut(el.scrollWidth > el.clientWidth);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={measure}
      onFocus={measure}
      className={`group relative mt-2 block w-full text-left text-[13px] ${
        accent ? 'border-l-2 border-primary pl-2' : ''
      }`}
    >
      <span ref={lineRef} className="block truncate text-gray-700">
        <span className={`font-medium ${accent ? 'text-amber-800' : 'text-gray-500'}`}>{label}:</span>{' '}
        {text}
      </span>
      {cut && (
        <span className="absolute inset-x-0 top-full z-20 mt-1 hidden whitespace-pre-line break-words rounded-lg border border-border bg-white p-3 text-sm leading-relaxed text-gray-900 shadow-lg group-hover:block group-focus-visible:block">
          {text}
        </span>
      )}
    </button>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.5}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

/** Pe card, în cele trei casete. Restul specificațiilor stau la „Toate detaliile”. */
const FACT_LABELS = new Set(['Putere', 'Buget', 'Termen']);

/** Specificațiile ca text pe un rând, nu etichete: pe 375px cardul rămâne scurt. */
function SpecLine({ specs }: { specs: { label: string; value: string }[] }) {
  return (
    <p className="text-[13px] leading-relaxed text-gray-700">
      {specs.map((s, i) => (
        <span key={s.label}>
          {i > 0 && (
            <span className="mx-1.5 text-gray-300" aria-hidden="true">
              ·
            </span>
          )}
          <span className="text-gray-400">{s.label}:</span> {s.value}
        </span>
      ))}
    </p>
  );
}

/**
 * Rândul unei cereri (Radu, 3 nov 2026). Ce faci zilnic stă pe rând: suni, muți
 * statusul, lași o notă. Expand-ul arată doar mai multe detalii, nimic de făcut:
 * un click în plus înseamnă note nescrise.
 */
export default function PortalClaimCard({
  claim,
  ask = null,
  acted = false,
  sursa = 'lista',
  onPatch,
}: {
  claim: PortalClaim;
  /** Pe rândurile din „De actualizat”: ce întrebăm firma. */
  ask?: ClaimUpdateAsk | null;
  /** Firma a răspuns de la încărcarea paginii. */
  acted?: boolean;
  sursa?: 'de_actualizat' | 'lista';
  onPatch: (patch: ClaimPatch) => void;
}) {
  const notes = claim.notes;
  const status = claim.firmStatus;
  const released = Boolean(claim.releasedAt);

  const [open, setOpen] = useState(false);

  // Pe telefon câmpul de notă stă după „+ Notă”: deschis pe fiecare card, lungea
  // lista cu un rând la fiecare cerere. Pe ecran lat rămâne mereu la vedere.
  const [noteOpen, setNoteOpen] = useState(false);
  const noteRef = useRef<HTMLInputElement>(null);
  const [noteText, setNoteText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [motivId, setMotivId] = useState('');
  const [detalii, setDetalii] = useState('');
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [justReleased, setJustReleased] = useState(false);

  const [offerOpen, setOfferOpen] = useState(false);
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerSent, setOfferSent] = useState(false);

  const offerSentRef = useRef<HTMLParagraphElement>(null);
  // Fereastra închisă și tastatura pot lăsa lista derulată în altă parte.
  useEffect(() => {
    if (offerSent) offerSentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [offerSent]);

  function openOffer() {
    trackEvent('portal_oferta_deschisa', { sursa });
    setOfferSent(false);
    setOfferOpen(true);
  }

  function toggle() {
    if (!open) trackEvent('portal_row_opened', { sursa });
    setOpen(!open);
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim()) return;
    setNoteBusy(true);
    setNoteError(null);
    try {
      const res = await fetch('/api/portal/claims/note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claimTimestamp: claim.claimTimestamp,
          leadId: claim.leadId,
          text: noteText,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNoteError(json.error || 'A apărut o eroare. Încearcă din nou.');
        return;
      }
      trackEvent('portal_note_added', { sursa });
      onPatch({ notes: json.notes || [], updatedDays: 0 });
      setNoteText('');
      setNoteOpen(false);
    } catch {
      setNoteError('A apărut o eroare. Încearcă din nou.');
    } finally {
      setNoteBusy(false);
    }
  }

  async function pickStatus(value: string) {
    const next = value as ClaimStatus;
    if (!next || next === status) return;
    // `pierdut` eliberează locul cererii pentru altă firmă, deci cere o
    // confirmare, într-un modal: pe telefon, formularul pus în card ajungea cu
    // butonul sub ecran și firma credea că nu s-a întâmplat nimic (Solar
    // Station, 18 nov 2026: 9 cereri cu nota „neconcretizat” în loc de status).
    if (next === 'pierdut') {
      setReleaseError(null);
      setReleaseOpen(true);
      return;
    }
    setStatusBusy(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/portal/claims/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claimTimestamp: claim.claimTimestamp,
          leadId: claim.leadId,
          status: next,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusError(json.error || 'A apărut o eroare. Încearcă din nou.');
        return;
      }
      trackEvent('portal_status_set', { status: next, sursa });
      onPatch({ firmStatus: json.status || next, offeredAt: json.offeredAt || '', updatedDays: 0 });
    } catch {
      setStatusError('A apărut o eroare. Încearcă din nou.');
    } finally {
      setStatusBusy(false);
    }
  }

  // Motivul și detaliile sunt opționale: confirmarea singură eliberează locul.
  async function release(e: React.FormEvent) {
    e.preventDefault();
    await sendRelease(motivId as ReleaseReasonId | '', detalii);
  }

  function closeRelease() {
    if (!releaseBusy) setReleaseOpen(false);
  }

  async function sendRelease(id: ReleaseReasonId | '', details: string) {
    setReleaseBusy(true);
    setReleaseError(null);
    try {
      const res = await fetch('/api/portal/claims/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claimTimestamp: claim.claimTimestamp,
          leadId: claim.leadId,
          motivId: id,
          detalii: details,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReleaseError(json.error || 'A apărut o eroare. Încearcă din nou.');
        return;
      }
      trackEvent('portal_claim_released', { sursa, motiv: id || 'fara', inchisa: Boolean(claim.leadClosed) });
      onPatch({ releasedAt: new Date().toISOString(), firmStatus: 'pierdut', updatedDays: 0 });
      setJustReleased(true);
      setReleaseOpen(false);
    } catch {
      setReleaseError('A apărut o eroare. Încearcă din nou.');
    } finally {
      setReleaseBusy(false);
    }
  }

  // Prima ofertă pe cererea asta: butonul stă pe card, nu la „Detalii”.
  const firstOffer = claim.canSendOffer && claim.offers.length === 0 && !offerSent;
  const offerOpens = claim.offers.reduce((n, o) => n + o.clientOpens, 0);
  const offerLastOpened = claim.offers.map((o) => o.clientLastOpenedAt ?? '').sort().at(-1);
  const clientMessages = claim.offers.reduce((n, o) => n + o.notes.length, 0);
  const clientName = claim.client
    ? [claim.client.nume, claim.client.companie].filter(Boolean).join(' · ')
    : '';
  const spec = (label: string) => claim.specs.find((s) => s.label === label)?.value || '';
  // Ce caută firma dintr-o privire (Radu, 12 nov 2026): cine, unde, telefonul,
  // statusul, apoi puterea, bugetul și termenul. Restul e la „Toate detaliile”.
  const facts = [
    { label: 'Putere', value: spec('Putere') },
    { label: 'Buget', value: spec('Buget') },
    { label: 'Termen', value: spec('Termen') },
  ];
  const extraSpecs = claim.specs.filter((s) => !FACT_LABELS.has(s.label));
  // Închisă de client: firma a primit email și revendicarea iese singură din
  // lucru. Cardul o spune, fără butoane de apăsat.
  const closedFinal = Boolean(claim.leadClosed?.final);
  const done = released || closedFinal;
  const photos = claim.client?.pozeUrcate ?? [];
  const photoCount = photos.length || claim.pozeCount;
  const place = claim.client ? claim.client.adresa || claim.client.localitate : claim.judet;
  const hasDetails =
    extraSpecs.length > 0 ||
    claim.client !== null ||
    claim.approved ||
    notes.length > 0 ||
    Boolean(claim.mesaj) ||
    (released && Boolean(claim.releaseReason));
  // Cardul de telefon (Radu, 12 dec 2026): numele, telefonul, statusul, update-ul
  // clientului și „Detalii”. Restul apare la deschidere, la fel pe orice stare.
  // Pe ecran lat nimic nu se ascunde.
  const onlyOpen = open ? '' : 'max-sm:hidden';
  const pill = 'flex w-full items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium max-sm:h-11 max-sm:text-center';

  return (
    <div className={`px-3.5 py-3 sm:px-5 sm:py-4 ${done ? 'opacity-75' : ''}`}>
      {/* Cine și unde sus. Statusul stă în dreapta sus pe laptop. Pe telefon,
          telefonul și statusul sunt două butoane egale pe același rând. */}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] gap-x-2 gap-y-2 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-start sm:gap-x-3 sm:gap-y-3">
        <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-1 sm:row-start-1">
          <div className="flex items-center gap-2">
            <h3
              className={`min-w-0 flex-1 text-base font-semibold leading-snug text-gray-900 ${open ? '' : 'max-sm:truncate'}`}
            >
              {clientName || <span className="font-medium text-gray-500">Datele clientului nu sunt disponibile</span>}
            </h3>
            {hasDetails && (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                className="-my-1.5 -mr-2 flex h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-medium text-primary-dark active:bg-primary/10 sm:hidden"
              >
                {open ? 'Ascunde' : 'Detalii'}
                <Chevron open={open} />
              </button>
            )}
          </div>
          {place && (
            <p className={`mt-1 flex-wrap ${open || !claim.client ? 'flex' : 'hidden sm:flex'} items-center gap-x-2 gap-y-0.5 text-sm text-gray-600`}>
              <span className="inline-flex min-w-0 items-start gap-1">
                <svg
                  viewBox="0 0 24 24"
                  className="mt-0.5 h-4 w-4 shrink-0 text-gray-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
                <span>{place}</span>
              </span>
              {claim.client?.hartaUrl && (
                <a
                  href={claim.client.hartaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent('portal_harta_deschisa', { sursa })}
                  className="font-medium text-primary-dark hover:underline"
                >
                  Satelit ↗
                </a>
              )}
            </p>
          )}
        </div>

        {/* Din 16 dec 2026 orice revendicare nouă vine aprobată. Neaprobată mai e
            doar una veche sau una căreia i-am retras datele din /admin. */}
        <div
          className={`min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1 ${
            claim.client && !done ? 'col-start-2 row-start-2' : 'col-span-2 row-start-2'
          }`}
        >
          {closedFinal ? (
            <span className={`${pill} border-gray-200 bg-gray-50 text-gray-600`}>Închisă de client</span>
          ) : released ? (
            <span className={`${pill} border-gray-200 bg-gray-50 text-gray-500`}>
              {CLAIM_STATUS_LABELS.pierdut} · {fmtDate(claim.releasedAt)}
            </span>
          ) : !claim.approved ? (
            <span className={`${pill} border-amber-200 bg-amber-50 text-amber-800`}>Fără datele clientului</span>
          ) : (
            <div className={`relative ${statusBusy ? 'pointer-events-none opacity-60' : ''}`}>
              <span className="pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2">
                <StatusIcon status={status} />
              </span>
              <SearchableSelect
                name={`status-${claim.claimTimestamp}`}
                options={STATUS_OPTIONS}
                value={status}
                onValueChange={pickStatus}
                noReset
                ariaLabel="Unde ești cu clientul"
                triggerClassName="pl-8 whitespace-nowrap max-sm:h-11 max-sm:overflow-hidden max-sm:pr-6 max-sm:text-sm max-sm:[&>svg]:right-1.5 max-sm:[&>svg]:h-4 max-sm:[&>svg]:w-4"
              />
            </div>
          )}
        </div>

        {claim.client && !done && (
          <div className="col-start-1 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href={`tel:${claim.client.telefon.replace(/\s/g, '')}`}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-emerald-600 px-3.5 py-2 text-sm max-sm:h-11 max-sm:w-full max-sm:justify-center max-sm:px-2 font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={PHONE_PATH} />
              </svg>
              {claim.client.telefon}
            </a>
            {claim.intervalApel && (
              <span className="hidden text-xs text-gray-500 sm:inline">Preferă să fie sunat: {claim.intervalApel}</span>
            )}
          </div>
        )}
      </div>

      {/* Sub butoane, nu în celula telefonului: acolo îl ridica față de status. */}
      {claim.client && !done && claim.intervalApel && open && (
        <p className="mt-2 text-xs text-gray-500 sm:hidden">Preferă să fie sunat: {claim.intervalApel}</p>
      )}

      {/* Puterea, bugetul și termenul: trei casete egale, citite dintr-o privire. */}
      <dl className={`${onlyOpen} mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-lg border border-border bg-surface`}>
        {facts.map((f) => (
          <div key={f.label} className="min-w-0 px-3 py-2">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{f.label}</dt>
            <dd className="mt-0.5 text-sm font-semibold leading-snug text-gray-900">{f.value || '–'}</dd>
          </div>
        ))}
      </dl>

      {/* Punctajul orientativ la Casa Verde Baterii (16 nov 2026), la vedere sub
          cele trei casete, cu avertismentul în rând. */}
      {claim.cvb && <CvbScoreLine estimate={claim.cvb} className={`mt-2 ${onlyOpen}`} />}

      <p className={`mt-2.5 text-xs text-gray-500 ${onlyOpen}`}>
        {claim.tipLabel}
        {claim.client ? ` · ${claim.judet}` : ''} · revendicat {fmtDate(claim.claimedAt)}
        {claim.updatedDays !== null && !done && (!ask || acted) && ` · ${updatedLabel(claim.updatedDays)}`}
      </p>

      {/* Pozele și mesajul stau la „Toate detaliile”; pe cardul strâns, doar
          semnul că există, cu numărul de poze (Radu, 12 nov 2026). */}
      {/* Plus pastila „Precalificare” (Watt AI, pilot 12 nov 2026), în același
          rând și cu aceeași formă. Rândul se ascunde singur când e gol: pastila
          vine din client și lipsește pe cererile fără sesiune. */}
      <div className={`mt-2 flex flex-wrap gap-2 empty:hidden ${onlyOpen}`}>
          {claim.cuPoze && (
            <button
              type="button"
              onClick={toggle}
              title={claim.client ? 'Vezi pozele' : 'Pozele apar odată cu datele clientului'}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-xs font-medium text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 text-gray-500"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 8.8A1.8 1.8 0 0 1 4.8 7h1.9l1.4-2h7.8l1.4 2h1.9A1.8 1.8 0 0 1 21 8.8v8.4A1.8 1.8 0 0 1 19.2 19H4.8A1.8 1.8 0 0 1 3 17.2z" />
                <circle cx="12" cy="13" r="3.2" />
              </svg>
              {photoCount > 0 ? (photoCount === 1 ? '1 poză' : `${photoCount} poze`) : 'Poze'}
            </button>
          )}
          {claim.mesaj && (
            <button
              type="button"
              onClick={toggle}
              title="Vezi mesajul clientului"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-xs font-medium text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 text-gray-500"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              Mesaj
            </button>
          )}
          <RezumatFirma leadId={claim.leadId} sursa="portal" />
        </div>

      {/* Starea ofertei trimise prin platformă, din capul cardului: pe email firma
          primește doar rezumatul la două zile (Radu, 2 nov 2026). La vedere și pe
          telefon, cu de câte ori și când ultima dată (Radu, 29 dec 2026): așa știe
          firma pe cine să sune întâi. */}
      {claim.offers.length > 0 && (
        <button
          type="button"
          onClick={() => !open && toggle()}
          className="mt-2 flex min-h-10 flex-wrap items-center gap-1.5 text-left sm:min-h-0"
        >
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              offerLastOpened ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'
            }`}
          >
            {offerLastOpened ? (
              <>
                Clientul a deschis oferta <strong className="font-bold">{offerOpens === 1 ? 'o dată' : `de ${offerOpens} ori`}</strong>
              </>
            ) : (
              'Oferta nu a fost deschisă încă'
            )}
          </span>
          {offerLastOpened && (
            <span className="text-xs text-gray-600">
              {offerOpens === 1 ? '' : 'ultima dată '}
              {dayTime(offerLastOpened)}
            </span>
          )}
          {clientMessages > 0 && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
              {clientMessages === 1 ? 'Un mesaj despre ofertă' : `${clientMessages} mesaje despre ofertă`}
            </span>
          )}
        </button>
      )}

      {closedFinal && claim.leadClosed && (
        <p className="mt-2 text-sm text-gray-600">
          {/* Cu X-ul din „Update de la client”, motivul stă acolo (23 nov 2026). */}
          {hasLostUpdate(claim.clientUpdates) ? '' : `${claim.leadClosed.text} `}Am scos-o din lucru, nu mai e nevoie să
          suni.
        </p>
      )}
      {claim.leadClosed && !claim.leadClosed.final && !released && (
        <p className="mt-2 text-sm text-gray-600">{claim.leadClosed.text}</p>
      )}

      {/* „Update de la client” (23 nov 2026): ce a spus clientul, pe orice
          stare a cardului (regula „totul la vedere”). */}
      <ClientUpdates updates={claim.clientUpdates} short={!open} />

      {/* Semnalul clientului după ofertă (13 nov 2026), la vedere pe card. Dispare
          când firma mută statusul pe concretizat sau pierdut: nu mai are ce spune. */}
      {claim.clientSignal && !done && status !== 'castigat' && status !== 'pierdut' && (
        <p
          className={`mt-2 text-sm text-gray-600 ${
            // Strâns, pe telefon: doar un răspuns al clientului, nu și tăcerea lui
            // sau ce spune deja „Update de la client”.
            claim.clientSignal.kind === 'intrebat' || claim.clientUpdates.length > 0 ? onlyOpen : ''
          }`}
        >
          {claim.clientSignal.text}
        </p>
      )}

      {ask && !done && !justReleased && (
        <p className={`mt-2 hidden text-[13px] font-medium sm:block ${acted ? 'text-emerald-700' : 'text-amber-800'}`}>
          {acted ? 'Am notat, mulțumim.' : askText(ask)}
        </p>
      )}

      {status === 'castigat' && !released && (
        <p className={`mt-2 text-xs text-emerald-700 ${onlyOpen}`}>
          Felicitări. Închidem cererea la noi, ca să nu mai fie sunat de alte firme.
        </p>
      )}
      {statusError && <p className="mt-2 text-xs text-red-600">{statusError}</p>}

      <Modal
        open={releaseOpen && !released}
        onClose={closeRelease}
        title="Marchezi cererea neconcretizată?"
        width="max-w-md"
      >
        <form onSubmit={release} className="space-y-4">
          <p className="text-sm leading-relaxed text-gray-700">
            Cererea iese din lucru și locul tău se eliberează pentru altă firmă.
          </p>
          <fieldset>
            <legend className="text-sm font-medium text-gray-900">
              De ce nu a mers? <span className="font-normal text-gray-500">(opțional)</span>
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {RELEASE_REASONS.map((r) => {
                const picked = motivId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => setMotivId(picked ? '' : r.id)}
                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                      picked
                        ? 'border-primary bg-primary/10 font-medium text-gray-900'
                        : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`motiv-${claim.claimTimestamp}`} className="block text-sm font-medium text-gray-900">
              Detalii <span className="font-normal text-gray-500">(opțional)</span>
            </label>
            <textarea
              id={`motiv-${claim.claimTimestamp}`}
              value={detalii}
              onChange={(e) => setDetalii(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
            />
          </div>
          {releaseError && <p className="text-sm text-red-600">{releaseError}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={closeRelease} disabled={releaseBusy}>
              Anulează
            </Button>
            <button
              type="submit"
              disabled={releaseBusy}
              className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {releaseBusy ? 'Se salvează...' : 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={offerOpen}
        onClose={() => !offerBusy && setOfferOpen(false)}
        title={`Oferta pentru ${claim.client?.nume || 'client'}`}
        width="max-w-md"
      >
        <OfferForm
          leadId={claim.leadId}
          onBusy={setOfferBusy}
          onCancel={() => setOfferOpen(false)}
          onSent={() => {
            setOfferOpen(false);
            setOfferSent(true);
            // Serverul mută statusul pe „Ofertă trimisă”; cardul nu așteaptă reîncărcarea.
            onPatch({ firmStatus: status === 'castigat' ? status : 'ofertat', updatedDays: 0 });
          }}
        />
      </Modal>

      {justReleased && (
        <p className="mt-2 text-sm text-emerald-700">
          Marcată „{CLAIM_STATUS_LABELS.pierdut}”. Locul s-a eliberat pentru altă firmă.
        </p>
      )}

      {/* Notele noi intră primele în listă, deci prima e ultima scrisă. */}
      {notes.length > 0 && !open && !done && (
        <div className="hidden sm:block">
          <EllipsisLine
            label={`Nota ta${notes[0].date ? `, ${notes[0].date}` : ''}`}
            text={notes[0].text}
            onClick={toggle}
          />
        </div>
      )}

      {offerSent && (
        <p
          role="status"
          ref={offerSentRef}
          className="mt-2 scroll-mb-28 scroll-mt-40 text-sm font-medium text-emerald-700"
        >
          Oferta e trimisă. Clientul o vede în contul lui.
        </p>
      )}

      {/* Telefon: întrebarea noastră sau ultima notă, pe un rând, cu „+ Notă” la
          capăt. Cu ofertă de trimis, cele două acțiuni stau pe rândul lor, ca butoane. */}
      {!done && !noteOpen && (
        <div
          className={`sm:hidden ${firstOffer ? 'mt-2 space-y-2' : '-mb-2 mt-0.5 flex items-center gap-2'}`}
        >
          <p
            className={`min-w-0 flex-1 text-[13px] leading-snug ${
              ask && !justReleased
                ? `font-medium ${acted ? 'text-emerald-700' : 'text-amber-800'}`
                : 'truncate text-gray-600'
            }`}
          >
            {ask && !justReleased ? (
              acted ? (
                'Am notat, mulțumim.'
              ) : (
                askText(ask)
              )
            ) : notes.length > 0 ? (
              <>
                <span className="font-medium text-gray-500">Nota ta:</span> {notes[0].text}
              </>
            ) : null}
          </p>
          <div className={firstOffer ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] gap-2' : 'contents'}>
          <button
            type="button"
            onClick={() => {
              // flushSync: iOS deschide tastatura doar dacă focusul vine chiar din atingere.
              flushSync(() => setNoteOpen(true));
              noteRef.current?.focus();
            }}
            className={
              firstOffer
                ? 'flex h-11 items-center justify-center rounded-lg border border-gray-300 text-sm font-medium text-gray-700 active:bg-gray-100'
                : '-mr-2 flex h-10 shrink-0 items-center rounded-lg px-2 text-sm font-medium text-gray-700 active:bg-gray-100'
            }
          >
            + Notă
          </button>
          {firstOffer && (
            <button
              type="button"
              onClick={openOffer}
              className="flex h-11 items-center justify-center rounded-lg border border-primary bg-primary/10 text-sm font-semibold text-gray-900 active:bg-primary/20"
            >
              Trimite oferta
            </button>
          )}
          </div>
        </div>
      )}

      {/* Mereu la vedere pe cererile în lucru (Radu, 2 și 3 nov 2026): un click
          în plus înseamnă note nescrise. */}
      {!done && (
        <form onSubmit={addNote} className={`mt-3 gap-2 ${noteOpen ? 'flex' : 'hidden sm:flex'}`}>
          <input
            ref={noteRef}
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            onBlur={() => {
              if (!noteText.trim()) setNoteOpen(false);
            }}
            placeholder="Notă: am sunat, nu răspunde, revin mâine"
            aria-label="Notă nouă"
            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
          />
          {noteText.trim() && (
            <Button type="submit" variant="outline" disabled={noteBusy}>
              {noteBusy ? '...' : 'Adaugă'}
            </Button>
          )}
          {firstOffer && !noteText.trim() && (
            <button
              type="button"
              onClick={openOffer}
              className="hidden shrink-0 items-center rounded-lg border border-primary bg-primary/10 px-4 text-sm font-semibold text-gray-900 hover:bg-primary/20 sm:flex"
            >
              Trimite oferta
            </button>
          )}
        </form>
      )}
      {noteError && <p className="mt-1 text-xs text-red-600">{noteError}</p>}

      {hasDetails && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="mt-2.5 hidden cursor-pointer items-center gap-1 rounded text-xs font-medium text-gray-500 transition-colors hover:text-gray-900 sm:inline-flex"
        >
          {open ? 'Ascunde detaliile' : 'Toate detaliile'}
          <Chevron open={open} />
        </button>
      )}

      {open && (
        <div className="mt-2 space-y-3 border-t border-border pt-3">
          {photos.length > 0 && claim.client && (
            <ul className="flex flex-wrap gap-2" aria-label={`Poze de la client (${photos.length})`}>
              {photos.map((poza) => {
                const src = `/api/portal/poza?cerere=${encodeURIComponent(
                  claim.leadId,
                )}&poza=${encodeURIComponent(poza.pathname)}`;
                return (
                  <li key={poza.pathname}>
                    <a href={src} target="_blank" rel="noopener noreferrer">
                      <img
                        src={src}
                        alt={poza.fileName || 'Poză de la client'}
                        loading="lazy"
                        className="h-24 w-24 rounded-lg border border-border object-cover transition-opacity hover:opacity-80"
                      />
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
          {claim.client?.poze && (
            <p className="text-[13px]">
              <a
                href={claim.client.poze}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary-dark underline hover:no-underline"
              >
                Pozele acoperișului / locației
              </a>
            </p>
          )}
          {claim.client?.pozePeEmail && (
            <p className="text-[13px] text-gray-500">Clientul a trimis poze pe email, le adăugăm aici.</p>
          )}
          {claim.cuPoze && !claim.client && (
            <p className="text-[13px] text-gray-500">Pozele apar odată cu datele clientului.</p>
          )}
          {claim.mesaj && (
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-gray-800">
              <span className="text-gray-400">Mesajul clientului:</span> {claim.mesaj}
            </p>
          )}
          {extraSpecs.length > 0 && <SpecLine specs={extraSpecs} />}
          {claim.client?.email && (
            <p className="text-sm">
              <a href={`mailto:${claim.client.email}`} className="break-all text-primary-dark hover:underline">
                {claim.client.email}
              </a>
            </p>
          )}
          {done && claim.client && (
            <p className="text-sm text-gray-600">
              Telefon:{' '}
              <a href={`tel:${claim.client.telefon.replace(/\s/g, '')}`} className="text-primary-dark hover:underline">
                {claim.client.telefon}
              </a>
            </p>
          )}
          {claim.approved && !done && (
            <p className="text-xs text-gray-400">
              {CLAIM_STATUS_LABELS[status]}: {CLAIM_STATUS_HINTS[status]}
              {status === 'ofertat' && claim.offeredAt ? ` · marcat pe ${fmtDate(claim.offeredAt)}` : ''}
            </p>
          )}
          {claim.approved && !done && (
            <PortalOfferBox offers={claim.offers} canSend={claim.canSendOffer} onSend={openOffer} />
          )}
          {released && claim.releaseReason && (
            <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-gray-500">
              <span className="text-gray-400">Motivul:</span> {claim.releaseReason}
            </div>
          )}
          {/* Jurnalul de note, vizibil și pentru noi în CRM. */}
          {notes.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Notele tale ({notes.length})
              </div>
              <ul className="space-y-2">
                {notes.map((n, i) => (
                  <li key={`${n.date}-${i}`} className="text-sm text-gray-700">
                    <span className="mr-2 text-xs text-gray-400">
                      {n.date}
                      {n.time ? ` ${n.time}` : ''}
                    </span>
                    {n.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
