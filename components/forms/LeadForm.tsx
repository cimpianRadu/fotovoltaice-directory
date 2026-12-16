'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import FollowRequestCTA from '@/components/cont/FollowRequestCTA';
import Input from '@/components/ui/Input';
import PhoneInput, { checkPhoneInput } from '@/components/ui/PhoneInput';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Toast from '@/components/ui/Toast';
import FieldError from '@/components/ui/FieldError';
import {
  getCounties,
  ROOF_TYPES_REZIDENTIAL,
  ROOF_TYPES_COMERCIAL,
  CONNECTION_OPTIONS,
  PHASE_TYPES,
  FINANCING_REZIDENTIAL,
  BUDGET_COMERCIAL,
  BUDGET_REZIDENTIAL,
  FINANCING_COMERCIAL,
  STORAGE_OPTIONS,
  WALLBOX_OPTIONS,
  TIMELINE_OPTIONS,
  WORK_TYPES,
  isRetrofit,
  BLOCAJ_OPTIONS,
  isSeInformeaza,
  SCOP_OPTIONS,
  SCOP_INDEPENDENTA_HINT,
  DEPENDENTA_OPTIONS,
  dependentaQuestion,
  isProgramFinancing,
  INVERTOR_OPTIONS,
  cereInvertor,
} from '@/lib/utils-shared';
import { MAX_REQUESTED_FIRMS } from '@/lib/sheets-shared';
import { DEFAULT_TARIFF_RON_PER_KWH } from '@/lib/pv-constants';
import { useSegment } from '@/components/segment/SegmentProvider';
import SponsorBanner from '@/components/sponsor/SponsorBanner';
import LeadPhotoUpload, { uploadLeadPhoto } from './LeadPhotoUpload';
import { cvbEstimate } from '@/lib/cvb-score';
import { CvbScoreBox } from '@/components/cvb/CvbScore';
import LeadPhotoPicker, { type PickedPhoto, releasePhotos } from './LeadPhotoPicker';
import LocalitateInput from './LocalitateInput';
import ChoiceField from './ChoiceField';
import { useEmailTypo } from '@/lib/useEmailTypo';
import AsistentCerere from '@/components/asistent/AsistentCerere';
import LeadDetailsChecklist from '@/components/cont/LeadDetailsChecklist';
import { ASISTENT_TIPURI } from '@/lib/asistent-shared';
import { trackEvent } from '@/lib/analytics';
import { dataIntrareLabel, lunaOptions } from '@/lib/programare-shared';
import { getAttribution } from '@/lib/attribution';
import {
  COMMERCIAL_PROJECT_TYPES,
  RESIDENTIAL_PROJECT_TYPES,
  segmentForProjectType,
} from '@/lib/project-types';

/** O firmă din director, strict cât îi trebuie formularului ca s-o dea la ales. */
export interface FirmPick {
  slug: string;
  name: string;
  city: string;
  county: string;
  /** Județele declarate ca acoperite, pe lângă cel al sediului. */
  coverage: string[];
}

interface LeadFormProps {
  /** Lista din director, dată de pagina server. Fără ea, blocul de firme lipsește. */
  firms?: FirmPick[];
  /** Slug-ul firmei de pe a cărei pagină a pornit cererea (`/cere-oferta?company=`). */
  preselectedSlug?: string;
  sourcePage?: string;
}

const PHOTO_INBOX = 'contact@instalatori-fotovoltaice.ro';

/**
 * Atribuirea: de pe ce pagină a pornit cererea. Butoanele „Cere ofertă" duc pe
 * /cere-oferta?sursa=<slug>, iar valoarea ajunge în coloana K din Sheet, aceeași
 * pe care înainte o umplea mereu literalul „cere-oferta". Până acum nu se putea
 * spune care ghid produce cereri; de aici încolo se poate.
 *
 * Citim direct din window, nu cu useSearchParams: hook-ul ar cere o graniță
 * Suspense pe o pagină altfel statică. Toate apelurile sunt din handlere, deci
 * rulează după hidratare și nu există risc de nepotrivire la randarea pe server.
 */
function resolveSource(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const raw = new URLSearchParams(window.location.search).get('sursa');
  const clean = raw?.trim().replace(/[^a-z0-9\-_/]/gi, '').slice(0, 80);
  return clean || fallback;
}

// Șapte pași scurți, iar cererea pleacă la al șaptelea. Ordinea nu e cea clasică
// („contactul la final"): datele de contact stau al treilea, înaintea detaliilor
// tehnice, ca omul să fi trecut deja de partea grea când ajunge la ele.
//
// Zona cere județul și localitatea, atât. Adresa exactă a fost obligatorie aici
// între 12 nov și 12 dec 2026 și a ieșit: trecerea pasului căzuse de la 84% la
// 66%, iar firmele deschideau harta foarte rar. Se poate adăuga din contul cererii.
//
// Din 12 dec 2026 vechiul pas „Detalii" (nouă liste una sub alta și acordul GDPR
// la capăt, ascuns sub butonul sticky) e împărțit în trei ecrane: lucrarea, când
// și cu ce bani, curentul electric. Fiecare întrebare are ieșire onestă („nu știu").
//
// Ultimul pas: pozele (opționale), acordul și trimiterea. Până pe 12 dec 2026
// pasul pozelor nu s-a văzut niciodată: „Continuă" și „Trimite" erau același
// <button> pentru React, care devenea type="submit" în timpul click-ului, deci
// cererea pleca singură (0 din 152 de cereri cu poze). De aceea butoanele au
// `key` diferite și handleSubmit ignoră o trimitere venită imediat după schimbarea
// pasului. Nu le scoate.
//
// Ecranul `extra` vine DUPĂ ce cererea a plecat: ce vrea să rezolve, apoi,
// opțional, consumul, suprafața și un mesaj. Nu se numără în bara de progres.
const STEPS = [
  { id: 'proiect', label: 'Proiectul' },
  { id: 'zona', label: 'Zona' },
  { id: 'contact', label: 'Datele de contact' },
  { id: 'lucrare', label: 'Lucrarea' },
  { id: 'plan', label: 'Termen și buget' },
  { id: 'detalii', label: 'Curentul electric' },
  { id: 'poze', label: 'Poze și trimitere' },
  { id: 'extra', label: 'Obiectiv' },
] as const;

// Cererea se trimite la „poze"; „extra" e ecran post-trimitere, nu pas de
// formular — navigarea (goNext) nu poate ajunge la el. Atenție la Umami: până
// pe 11 nov 2026 `detalii` era pasul de trimitere; de atunci trimiterea e
// `poze`, iar `lead_form_submitted` rămâne măsura comparabilă în timp.
const SUBMIT_STEP = STEPS.findIndex((s) => s.id === 'poze');
/** Câți pași vede omul până la trimitere. */
const FORM_STEPS = SUBMIT_STEP + 1;

/** Pe ce pas stă fiecare câmp: serverul poate refuza unul de pe un pas trecut. */
const FIELD_STEP: Record<string, (typeof STEPS)[number]['id']> = {
  tipProiect: 'proiect',
  judet: 'zona',
  localitate: 'zona',
  numeCompanie: 'contact',
  numeContact: 'contact',
  telefon: 'contact',
  email: 'contact',
  tipLucrare: 'lucrare',
  tipAcoperis: 'lucrare',
  putere: 'lucrare',
  invertorTip: 'lucrare',
  termen: 'plan',
  lunaMontaj: 'plan',
  finantare: 'plan',
  dependentaFinantare: 'plan',
  buget: 'plan',
  bransament: 'detalii',
  fazare: 'detalii',
  gdpr: 'poze',
};

// Ce scrie sub câmpul gol. Bula browserului nu apare pe Chrome de pe iPhone, deci
// omul vedea doar că butonul nu face nimic.
const MISSING: Record<string, string> = {
  judet: 'Alegeți județul în care se face montajul.',
  localitate: 'Scrieți localitatea în care se face montajul.',
  numeCompanie: 'Scrieți numele firmei.',
  numeContact: 'Scrieți numele, ca instalatorul să știe pe cine sună.',
  telefon: 'Scrieți numărul de telefon la care vă sună instalatorii.',
  email: 'Scrieți adresa de email.',
  tipLucrare: 'Alegeți ce lucrare vă trebuie.',
  tipAcoperis: 'Alegeți tipul de acoperiș.',
  putere: 'Scrieți puterea în kW sau bifați că nu o știți.',
  invertorTip: 'Alegeți ce invertor aveți. „Nu știu” e un răspuns bun.',
  termen: 'Alegeți cât de repede vreți instalarea.',
  lunaMontaj: 'Alegeți luna montajului. O puteți schimba oricând din email.',
  finantare: 'Alegeți cum plătiți investiția.',
  dependentaFinantare: 'Alegeți un răspuns.',
  buget: 'Alegeți un buget. „Nu știu încă” e un răspuns bun.',
  bransament: 'Alegeți dacă există branșament. „Nu știu” e un răspuns bun.',
  fazare: 'Alegeți tipul de alimentare. „Nu știu” e un răspuns bun.',
  gdpr: 'Bifați acordul, altfel nu putem trimite cererea instalatorilor.',
};

/** Mesajul pentru un câmp care n-a trecut validarea. */
function errorText(el: HTMLInputElement): string {
  // Telefonul își pune singur greșeala (checkPhoneInput).
  if (el.validity.customError) return el.validationMessage;
  if (el.validity.valueMissing) return MISSING[el.name] ?? 'Completați acest câmp.';
  if (el.name === 'email') return 'Adresa de email nu e completă. Exemplu: nume@gmail.com';
  if (el.type === 'number') return 'Scrieți doar cifre, de exemplu 5.';
  return el.validationMessage || 'Verificați acest câmp.';
}

// Câmpurile care deschid tastatura pe telefon.
const opensKeyboard = (el: EventTarget | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement &&
    el.tabIndex !== -1 &&
    ['text', 'email', 'tel', 'number', 'search', 'url'].includes(el.type));

/**
 * Ce urmează după câmpul în care scrie omul: următorul câmp de scris sau prima
 * alegere obligatorie rămasă fără răspuns (listă, butoane). `null` la capăt.
 */
function nextField(root: HTMLElement, from: Element): HTMLElement | null {
  const fields = [...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[name], textarea[name]')];
  const after = fields.slice(fields.findIndex((f) => f === from) + 1);
  return after.find((f) => !f.disabled && (opensKeyboard(f) || !f.checkValidity())) ?? null;
}

// Câte un eveniment cu nume propriu pe pas (4 dec 2026). `lead_step_poze` pleacă
// doar după ce serverul a salvat cererea, deci e egal cu `lead_form_submitted`;
// `lead_step_extra` doar când obiectivul de după trimitere s-a salvat.
const STEP_EVENTS = {
  proiect: 'lead_step_proiect',
  zona: 'lead_step_zona',
  contact: 'lead_step_contact',
  lucrare: 'lead_step_lucrare',
  plan: 'lead_step_plan',
  detalii: 'lead_step_detalii',
  poze: 'lead_step_poze',
  extra: 'lead_step_extra',
} as const;
const EXTRA_STEP = STEPS.findIndex((s) => s.id === 'extra');

// Înălțimea antetului sticky al site-ului (h-16) și a barei de progres de sub el.
const HEADER_H = 64;
const STICKY_TOP = HEADER_H + 72;

// Duce câmpul greșit în partea de sus a ecranului, sub bara de progres, cu
// eticheta și mesajul la vedere. `scrollTo` cu poziție calculată și `instant`, nu
// scrollIntoView: acela are propriile capricii pe iOS, iar globals.css setează
// scroll-behavior: smooth. Focusul merge doar pe câmpurile de scris; la liste și
// la alegeri ar deschide ceva peste mesajul pe care omul trebuie să-l citească.
function showField(el: unknown) {
  if (!(el instanceof HTMLElement)) return;
  const box = el.closest('[data-camp]') ?? el;
  window.scrollTo({
    top: Math.max(window.scrollY + box.getBoundingClientRect().top - STICKY_TOP - 12, 0),
    behavior: 'instant',
  });
  if (opensKeyboard(el)) el.focus({ preventScroll: true });
}

// Detaliile din state-ul `details`, trimise în corpul cererii. `consumLunar` se
// completează însă abia la pasul 6, după trimitere: la POST pleacă gol și
// ajunge în Sheet prin /api/leads/enrich, ca restul detaliilor târzii.
const STEP4_KEYS = [
  'tipLucrare',
  'capacitateBaterie',
  'tipAcoperis',
  'putere',
  'consumLunar',
  'termen',
  // Doar la „Peste 3 luni” (16 dec 2026): luna montajului, „AAAA-LL”.
  'lunaMontaj',
  'finantare',
  // Doar la finanțarea prin program (16 nov 2026), imediat sub ea.
  'dependentaFinantare',
  'buget',
  'bransament',
  'fazare',
  // Doar la „doar baterie” și extindere (19 nov 2026): invertorul existent.
  'invertorTip',
  'invertorModel',
] as const;

// Detaliile secundare, opționale, pe pasul pozelor. Din 11 nov 2026 pleacă în
// corpul cererii (saveLeadToSheet are coloanele lor), nu prin /api/leads/enrich.
// Alimentarea electrică a stat aici până pe 13 nov 2026, apoi a urcat la pasul 4.
const PANEL_KEYS = ['suprafata', 'stocare', 'wallbox'] as const;

type Step4Key = (typeof STEP4_KEYS)[number];
type PanelKey = (typeof PANEL_KEYS)[number];

// `putere` și `consumLunar` cer o cifră, nu o opțiune dintr-o listă, deci n-au
// cum să aibă un „Nu știu" printre valori ca dropdown-urile. Bifa o ține local:
// în Sheet tot celulă goală se scrie, fiindcă „nu știu" înseamnă lipsa cifrei,
// nu un text în coloană.
type UnknownKey = 'putere' | 'consumLunar' | 'capacitateBaterie';

const EMPTY_STEP4 = Object.fromEntries(STEP4_KEYS.map((k) => [k, ''])) as Record<Step4Key, string>;
const EMPTY_PANEL = Object.fromEntries(PANEL_KEYS.map((k) => [k, ''])) as Record<PanelKey, string>;

type Option = { value: string; label: string };

const opts = (list: readonly { value: string; label: string }[]): Option[] =>
  list.map((o) => ({ value: o.value, label: o.label }));

/**
 * Bara de pași. Pe telefon rămâne lipită sub antet (`top-16` = înălțimea lui), ca
 * omul să vadă mereu unde e și cum se întoarce. Marginile negative o întind până
 * la rama cardului (p-5 pe /despre, p-6 pe /cere-oferta).
 */
function StepBar({ step, onBack, title }: { step: number; onBack?: () => void; title?: string }) {
  return (
    <div className="mb-5 max-md:sticky max-md:top-16 max-md:z-20 max-md:-mx-5 max-md:mb-4 max-md:border-b max-md:border-gray-100 max-md:bg-white max-md:px-5 max-md:pb-3 max-md:pt-2 max-md:first:-mt-5 max-md:first:rounded-t-xl">
      <div className="mb-2 flex min-h-[32px] items-center gap-2 text-sm">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Înapoi la pasul anterior"
            className="-ml-2 flex h-8 items-center gap-1 rounded-lg px-2 font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m12 4-6 6 6 6" />
            </svg>
            Înapoi
          </button>
        )}
        <span className="min-w-0 flex-1 truncate font-semibold text-gray-900">{title ?? STEPS[step].label}</span>
        {!title && (
          <span className="shrink-0 text-xs tabular-nums text-gray-500">
            Pasul {step + 1} din {FORM_STEPS}
          </span>
        )}
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: FORM_STEPS }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i <= step ? 'bg-primary' : 'bg-gray-200'}`}
          />
        ))}
      </div>
    </div>
  );
}

/** Câmp liber cu bifă „Nu știu": listele au opțiunea în ele, cifrele n-o au. */
function NumberWithUnknown({
  name,
  label,
  placeholder,
  value,
  unknown,
  onChange,
  onToggle,
  unknownLabel,
  required = false,
  error,
}: {
  name: UnknownKey;
  label: string;
  placeholder: string;
  value: string;
  unknown: boolean;
  onChange: (key: string, value: string) => void;
  onToggle: (key: UnknownKey) => void;
  unknownLabel: string;
  /** Cere o cifră SAU bifa. Bifa dezactivează inputul, deci iese din validare. */
  required?: boolean;
  error?: string;
}) {
  return (
    <div>
      <Input
        error={error}
        label={label}
        name={name}
        type="number"
        inputMode="numeric"
        placeholder={placeholder}
        value={value}
        disabled={unknown}
        required={required && !unknown}
        onChange={(e) => onChange(name, e.target.value)}
      />
      <label className="mt-1 flex min-h-[40px] items-center gap-2.5 text-sm text-gray-700 cursor-pointer">
        <input
          type="checkbox"
          checked={unknown}
          onChange={() => onToggle(name)}
          className="h-5 w-5 shrink-0 rounded border-gray-300 text-primary focus:ring-primary"
        />
        {unknownLabel}
      </label>
    </div>
  );
}

export type ConsumUnit = 'lei' | 'kWh';

// Pragurile de „sigur asta e cifra?", în kWh pe lună. Din 53 de consumuri
// trimise cu unitate aleasă (25 aug – 17 sept 2026), cel mai mic credibil a
// fost 80 kWh, iar două au fost sub prag: „8 kWh" și „50 lei". Sus, cel mai
// mare rezidențial a fost 1.180 kWh; peste 3.000 e mai degrabă totalul pe an.
// Comercialul nu are plafon: acolo au venit și 12.000 kWh pe lună, reale.
const CONSUM_MIN_KWH = 50;
const CONSUM_MAX_KWH_REZIDENTIAL = 3000;

/**
 * Întrebarea de pus când cifra nu pare a unei luni întregi, sau null. Nu e o
 * eroare: casa nouă, nelocuită încă, chiar consumă 8 kWh. De aceea a doua
 * apăsare pe „Salvează" trimite cifra neschimbată.
 */
function consumDubios(valoare: string, unit: ConsumUnit, rezidential: boolean): string | null {
  const n = Number(valoare.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const kwh = unit === 'kWh' ? n : n / DEFAULT_TARIFF_RON_PER_KWH;
  const scris = `${valoare} ${unit}`;
  if (kwh < CONSUM_MIN_KWH) {
    return `Ați scris ${scris} pe lună. Cifra nu pare corectă, vă rugăm să verificați pe factură. Dacă e corectă, apăsați din nou pe „Salvează și încheie”.`;
  }
  if (rezidential && kwh > CONSUM_MAX_KWH_REZIDENTIAL) {
    return `Ați scris ${scris} pe lună. Cifra nu pare corectă, vă rugăm să verificați pe factură: poate e consumul pe tot anul. Dacă e corectă, apăsați din nou pe „Salvează și încheie”.`;
  }
  return null;
}

/**
 * Consumul lunar: cifră plus unitatea aleasă explicit, nu text liber. Până pe
 * 25 aug 2026 câmpul era liber, iar în Sheet ajungeau alături „300kw", „500 lei
 * lunar", „170kwh" și „30" — firma care citea cardul nu putea spune dacă e lunar
 * sau anual, în kWh sau în lei, deci nu putea folosi cifra la nimic.
 *
 * Cu unitatea știută, consumul devine singurul reper de dimensionare pe cererile
 * unde omul bifează „nu știu" la putere (57% dintre cele intrate după 18 aug
 * 2026), fiindcă din el iese puterea orientativă de pe cardul din /cereri.
 */
function ConsumField({
  valoare,
  unit,
  unknown,
  onValoare,
  onUnit,
  onToggle,
  avertisment,
}: {
  /** Întrebarea de confirmare la o cifră neverosimilă; vezi `consumDubios`. */
  avertisment?: string | null;
  valoare: string;
  unit: ConsumUnit;
  unknown: boolean;
  onValoare: (value: string) => void;
  onUnit: (unit: ConsumUnit) => void;
  onToggle: () => void;
}) {
  // kWh primul și implicit, ca în widgetul de baterii de pe prima pagină: e
  // cifra exactă de pe factură, în timp ce leii trec printr-o ipoteză de tarif.
  const units: { value: ConsumUnit; label: string; placeholder: string; hint: string }[] = [
    { value: 'kWh', label: 'kWh / lună', placeholder: 'ex: 190', hint: 'Cifra de pe factură.' },
    { value: 'lei', label: 'lei / lună', placeholder: 'ex: 250', hint: 'Convertim la 1,30 lei/kWh.' },
  ];
  const active = units.find((u) => u.value === unit) ?? units[0];

  return (
    <div>
      <label htmlFor="consumLunar" className="block text-sm font-medium text-gray-700 mb-1">
        Consum lunar mediu
      </label>
      <div className="flex gap-2">
        <input
          id="consumLunar"
          name="consumLunar"
          type="number"
          inputMode="numeric"
          min="0"
          placeholder={active.placeholder}
          value={valoare}
          disabled={unknown}
          onChange={(e) => onValoare(e.target.value)}
          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:border-primary focus:ring-1 focus:ring-primary outline-none transition-colors disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed"
        />
        <div className="flex shrink-0 rounded-lg border border-gray-300 overflow-hidden">
          {units.map((u) => (
            <button
              key={u.value}
              type="button"
              disabled={unknown}
              aria-pressed={u.value === unit}
              onClick={() => onUnit(u.value)}
              className={`px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-gray-300 ${
                u.value === unit
                  ? 'bg-primary text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {u.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">{active.hint}</p>
      {avertisment && (
        <p role="alert" className="mt-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
          {avertisment}
        </p>
      )}
      <label className="mt-1 flex min-h-[40px] items-center gap-2.5 text-sm text-gray-700 cursor-pointer">
        <input
          type="checkbox"
          checked={unknown}
          onChange={onToggle}
          className="h-5 w-5 shrink-0 rounded border-gray-300 text-primary focus:ring-primary"
        />
        Nu știu, nu am factura la îndemână
      </label>
    </div>
  );
}

/**
 * Firmele pe care clientul le vrea cu numele, până la MAX_REQUESTED_FIRMS.
 * Există pentru că pe 21 aug 2026 un client din Sibiu a trimis trei cereri
 * identice, câte una de pe pagina fiecărei firme: singura cale de a cere trei
 * firme era să apese de trei ori. Opțional și strâns implicit, ca să nu lungească
 * pasul; se deschide la cerere sau când cererea a pornit de pe pagina unei firme.
 */
function FirmPicker({
  firms,
  judet,
  selected,
  onToggle,
}: {
  firms: FirmPick[];
  judet: string;
  selected: string[];
  onToggle: (slug: string) => void;
}) {
  const [open, setOpen] = useState(selected.length > 0);
  const [showAll, setShowAll] = useState(false);

  const j = judet.trim();
  const inCounty = j ? firms.filter((f) => f.county === j || f.coverage.includes(j)) : [];
  // Sediul în județ primele, apoi alfabetic: firma locală e alegerea cea mai probabilă.
  inCounty.sort(
    (a, b) => Number(b.county === j) - Number(a.county === j) || a.name.localeCompare(b.name, 'ro'),
  );
  // Ce e deja bifat rămâne la vedere chiar dacă nu acoperă județul ales: cererea
  // a pornit de pe pagina firmei, iar omul a ales apoi alt județ. Debifează el.
  const pinned = firms.filter((f) => selected.includes(f.slug) && !inCounty.includes(f));
  const candidates = [...pinned, ...inCounty];
  if (candidates.length === 0) return null;

  const LIMIT = 8;
  const shown = showAll ? candidates : candidates.slice(0, LIMIT);
  const full = selected.length >= MAX_REQUESTED_FIRMS;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-medium text-primary-dark hover:underline"
      >
        + Vreau oferte de la anumite firme (opțional)
      </button>
    );
  }

  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700">
        Firme anume <span className="text-gray-400">(opțional)</span>
      </legend>
      <p className="mt-1 text-xs text-gray-500">
        Alegeți până la {MAX_REQUESTED_FIRMS}. Cererea ajunge oricum și la alți instalatori care
        acoperă județul.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {shown.map((f) => {
          const on = selected.includes(f.slug);
          const blocked = !on && full;
          return (
            <button
              key={f.slug}
              type="button"
              aria-pressed={on}
              disabled={blocked}
              onClick={() => onToggle(f.slug)}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                on
                  ? 'border-primary bg-primary/10 font-semibold text-secondary-dark'
                  : blocked
                    ? 'border-border bg-gray-50 text-gray-400 cursor-not-allowed'
                    : 'border-border bg-white text-gray-700 hover:border-primary/40'
              }`}
            >
              {on && <span aria-hidden="true">✓ </span>}
              {f.name}
              <span className={on ? 'text-secondary-dark/60' : 'text-gray-400'}> · {f.city}</span>
            </button>
          );
        })}
      </div>
      {candidates.length > LIMIT && !showAll && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-2 text-xs text-gray-500 hover:text-gray-900"
        >
          Arată toate ({candidates.length})
        </button>
      )}
      <p className="mt-1.5 text-[11px] text-gray-400">
        {selected.length} din {MAX_REQUESTED_FIRMS} alese{full ? ', maximul' : ''}
      </p>
    </fieldset>
  );
}

export default function LeadForm({ firms = [], preselectedSlug, sourcePage = 'cere-oferta' }: LeadFormProps) {
  // Rezolvată la fiecare folosire, nu memoizată: toate apelurile vin din handlere.
  const src = () => resolveSource(sourcePage);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [leadRef, setLeadRef] = useState<string | null>(null);
  // Tokenul de încărcare a pozelor, emis odată cu cererea. Vezi lib/lead-photos.
  const [photoToken, setPhotoToken] = useState<string>('');
  // Pagina cererii din contul clientului (23 oct 2026). Vine de la /api/leads doar
  // după pornirea contului; până atunci butonul nu apare.
  const [contUrl, setContUrl] = useState<string | null>(null);
  // Doar cu emailurile pornite promitem că linkul vine și pe email.
  const [contEmail, setContEmail] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  /** Ecranele de după trimitere: acolo nu mai există formular. */
  const doneRef = useRef<HTMLDivElement>(null);
  // Un pas care se demontează și-ar pierde valorile din FormData, deci câmpurile
  // sunt controlate și corpul cererii se construiește din state, nu din formular.
  const [values, setValues] = useState({
    tipProiect: '',
    judet: '',
    localitate: '',
    numeCompanie: '',
    numeContact: '',
    telefon: '',
    email: '',
    mesaj: '',
  });
  const [details, setDetails] = useState<Record<Step4Key, string>>(EMPTY_STEP4);
  // Lunile de montaj la „Peste 3 luni”, de la +3 luni (lib/programare-shared).
  const lunaChoices = useMemo(() => lunaOptions(), []);
  // Slug-urile firmelor cerute cu numele; serverul le traduce în nume din director.
  const [firme, setFirme] = useState<string[]>(() =>
    preselectedSlug && firms.some((f) => f.slug === preselectedSlug) ? [preselectedSlug] : [],
  );
  const [gdpr, setGdpr] = useState(false);
  // Mesajele de sub câmpuri, pe nume de câmp. Se pun la „Continuă" și dispar pe
  // rând, când omul completează câmpul.
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Câmpul de arătat după ce pasul lui apare pe ecran (refuz de la server).
  const pendingFieldRef = useRef('');
  // Cât omul scrie, butonul nu mai stă lipit jos: peste tastatură rămâneau doar
  // câteva rânduri de ecran, iar butonul le acoperea.
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stepChangedAt = useRef(0);
  // Pozele alese la pasul 5; urcă după ce cererea e salvată.
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [uploadNote, setUploadNote] = useState('');
  const [photoFailures, setPhotoFailures] = useState(0);
  const [extra, setExtra] = useState<Record<PanelKey, string>>(EMPTY_PANEL);
  const [unknown, setUnknown] = useState<Record<UnknownKey, boolean>>({
    putere: false,
    consumLunar: false,
    capacitateBaterie: false,
  });
  // `details.consumLunar` ține doar cifra; unitatea stă separat și se lipește de
  // ea la salvare, ca în coloana U să intre „250 lei" sau „190 kWh", nu un număr
  // gol pe care nimeni nu-l poate interpreta.
  const [consumUnit, setConsumUnit] = useState<ConsumUnit>('kWh');
  // Pasul 6 e post-trimitere: cererea există deja în Sheet, ecranul doar mai
  // strânge consumul și mesajul. `extraDone` desparte pasul 6 de confirmare.
  const [extraDone, setExtraDone] = useState(false);
  // Două ecrane scurte: întâi obiectivul, apoi detaliile opționale.
  const [extraPage, setExtraPage] = useState<'obiectiv' | 'optionale'>('obiectiv');
  const [extraStatus, setExtraStatus] = useState<'idle' | 'saving'>('idle');
  // „Ce vă lipsește ca să mergeți mai departe?", doar la „mă informez" (14 sept
  // 2026). Decide emailul de întâmpinare al platformei și ce vede firma pe card.
  const [blocaj, setBlocaj] = useState('');
  const [blocajDetalii, setBlocajDetalii] = useState('');
  // „Ce vreți să rezolvați?" (17 sept 2026), obligatoriu pe pasul 6: firma vede
  // din start ce așteaptă omul. `scopError` apare doar după un „Salvează" gol.
  const [scop, setScop] = useState<string[]>([]);
  const [scopDetalii, setScopDetalii] = useState('');
  const [scopError, setScopError] = useState(false);
  const scopRef = useRef<HTMLFieldSetElement>(null);
  // Consumul pentru care omul a văzut deja întrebarea de confirmare. Ținem
  // valoarea, nu un boolean: dacă schimbă cifra cu alta la fel de ciudată,
  // întrebarea se pune din nou.
  const [consumIntrebat, setConsumIntrebat] = useState('');
  const startedRef = useRef(false);
  // `lead_contact_started` pleacă o singură dată pe formular (4 dec 2026).
  const contactStartedRef = useRef(false);

  const counties = getCounties();
  const { segment, setSegment } = useSegment();
  const isRezidential = segment === 'rezidential';
  const roofTypes = isRezidential ? ROOF_TYPES_REZIDENTIAL : ROOF_TYPES_COMERCIAL;
  const retrofit = isRetrofit(details.tipLucrare);
  // Invertorul existent: la retrofit și la „Baterii prin AFM” (cereInvertor).
  const intrebInvertor = cereInvertor(details.tipLucrare, details.finantare);
  const financingTypes = isRezidential ? FINANCING_REZIDENTIAL : FINANCING_COMERCIAL;
  const budgetBands = isRezidential ? BUDGET_REZIDENTIAL : BUDGET_COMERCIAL;

  const emailTypo = useEmailTypo(values.email, 'cerere');

  function set<K extends keyof typeof values>(key: K, value: string) {
    markStarted();
    clearError(key);
    setValues((v) => ({ ...v, [key]: value }));
  }

  function clearError(key: string) {
    setErrors((e) => {
      if (!(key in e)) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  }

  function onFormFocus(e: React.FocusEvent) {
    if (!opensKeyboard(e.target)) return;
    clearTimeout(typingTimer.current);
    setTyping(true);
  }

  // Cu întârziere: o atingere pe „Continuă" scoate întâi focusul din câmp, iar
  // butonul ar sări de sub deget înainte de click.
  function onFormBlur() {
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      if (!opensKeyboard(document.activeElement)) setTyping(false);
    }, 350);
  }

  function setDetail(key: string, value: string) {
    markStarted();
    clearError(key);
    setDetails((d) => ({
      ...d,
      [key]: value,
      // Luna montajului există doar la „Peste 3 luni”.
      ...(key === 'termen' && value !== 'peste-3-luni' ? { lunaMontaj: '' } : {}),
      // Răspunsul la „Cât depinde proiectul de finanțare?” ține de programul
      // ales: dacă finanțarea se schimbă pe altceva, nu mai are sens.
      ...(key === 'finantare' && !isProgramFinancing(value) ? { dependentaFinantare: '' } : {}),
      // Invertorul existent: doar la retrofit și la „Baterii prin AFM”.
      ...((key === 'tipLucrare' && !cereInvertor(value, d.finantare)) ||
      (key === 'finantare' && !cereInvertor(d.tipLucrare, value))
        ? { invertorTip: '', invertorModel: '' }
        : {}),
    }));
  }

  function toggleFirm(slug: string) {
    markStarted();
    setFirme((list) => {
      if (list.includes(slug)) return list.filter((s) => s !== slug);
      return list.length < MAX_REQUESTED_FIRMS ? [...list, slug] : list;
    });
  }

  function toggleUnknown(key: UnknownKey) {
    setUnknown((u) => ({ ...u, [key]: !u[key] }));
    clearError(key);
    // Bifa golește câmpul: „nu știu" înseamnă celulă goală, nu text în Sheet.
    if (!unknown[key]) setDetail(key, '');
  }

  // O singură dată per încărcare: numitorul față de care se citesc pașii.
  function markStarted() {
    if (startedRef.current) return;
    startedRef.current = true;
    trackEvent('lead_form_started', { segment, source_page: src() });
  }

  function completeStep(index: number) {
    trackEvent('lead_step_completed', {
      step: index + 1,
      name: STEPS[index].id,
      segment,
      source_page: src(),
    });
    // Din 4 dec 2026, și un eveniment cu numele pasului: pâlnia Umami deosebește
    // pașii doar prin numele evenimentului, nu prin parametrul `name`, iar un
    // același eveniment pus de mai multe ori în pâlnie dă aceeași cifră peste
    // tot. `lead_step_completed` rămâne, pentru comparația cu istoricul.
    // Vezi docs/PALNIE_FORMULARE.md.
    const stepEvent = STEP_EVENTS[STEPS[index].id as keyof typeof STEP_EVENTS];
    if (stepEvent) trackEvent(stepEvent, { segment });
  }

  // Prima atingere a unui câmp de la pasul de contact: desparte „a văzut pasul
  // și a plecat” de „a început să scrie și s-a oprit”.
  function contactFocused(e: React.FocusEvent<HTMLDivElement>) {
    if (contactStartedRef.current) return;
    const field = (e.target as HTMLInputElement).name || (e.target as HTMLElement).id || 'altul';
    contactStartedRef.current = true;
    trackEvent('lead_contact_started', { field, segment });
  }

  // Validare eșuată, pe câmp: zero erori + abandon mare înseamnă că oamenii nu
  // se împotmolesc într-un câmp, ci pleacă la vederea pasului.
  function trackInvalid(el: Element | null | undefined, sursa: 'browser' | 'server' = 'browser') {
    const field =
      (el as HTMLInputElement | null)?.name || (el as HTMLElement | null)?.id || 'necunoscut';
    trackEvent('lead_step_error', { step: STEPS[step].id, field, sursa, segment });
  }

  // Enter (tasta din colț a tastaturii) duce la câmpul următor, iar din ultimul
  // apasă „Continuă” (Radu, 12 dec 2026). În mesajele lungi rămâne rând nou.
  function onEnter(e: React.KeyboardEvent<HTMLElement>, last: () => void) {
    const el = e.target;
    if (e.key !== 'Enter' || e.defaultPrevented || e.nativeEvent.isComposing) return;
    // Fără `name`: căutarea din liste, care are treaba ei.
    if (!(el instanceof HTMLInputElement) || !el.name || !opensKeyboard(el)) return;
    e.preventDefault();
    const next = nextField(e.currentTarget, el);
    if (!next) {
      last();
      return;
    }
    if (!opensKeyboard(next)) el.blur();
    showField(next);
  }

  // Și tasta spune ce face: „Următorul” sau „Continuă”, în limba telefonului. Se
  // reface la fiecare randare, pentru că răspunsurile schimbă ce urmează.
  useEffect(() => {
    const root = formRef.current ?? doneRef.current;
    root?.querySelectorAll<HTMLInputElement>('input[name]').forEach((f) => {
      if (!opensKeyboard(f)) return;
      const hint = nextField(root, f) ? 'next' : 'go';
      if (f.enterKeyHint !== hint) f.enterKeyHint = hint;
    });
  });

  // Pasul nou începe de sus, cu primul câmp imediat sub bara de progres. După
  // randare: la primul pas titlul paginii dispare și tot ce e sub el urcă.
  const scrollPending = useRef(false);
  useLayoutEffect(() => {
    if (!scrollPending.current) return;
    scrollPending.current = false;
    scrollToForm();
  }, [step]);

  function scrollToForm() {
    const el = formRef.current;
    if (!el) return;
    const bar = window.matchMedia('(max-width: 767px)').matches ? STICKY_TOP + 16 : STICKY_TOP;
    const top = el.getBoundingClientRect().top + window.scrollY - bar;
    window.scrollTo({ top: Math.max(top, 0), behavior: 'instant' });
  }

  function goToStep(next: number) {
    stepChangedAt.current = Date.now();
    setErrors({});
    scrollPending.current = true;
    setStep(next);
  }

  /** Pune mesajele pe toate câmpurile greșite de pe ecran și îl arată pe primul. */
  async function validateStep(form: HTMLFormElement): Promise<boolean> {
    // Telefonul are o verificare proprie (PhoneInput), pusă pe câmp ca validare
    // nativă, deci trece prin același checkValidity.
    await checkPhoneInput(form.elements.namedItem('telefon'));
    const invalid = [...form.querySelectorAll<HTMLInputElement>('input:invalid, textarea:invalid')];
    if (!invalid.length) return true;
    setErrors(Object.fromEntries(invalid.map((el) => [el.name, errorText(el)])));
    trackInvalid(invalid[0]);
    showField(invalid[0]);
    return false;
  }

  // Un refuz de la server poate fi pe un câmp de pe alt pas: mergem acolo, apoi
  // îl arătăm, după ce pasul lui e pe ecran.
  useEffect(() => {
    const name = pendingFieldRef.current;
    if (!name) return;
    pendingFieldRef.current = '';
    showField(formRef.current?.elements.namedItem(name));
  }, [step, errors]);

  async function goNext() {
    const form = formRef.current;
    // noValidate oprește bula nativă; regulile rămân cele de pe câmpuri. Doar
    // pasul curent e montat, deci se validează doar el.
    if (form && !(await validateStep(form))) return;
    if (STEPS[step].id === 'contact' && !(await emailTypo.ok())) return;
    completeStep(step);
    goToStep(Math.min(step + 1, SUBMIT_STEP));
  }

  function goBack() {
    trackEvent('lead_step_back', { step: step + 1, name: STEPS[step].id, segment });
    goToStep(Math.max(step - 1, 0));
  }

  function chooseProjectType(value: string) {
    markStarted();
    // Segmentul vine din tipul ales, nu dintr-un comutator separat: de el atârnă
    // tipurile de acoperiș, variantele de finanțare și potrivirea cu firmele.
    const tipSegment = segmentForProjectType(value);
    if (tipSegment && tipSegment !== segment) setSegment(tipSegment);
    setValues((v) => ({ ...v, tipProiect: value }));
    completeStep(0);
    goToStep(1);
  }

  // Preselecția din heroul homepage-ului: `/cere-oferta?tip=casa-individuala`.
  // Omul a răspuns deja la prima întrebare acolo, deci formularul se deschide la
  // pasul de zonă. Nu folosim `chooseProjectType`: aia derulează pagina, ceea ce
  // la montare ar smuci ecranul înainte ca omul să apuce să vadă unde a ajuns.
  //
  // `completeStep(0)` se trimite oricum: fără el, pașii din Umami s-ar citi ca și
  // cum toți cei veniți din hero ar fi sărit primul pas, iar pâlnia n-ar mai fi
  // comparabilă cu perioada dinaintea schimbării.
  //
  // Segmentul se aliniază la tip, nu invers. Un link cu `tip` rezidențial și un
  // cookie rămas pe comercial ar da tipuri de acoperiș și finanțări de hală.
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current) return;
    const tip = new URLSearchParams(window.location.search).get('tip');
    if (!tip) return;
    const tipSegment = segmentForProjectType(tip);
    if (!tipSegment) return;
    prefilledRef.current = true;
    if (tipSegment !== segment) setSegment(tipSegment);
    markStarted();
    setValues((v) => ({ ...v, tipProiect: tip }));
    completeStep(0);
    setStep(1);
    // Doar la montare: o schimbare ulterioară de segment vine de la om, iar
    // rescrierea tipului i-ar șterge alegerea din formular.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Enter într-un câmp de text trimite formularul nativ. Pe pașii intermediari
    // asta ar sări peste restul, deci îl tratăm ca pe „Continuă".
    if (step < SUBMIT_STEP) {
      goNext();
      return;
    }

    // A doua atingere a unui dublu-tap pe „Continuă" ar cădea pe „Trimite", care
    // apare în același loc: omul n-ar mai vedea pasul cu poze.
    if (Date.now() - stepChangedAt.current < 700) return;

    if (!(await validateStep(e.currentTarget))) return;

    setStatus('submitting');
    setUploadNote('');

    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          ...details,
          // Detaliile opționale de la pasul 5 (suprafață, baterie, stație);
          // goale dacă omul a sărit peste.
          ...extra,
          // Bifa nu ajunge în Sheet (acolo „nu știu" = celulă goală), dar
          // serverul are nevoie de ea ca să deosebească „n-a răspuns" de
          // „a răspuns că nu știe". Vezi validarea din /api/leads.
          putereNecunoscuta: unknown.putere ? 'on' : '',
          gdpr: gdpr ? 'on' : '',
          sourcePage: src(),
          // Canalul reținut la intrarea în sesiune, nu ce e în URL acum: la pasul
          // 4 al formularului parametrii de campanie au dispărut demult.
          ...getAttribution(),
          // Slug-uri, nu nume: numele se rezolvă pe server din director, ca în
          // Sheet să nu intre text liber din browser.
          firme,
          segment,
        }),
      });

      // Serverul numește câmpul lipsă și îl identifică prin `field`: scrollăm și
      // focusăm direct controlul, iar mesajul ajunge și în toast.
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (typeof err.field === 'string') {
          trackEvent('lead_step_error', {
            step: STEPS[step].id,
            field: err.field,
            sursa: 'server',
            segment,
          });
          const at = STEPS.findIndex((s) => s.id === FIELD_STEP[err.field]);
          if (at >= 0) {
            pendingFieldRef.current = err.field;
            setErrors({ [err.field]: typeof err.error === 'string' ? err.error : 'Verificați acest câmp.' });
            setStep(at);
          }
        }
        throw new Error(typeof err.error === 'string' ? err.error : 'Eroare la trimitere');
      }
      const json = await res.json().catch(() => ({}));

      completeStep(SUBMIT_STEP);
      trackEvent('lead_form_submitted', {
        project_type: values.tipProiect,
        county: values.judet,
        segment,
        source_page: src(),
        details_filled: STEP4_KEYS.filter((k) => details[k].trim()).length,
        firms_requested: firme.length,
      });
      trackEvent('lead_poze_pas', {
        actiune: photos.length ? 'cu_poze' : 'fara_poze',
        poze: photos.length,
        detalii: PANEL_KEYS.filter((k) => extra[k].trim()).length,
        segment,
      });

      const id = typeof json.id === 'string' ? json.id : null;
      const token = typeof json.photoToken === 'string' ? json.photoToken : '';
      setLeadRef(id);
      setPhotoToken(token);
      setContUrl(typeof json.contUrl === 'string' ? json.contUrl : null);
      setContEmail(json.contEmail === true);

      // De aici cererea e salvată: ce urmează (pozele) nu o mai poate
      // pierde. Un eșec lasă doar un card de reîncercare pe ecranul următor.
      if (id && token) {
        let failed = 0;
        for (let i = 0; i < photos.length; i++) {
          setUploadNote(
            `Cererea e înregistrată. Se încarcă pozele (${i + 1} din ${photos.length}), nu închideți pagina...`,
          );
          try {
            await uploadLeadPhoto(id, token, photos[i].file);
          } catch (err) {
            console.error('[lead] poza:', err);
            failed++;
          }
        }
        setPhotoFailures(failed);
        releasePhotos(photos);
      } else {
        // Fără token (răspuns vechi din cache, PORTAL_SECRET lipsă) nu avem cu
        // ce salva pozele; ecranul următor dă varianta pe email.
        setPhotoFailures(photos.length);
      }

      setUploadNote('');
      // Pasul 6 începe de sus, ca orice pas; scrollăm cât formularul mai există.
      scrollToForm();
      setStatus('success');
    } catch (err) {
      setStatus('error');
      setToast({
        message:
          err instanceof Error && err.message !== 'Eroare la trimitere'
            ? err.message
            : 'A apărut o eroare. Vă rugăm încercați din nou.',
        type: 'error',
      });
    }
  }

  function setExtraField(key: string, value: string) {
    markStarted();
    setExtra((x) => ({ ...x, [key]: value }) as Record<PanelKey, string>);
  }

  // Ce vine după trimitere se salvează pe cererea din Sheet. Un eșec nu blochează
  // nimic: omul merge mai departe, cererea lui există, iar un mesaj roșu aici l-ar
  // face să creadă că s-a pierdut tot.
  async function enrich(fields: Record<string, string>): Promise<boolean> {
    if (!leadRef) return false;
    setExtraStatus('saving');
    try {
      const res = await fetch('/api/leads/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: leadRef, ...fields }),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      setExtraStatus('idle');
    }
  }

  // Obiectivul se salvează imediat, nu la capătul ecranului al doilea: cine
  // închide pagina acolo nu-l mai pierde.
  async function saveGoal() {
    if (!scop.length) {
      setScopError(true);
      showField(scopRef.current);
      return;
    }
    const ok = await enrich({
      blocaj,
      blocajDetalii: blocaj === 'altceva' ? blocajDetalii.trim() : '',
      scop: scop.join('; '),
      scopDetalii: scop.includes('altceva') ? scopDetalii.trim() : '',
    });
    if (ok) {
      trackEvent('lead_scop', { scop: scop.join(','), segment });
      completeStep(EXTRA_STEP);
    }
    setExtraPage('optionale');
    scrollToDone();
  }

  async function saveOptional() {
    const consumValoare = unknown.consumLunar ? '' : details.consumLunar.trim();
    const consumLunar = consumValoare ? `${consumValoare} ${consumUnit}` : '';
    if (consumLunar && consumLunar !== consumIntrebat && consumDubios(consumValoare, consumUnit, isRezidential)) {
      setConsumIntrebat(consumLunar);
      showField(document.getElementById('consumLunar'));
      return;
    }
    const fields = { consumLunar, suprafata: extra.suprafata.trim(), mesaj: values.mesaj.trim() };
    const filled = Object.values(fields).filter(Boolean).length;
    if (filled && (await enrich(fields))) trackEvent('lead_enrich_submitted', { fields: filled, segment });
    finishExtra();
  }

  function finishExtra() {
    setExtraDone(true);
    scrollToDone();
  }

  // Ecranul următor începe sub antet, nu la titlul paginii „Cere oferte".
  function scrollToDone() {
    const el = doneRef.current;
    if (!el) return;
    window.scrollTo({
      top: Math.max(window.scrollY + el.getBoundingClientRect().top - HEADER_H - 16, 0),
      behavior: 'instant',
    });
  }

  // După trimitere: cererea a plecat, cine închide pagina aici nu mai pierde
  // nimic. „Ce vreți să rezolvați" e obligatoriu din 17 sept 2026; al doilea
  // ecran e opțional și se poate sări.
  if (status === 'success' && !extraDone) {
    const goal = extraPage === 'obiectiv';
    const chip = (on: boolean) =>
      `flex min-h-[46px] w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm leading-snug transition-colors ${
        on
          ? 'border-primary bg-primary/10 font-semibold text-gray-900 ring-1 ring-primary'
          : 'border-gray-300 bg-white text-gray-800 hover:border-primary/50 hover:bg-primary/5'
      }`;
    return (
      <div
        ref={doneRef}
        data-cerere-inceputa
        onKeyDown={goal ? undefined : (e) => onEnter(e, () => void saveOptional())}
      >
        <StepBar step={SUBMIT_STEP} title="Cererea a fost trimisă ✓" />

        {goal ? (
          <div className="space-y-6">
            <p className="text-sm leading-relaxed text-gray-600">
              Mai aveți o întrebare, ca firmele să vă facă o ofertă potrivită.
            </p>
            <fieldset ref={scopRef} data-camp="scop" tabIndex={-1} className="outline-none">
              <legend className="mb-1 block text-base font-semibold text-gray-900">
                Ce vreți să rezolvați? <span className="text-red-500">*</span>
              </legend>
              <p className="mb-2 text-xs text-gray-500">Puteți alege mai multe.</p>
              <div className="grid gap-2">
                {SCOP_OPTIONS.map((o) => {
                  const on = scop.includes(o.value);
                  return (
                    <button
                      key={o.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setScopError(false);
                        setScop((cur) => (on ? cur.filter((v) => v !== o.value) : [...cur, o.value]));
                      }}
                      className={chip(on)}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border-2 text-[11px] font-bold leading-none text-white ${
                          on ? 'border-primary bg-primary' : 'border-gray-300 bg-white'
                        }`}
                      >
                        {on && '✓'}
                      </span>
                      {o.label}
                    </button>
                  );
                })}
              </div>
              {scop.includes('independenta') && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 leading-relaxed">
                  {SCOP_INDEPENDENTA_HINT}
                </p>
              )}
              {scop.includes('altceva') && (
                <div className="mt-3">
                  <Input
                    label="Spuneți-ne pe scurt"
                    name="scopDetalii"
                    type="textarea"
                    placeholder="Ce ați vrea să obțineți de la sistem?"
                    value={scopDetalii}
                    onChange={(e) => setScopDetalii(e.target.value)}
                  />
                </div>
              )}
              {scopError && <FieldError>Alegeți cel puțin un răspuns.</FieldError>}
            </fieldset>

            {/* Doar cine a bifat „mă informez". Răspunsul e ce primește omul de la
                noi prin email, nu un câmp de formular oarecare. */}
            {isSeInformeaza(details.termen) && (
              <div>
                <ChoiceField
                  name="blocaj"
                  label="Ce vă lipsește ca să mergeți mai departe?"
                  options={BLOCAJ_OPTIONS}
                  value={blocaj}
                  onChange={(_, v) => setBlocaj(v)}
                  stacked
                  hint="Vă trimitem pe email exact ce vă lipsește, iar firmele știu să nu vă sune insistent."
                />
                {blocaj === 'altceva' && (
                  <div className="mt-3">
                    <Input
                      label="Spuneți-ne pe scurt"
                      name="blocajDetalii"
                      type="textarea"
                      placeholder="Ce v-ar ajuta să decideți?"
                      value={blocajDetalii}
                      onChange={(e) => setBlocajDetalii(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            <Button
              key="obiectiv"
              type="button"
              variant="primary"
              size="lg"
              disabled={extraStatus === 'saving'}
              onClick={() => void saveGoal()}
              className="w-full"
            >
              {extraStatus === 'saving' ? 'Se salvează...' : 'Continuă'}
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="text-base font-semibold text-gray-900">
                Câteva detalii în plus <span className="font-normal text-gray-500">(opțional)</span>
              </p>
              <p className="mt-1 text-sm leading-relaxed text-gray-600">
                Cu ele, firma vă pune mai puține întrebări la telefon.
              </p>
            </div>

            <div data-camp="consumLunar">
              <ConsumField
                valoare={details.consumLunar}
                unit={consumUnit}
                unknown={unknown.consumLunar}
                onValoare={(v) => setDetail('consumLunar', v)}
                onUnit={setConsumUnit}
                onToggle={() => toggleUnknown('consumLunar')}
                avertisment={
                  !unknown.consumLunar && consumIntrebat === `${details.consumLunar.trim()} ${consumUnit}`
                    ? consumDubios(details.consumLunar.trim(), consumUnit, isRezidential)
                    : null
                }
              />
            </div>

            <Input
              label={isRezidential ? 'Suprafață acoperiș (mp)' : 'Suprafață estimată (mp)'}
              name="suprafata"
              type="number"
              inputMode="numeric"
              placeholder={isRezidential ? 'ex: 60' : 'ex: 2000'}
              value={extra.suprafata}
              onChange={(e) => setExtraField('suprafata', e.target.value)}
            />

            <Input
              label="Mesaj pentru instalatori"
              name="mesaj"
              type="textarea"
              placeholder={
                isRezidential
                  ? 'ex: acoperiș în două ape, umbră după-amiaza'
                  : 'Descrieți pe scurt proiectul'
              }
              value={values.mesaj}
              onChange={(e) => set('mesaj', e.target.value)}
              hint="Fără telefon sau email în mesaj, le avem deja."
            />

            <div className="space-y-2">
              <Button
                key="optionale"
                type="button"
                variant="primary"
                size="lg"
                disabled={extraStatus === 'saving'}
                onClick={() => void saveOptional()}
                className="w-full"
              >
                {extraStatus === 'saving' ? 'Se salvează...' : 'Salvează și încheie'}
              </Button>
              <button
                type="button"
                onClick={finishExtra}
                className="min-h-[44px] w-full text-sm font-medium text-gray-600 hover:text-gray-900"
              >
                Sar peste
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Confirmarea. Pozele se cer înainte de trimitere; aici apar doar dacă lipsesc
  // sau dacă n-au urcat, ca reîncercare.
  if (status === 'success') {
    const subject = `Poze pentru cererea mea${leadRef ? ` (ref. ${leadRef})` : ''}`;
    const mailto = `mailto:${PHOTO_INBOX}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      'Atașez pozele cu acoperișul și cu tabloul electric.\n\n(Nu ștergeți referința din subiect, după ea legăm pozele de cererea dumneavoastră.)',
    )}`;

    const chosenFirms = firms.filter((f) => firme.includes(f.slug)).map((f) => f.name);
    // Punctajul estimativ Casa Verde Baterii (16 nov 2026), doar la cererile pe
    // AFM baterii cu capacitatea completată.
    const cvb = cvbEstimate(details);
    // Lista „Ca să primiți oferte potrivite”, din contul clientului, direct aici
    // (16 nov 2026). Doar când n-a pus poze și nu e deja pe ecran cardul de
    // reîncercare (poze care n-au urcat), ca să nu se dubleze.
    const showChecklist = Boolean(leadRef && photoToken) && photos.length === 0;

    return (
      <div ref={doneRef} data-cerere-inceputa className="space-y-6">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5">
          <h3 className="font-bold text-emerald-900">Cererea a fost trimisă ✓</h3>
          <p className="mt-1 text-sm text-emerald-800">
            {chosenFirms.length > 0 && (
              <>
                Am notat că doriți oferte de la {chosenFirms.join(', ')}.{' '}
              </>
            )}
            Am trimis-o firmelor de instalare din zona dumneavoastră. Cele care o preiau vă
            sună direct.
          </p>
        </div>

        {showChecklist && leadRef && (
          <LeadDetailsChecklist
            leadId={leadRef}
            token={photoToken}
            photoCount={photos.length}
            adresa=""
            coordonate=""
          />
        )}

        {/* Pozele care n-au urcat la trimitere (internet slab, fișier refuzat).
            Fără token (răspuns vechi din cache) rămâne varianta pe email. */}
        {photoFailures > 0 &&
          (leadRef && photoToken ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-amber-800">
                {photoFailures === 1
                  ? 'O poză n-a ajuns la noi. Încercați din nou:'
                  : `${photoFailures} poze n-au ajuns la noi. Încercați din nou:`}
              </p>
              <LeadPhotoUpload leadId={leadRef} token={photoToken} mailtoFallback={mailto} />
            </div>
          ) : (
            <p className="text-sm text-amber-800">
              Pozele n-au putut fi încărcate.{' '}
              <a href={mailto} className="underline">
                Trimiteți-le pe email
              </a>
              , le legăm noi de cerere.
            </p>
          ))}

        {/* Asistentul (pilot 12 nov 2026; din 18 nov pe toate lucrările). Cererea
            e deja trimisă; conversația doar o completează, deci nu poate pierde
            cereri. Ruta răspunde „neeligibil” dacă pilotul e oprit. */}
        {leadRef && photoToken && (ASISTENT_TIPURI as readonly string[]).includes(details.tipLucrare) && (
          <AsistentCerere leadId={leadRef} token={photoToken} sursa="confirmare" />
        )}

        {contUrl && <FollowRequestCTA contUrl={contUrl} contEmail={contEmail} leadId={leadRef} />}

        {/* Punctajul Casa Verde Baterii, compact și după ce mai are omul de
            făcut (poze, asistentul, contul): e un bonus, nu tema paginii. */}
        {cvb && <CvbScoreBox estimate={cvb} />}

        {/* Nimic promoțional nu stă lângă formular: pagina are o singură treabă,
            să producă cererea, iar un click pe altceva e o cerere pierdută. După
            trimitere situația se inversează, omul a convertit deja și așteaptă. */}
        <div className="max-w-sm">
          <SponsorBanner position="cere-oferta-confirmare" />
        </div>

        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <>
      {/* `key`: Safari pe iPhone nu redesenează bara lipită când i se schimbă doar
          textul; rămânea scris pasul dinainte. */}
      <StepBar key={step} step={step} onBack={step > 0 ? goBack : undefined} />

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onKeyDown={(e) => onEnter(e, () => void goNext())}
        data-cerere-inceputa={step > 0 || undefined}
        data-se-scrie={typing || undefined}
        onFocus={onFormFocus}
        onBlur={onFormBlur}
        noValidate
        className="space-y-4"
      >
        {step === 0 && (
          <div className="space-y-5">
            {/* Ambele segmente pe același ecran, din 10 septembrie 2026. Înainte
                lista depindea de un comutator Casă/Firmă din bara de sus, adică
                un om cu hală vedea patru feluri de locuință și trebuia să ghicească
                unde se schimbă. Alegerea de aici stabilește segmentul, iar
                comutatorul a dispărut din tot site-ul.

                Carduri, nu dropdown: un dropdown cere deschidere, scroll și
                selecție, un card cere un tap și trece singur mai departe. */}
            {[
              { titlu: 'Pentru casă', tipuri: RESIDENTIAL_PROJECT_TYPES.filter((t) => t.value !== 'altele') },
              { titlu: 'Pentru firmă', tipuri: COMMERCIAL_PROJECT_TYPES.filter((t) => t.value !== 'altele') },
            ].map((grup) => (
              <div key={grup.titlu}>
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-2">
                  {grup.titlu}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {grup.tipuri.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => chooseProjectType(t.value)}
                      className={`text-left rounded-lg border px-4 py-3 text-sm font-medium transition-all min-h-[52px] ${
                        values.tipProiect === t.value
                          ? 'border-primary bg-primary/5 text-primary-dark'
                          : 'border-gray-300 bg-white text-gray-900 hover:border-primary/50 hover:bg-primary/5'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {/* `altele` are aceeași valoare în ambele liste, deci nu poate spune
                singur ce segment e. Rămâne pe cel curent, iar restul întrebărilor
                sunt oricum comune. */}
            <button
              type="button"
              onClick={() => chooseProjectType('altele')}
              className={`w-full text-left rounded-lg border px-4 py-3 text-sm font-medium transition-all min-h-[52px] ${
                values.tipProiect === 'altele'
                  ? 'border-primary bg-primary/5 text-primary-dark'
                  : 'border-gray-300 bg-white text-gray-600 hover:border-primary/50 hover:bg-primary/5'
              }`}
            >
              Altceva
            </button>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <Select
              label="Județ"
              name="judet"
              options={counties.map((c) => ({ value: c, label: c }))}
              required
              value={values.judet}
              onValueChange={(v) => set('judet', v)}
              error={errors.judet}
            />
            <LocalitateInput
              judet={values.judet}
              value={values.localitate}
              onChange={(v) => set('localitate', v)}
              placeholder={isRezidential ? 'ex: Berceni' : 'ex: Ploiești'}
              error={errors.localitate}
            />
            {/* Aici, nu pe pasul de contact: lista depinde de județ, iar omul
                tocmai l-a ales. Lipsește cu totul când pagina nu dă lista
                (formularul de pe /despre). */}
            {firms.length > 0 && (
              <FirmPicker firms={firms} judet={values.judet} selected={firme} onToggle={toggleFirm} />
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4" onFocus={contactFocused}>
            {isRezidential ? (
              <Input
                label="Nume și prenume"
                name="numeContact"
                error={errors.numeContact}
                required
                autoComplete="name"
                placeholder="Ion Popescu"
                value={values.numeContact}
                onChange={(e) => set('numeContact', e.target.value)}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Nume companie"
                  name="numeCompanie"
                error={errors.numeCompanie}
                  required
                  autoComplete="organization"
                  placeholder="SC Firma SRL"
                  value={values.numeCompanie}
                  onChange={(e) => set('numeCompanie', e.target.value)}
                />
                <Input
                  label="Nume contact"
                  name="numeContact"
                error={errors.numeContact}
                  required
                  autoComplete="name"
                  placeholder="Ion Popescu"
                  value={values.numeContact}
                  onChange={(e) => set('numeContact', e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <PhoneInput
                label="Telefon"
                name="telefon"
                error={errors.telefon}
                required
                placeholder="0740 123 456"
                value={values.telefon}
                onChange={(e) => set('telefon', e.target.value)}
              />
              <Input
                label="Email"
                name="email"
                error={errors.email || emailTypo.message}
                type="email"
                required
                inputMode="email"
                autoComplete="email"
                placeholder={isRezidential ? 'nume@email.ro' : 'contact@firma.ro'}
                value={values.email}
                onChange={(e) => {
                  set('email', e.target.value);
                  emailTypo.clear();
                }}
                onBlur={emailTypo.onBlur}
              />
            </div>
          </div>
        )}

        {STEPS[step].id === 'lucrare' && (
          <div className="space-y-5" data-pas="lucrare">
            {/* Prima întrebare: schimbă înțelesul câmpului de putere de sub ea și,
                pe /cereri, tot ce ofertează firma. Vezi WORK_TYPES. */}
            <ChoiceField
              name="tipLucrare"
              label="Ce lucrare vă trebuie"
              options={WORK_TYPES}
              value={details.tipLucrare}
              onChange={setDetail}
              required
              stacked
              error={errors.tipLucrare}
            />

            <Select
              label="Tip acoperiș"
              name="tipAcoperis"
              options={opts(roofTypes)}
              required
              value={details.tipAcoperis}
              onValueChange={(v) => setDetail('tipAcoperis', v)}
              error={errors.tipAcoperis}
            />

            {/* La retrofit, întrebarea își schimbă înțelesul: nu mai e „ce
                putere vrei", ci „ce ai deja". Un prosumator care voia doar o
                baterie n-avea ce răspunde la prima și scria o cifră inventată. */}
            <NumberWithUnknown
              name="putere"
              label={retrofit ? 'Puterea sistemului pe care îl aveți (kW)' : 'Putere dorită (kW)'}
              placeholder={retrofit ? 'ex: 6' : isRezidential ? 'ex: 5' : 'ex: 200'}
              value={details.putere}
              unknown={unknown.putere}
              onChange={setDetail}
              onToggle={toggleUnknown}
              unknownLabel={
                retrofit ? 'Nu știu ce putere are' : 'Nu știu, aștept recomandarea instalatorului'
              }
              required
              error={errors.putere}
            />

            {/* Invertorul pe care îl are deja (19 nov 2026, cerut de
                Greenseiro): pe unul care nu e hibrid bateria cere alt
                invertor, deci schimbă mult prețul. Obligatoriu, cu „Nu știu”
                în listă, ca alimentarea. Marca și modelul rămân opționale. */}
            {intrebInvertor && (
              <>
                <ChoiceField
                  name="invertorTip"
                  label="Invertorul pe care îl aveți"
                  options={INVERTOR_OPTIONS}
                  value={details.invertorTip}
                  onChange={setDetail}
                  required
                  stacked
                  hint="Hibrid înseamnă că are intrare pentru baterie. Schimbă mult prețul ofertei."
                  error={errors.invertorTip}
                />
                <Input
                  label="Marca și modelul invertorului (opțional)"
                  name="invertorModel"
                  placeholder="ex: Huawei SUN2000-6KTL-L1"
                  value={details.invertorModel}
                  onChange={(e) => setDetail('invertorModel', e.target.value)}
                  hint="Scrie pe eticheta de pe lateralul invertorului sau în aplicația de monitorizare."
                />
              </>
            )}

            {/* Numai la „doar baterie". Are propriul câmp fiindcă e al doilea
                număr al cererii, iar până acum clientul îl scria în „Putere",
                singurul loc liber: un prosumator din București a trecut acolo
                15, adică bateria pe care o vrea, nu puterea panourilor. */}
            {details.tipLucrare === 'doar-baterie' && (
              <NumberWithUnknown
                name="capacitateBaterie"
                label="Ce capacitate de baterie vreți (kWh)"
                placeholder="ex: 15"
                value={details.capacitateBaterie}
                unknown={unknown.capacitateBaterie}
                onChange={setDetail}
                onToggle={toggleUnknown}
                unknownLabel="Nu știu, aștept recomandarea instalatorului"
              />
            )}
          </div>
        )}

        {/* Termenul și finanțarea sunt obligatorii din 18 aug 2026, bugetul din 16
            sept: sunt primele întrebări ale firmei la telefon și decid prețul.
            Toate au ieșire onestă, deci nu forțăm pe nimeni să inventeze. */}
        {STEPS[step].id === 'plan' && (
          <div className="space-y-6" data-pas="plan">
            <ChoiceField
              name="termen"
              label="Cât de repede vreți instalarea"
              options={TIMELINE_OPTIONS}
              value={details.termen}
              onChange={setDetail}
              required
              error={errors.termen}
            />
            {/* Luna montajului (16 dec 2026): cererile „peste 3 luni” stau în lista
                „Programate” și intră la firme cu o lună înainte, ca una nouă
                (lib/programare-shared). Firmele le ocoleau când stăteau în feed. */}
            {details.termen === 'peste-3-luni' && (
              <ChoiceField
                name="lunaMontaj"
                label="Din ce lună vreți montajul"
                options={lunaChoices}
                value={details.lunaMontaj}
                onChange={setDetail}
                required
                hint={
                  details.lunaMontaj
                    ? `Pe ${dataIntrareLabel(details.lunaMontaj)}, cererea intră la firmele din județ, ca să aveți o lună să alegeți firma. Luna se poate schimba oricând din email.`
                    : 'Cererea intră la firmele din județ cu o lună înainte, ca să aveți timp să alegeți firma. Luna se poate schimba oricând din email.'
                }
                error={errors.lunaMontaj}
              />
            )}
            <ChoiceField
              name="finantare"
              label="Cum finanțați investiția"
              options={financingTypes}
              value={details.finantare}
              onChange={setDetail}
              required
              stacked
              error={errors.finantare}
            />
            {/* „Cât depinde proiectul de finanțarea AFM?” (16 nov 2026, varianta A
                a lui Radu): firmele ocolesc cererile care așteaptă un program, dar
                o parte din oameni fac lucrarea oricum. */}
            {isProgramFinancing(details.finantare) && (
              <ChoiceField
                name="dependentaFinantare"
                label={dependentaQuestion(details.finantare)}
                options={DEPENDENTA_OPTIONS}
                value={details.dependentaFinantare}
                onChange={setDetail}
                required
                stacked
                error={errors.dependentaFinantare}
              />
            )}
            <ChoiceField
              name="buget"
              label="Buget orientativ"
              options={budgetBands}
              value={details.buget}
              onChange={setDetail}
              required
              hint="Firma alege componentele care intră în buget, de exemplu panourile și invertorul acum, bateria mai târziu."
              error={errors.buget}
            />
          </div>
        )}

        {STEPS[step].id === 'detalii' && (
          <div className="space-y-6" data-pas="detalii">
            {/* Cerut de instalatori pe 18 aug 2026: fără branșament nu se
                racordează nimic, iar ei aflau abia la fața locului. */}
            <ChoiceField
              name="bransament"
              label="Branșament electric la locul instalării"
              options={CONNECTION_OPTIONS}
              value={details.bransament}
              onChange={setDetail}
              required
              hint="Adică există deja contor și contract de energie pe adresa aceea."
              error={errors.bransament}
            />
            {/* Obligatorie din 13 nov 2026, cu „Nu știu” în listă: decide
                invertorul, deci e în prima ofertă. */}
            <ChoiceField
              name="fazare"
              label="Alimentare electrică"
              options={PHASE_TYPES}
              value={details.fazare}
              onChange={setDetail}
              required
              hint="Scrie pe contor sau pe siguranța generală."
              error={errors.fazare}
            />
            {/* La „doar baterie” răspunsul e deja în tipul lucrării. */}
            {details.tipLucrare !== 'doar-baterie' && (
              <ChoiceField
                name="stocare"
                label="Baterie de stocare (opțional)"
                options={STORAGE_OPTIONS}
                value={extra.stocare}
                onChange={setExtraField}
              />
            )}

            {/* Cu trei răspunsuri din 14 dec 2026, ca la baterie. Cât a fost bifă
                (3–14 dec), golul putea însemna și „nu”, și „n-am citit”, deci nu
                se putea număra câți vor stație. */}
            <ChoiceField
              name="wallbox"
              label="Stație de încărcare auto (opțional)"
              options={WALLBOX_OPTIONS}
              value={extra.wallbox}
              onChange={setExtraField}
              hint="Pentru mașină electrică sau hibrid plug-in."
            />
          </div>
        )}

        {/* Ultimul pas: pozele, opționale, și acordul, lângă butonul care trimite.
            Cât a stat la capătul pasului de detalii, sub butonul sticky, acordul
            nebifat a fost cea mai deasă greșeală de pe telefon. */}
        {step === SUBMIT_STEP && (
          <div className="space-y-5" data-pas="poze">
            <LeadPhotoPicker photos={photos} onChange={setPhotos} />

            <div data-camp="gdpr">
              <label
                htmlFor="gdpr"
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 ${
                  errors.gdpr ? 'border-red-500 bg-red-50/50' : gdpr ? 'border-primary bg-primary/5' : 'border-gray-300'
                }`}
              >
                <input
                  type="checkbox"
                  id="gdpr"
                  name="gdpr"
                  required
                  checked={gdpr}
                  onChange={(e) => {
                    clearError('gdpr');
                    setGdpr(e.target.checked);
                  }}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 text-primary focus:ring-primary"
                />
                <span className="text-xs text-gray-600 leading-relaxed">
                  Sunt de acord cu prelucrarea datelor personale conform{' '}
                  <a
                    href="/politica-confidentialitate"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-gray-900"
                  >
                    Politicii de Confidențialitate
                  </a>
                  . Datele vor fi transmise firmelor de instalare care acoperă zona mea și, dacă am
                  indicat că doresc finanțare, credit sau un program de sprijin ori că nu am decis
                  încă, unui partener de finanțare, pentru a mă contacta cu oferte. Dacă am indicat
                  fonduri proprii, cererea nu se transmite unui partener de finanțare. *
                </span>
              </label>
              {errors.gdpr && <FieldError>{errors.gdpr}</FieldError>}
            </div>
          </div>
        )}

        {/* Pe telefon butonul rămâne lipit de baza ecranului cât timp formularul
            e în viewport; gradientul maschează câmpurile care trec pe sub el.
            Marginile negative îl întind până la rama cardului părinte (p-5 pe
            /despre, p-6 aici).
            Pasul 0 n-are buton: cardurile avansează singure. */}
        {step > 0 && (
          <div
            className={`${typing ? '' : 'max-md:sticky max-md:bottom-0'} max-md:z-10 max-md:-mx-5 max-md:-mb-5 max-md:rounded-b-xl max-md:px-5 max-md:pt-3 max-md:pb-[max(1.25rem,env(safe-area-inset-bottom))] max-md:bg-linear-to-t from-white via-white/95 to-transparent`}
          >
            {step < SUBMIT_STEP ? (
              // `key` diferit de butonul de trimitere, vezi comentariul de la STEPS.
              <Button
                key="continua"
                type="button"
                variant="primary"
                size="lg"
                onClick={goNext}
                className="w-full max-md:shadow-lg max-md:shadow-gray-900/15"
              >
                Continuă
              </Button>
            ) : (
              <Button
                key="trimite"
                type="submit"
                variant={photos.length ? 'primary' : 'outline'}
                size="lg"
                disabled={status === 'submitting'}
                className={`w-full max-md:shadow-lg max-md:shadow-gray-900/15 ${photos.length ? '' : 'bg-white'}`}
              >
                {status === 'submitting'
                  ? 'Se trimite...'
                  : photos.length
                    ? `Trimite cererea cu ${photos.length === 1 ? 'poza' : `cele ${photos.length} poze`}`
                    : 'Trimite cererea fără poze'}
              </Button>
            )}
            {uploadNote ? (
              <p className="mt-2 text-center text-xs font-medium text-gray-700" role="status">
                {uploadNote}
              </p>
            ) : (
              <p className={`mt-2 text-center text-xs ${errorCount ? 'font-medium text-red-600' : 'text-gray-500'}`}>
                {errorCount === 0
                  ? 'Gratuit, fără obligații.'
                  : errorCount === 1
                    ? 'Mai e un câmp de completat.'
                    : `Mai sunt ${errorCount} câmpuri de completat.`}
              </p>
            )}
          </div>
        )}
      </form>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </>
  );
}
