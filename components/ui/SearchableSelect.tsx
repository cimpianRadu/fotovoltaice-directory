'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import FieldError from './FieldError';

// Pe telefon lista se deschide ca panou de jos, pe toată lățimea (12 dec 2026):
// rânduri cât degetul, iar lista nu mai iese sub ecran și nu o acoperă butonul
// sticky al formularului. Același prag ca `sm:` din Tailwind.
const PHONE_QUERY = '(max-width: 639px)';

interface SearchableSelectProps {
  label?: string;
  name: string;
  options: { value: string; label: string; icon?: React.ReactNode }[];
  required?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  className?: string;
  error?: string;
  /** Lista n-are opțiunea de golire: valoarea e mereu una dintre opțiuni (ex. un status). */
  noReset?: boolean;
  triggerClassName?: string;
  ariaLabel?: string;
}

// Peste atâtea opțiuni lista primește căsuță de căutare. Sub prag încap toate
// pe ecran, deci căutarea ar fi doar zgomot.
const SEARCH_THRESHOLD = 12;

export default function SearchableSelect({
  label,
  name,
  options,
  required = false,
  value,
  onValueChange,
  placeholder = 'Selectează...',
  className = '',
  error,
  noReset = false,
  triggerClassName = '',
  ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // Unde se montează panoul de pe telefon; null = lista obișnuită, sub câmp.
  // Într-un <dialog> deschis cu showModal panoul trebuie să stea tot în el: ce e
  // în afara lui rămâne dedesubt și nu se poate apăsa.
  const [sheetRoot, setSheetRoot] = useState<Element | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Support both controlled (parent passes `value`) and uncontrolled usage.
  // Forms (LeadForm/ListingForm) mount this without wiring state, so without an
  // internal fallback the hidden input would never update and submits would fail.
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState('');
  const currentValue = isControlled ? value : internalValue;

  const filtered = useMemo(() => {
    if (!search) return options;
    const q = search.toLowerCase();
    return options.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [options, search]);

  const selectedLabel = options.find((opt) => opt.value === currentValue)?.label;

  // Căsuța de căutare are sens pe listele lungi (județe, specializări). Pe
  // listele scurte (tip acoperiș, fazare) mânca înălțime degeaba și împingea
  // opțiunile sub marginea listei — fără ea intră toate fără scroll.
  const showSearch = options.length > SEARCH_THRESHOLD;

  function openList() {
    setSearch('');
    setSheetRoot(
      window.matchMedia(PHONE_QUERY).matches
        ? (containerRef.current?.closest('dialog') ?? document.body)
        : null,
    );
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    if (!sheetRoot) {
      // Small delay to let the dropdown render before focusing
      requestAnimationFrame(() => searchInputRef.current?.focus());
      return;
    }
    // Pe telefon nu focusăm căutarea: tastatura ar acoperi jumătate din listă
    // înainte ca omul s-o vadă. Focusul pe panou închide tastatura deschisă.
    sheetRef.current?.focus({ preventScroll: true });
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, sheetRoot]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !sheetRef.current?.contains(t)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [open]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && open) close();
  }

  function select(val: string) {
    if (!isControlled) setInternalValue(val);
    onValueChange?.(val);
    close();
  }

  function close() {
    setOpen(false);
    // Nu pe inputul invizibil: focusul pe el ar redeschide lista.
    if (sheetRoot) triggerRef.current?.focus({ preventScroll: true });
  }

  // În panoul de pe telefon „Selectează...” bifat arăta ca un răspuns deja ales.
  // Rămâne doar unde golirea are sens: un filtru („Toate”) sau un câmp opțional completat.
  const hideReset = Boolean(sheetRoot) && (required || (!currentValue && placeholder === 'Selectează...'));

  const optionList = (
    <>
      {/* "All" / reset option */}
      {!noReset && !hideReset && (
        <li>
          <OptionButton active={!currentValue} muted onClick={() => select('')} sheet={Boolean(sheetRoot)}>
            {placeholder}
          </OptionButton>
        </li>
      )}
      {filtered.length === 0 ? (
        <li className="px-3 py-3 text-sm text-gray-400 text-center">Niciun rezultat</li>
      ) : (
        filtered.map((opt) => (
          <li key={opt.value}>
            <OptionButton
              active={currentValue === opt.value}
              onClick={() => select(opt.value)}
              sheet={Boolean(sheetRoot)}
            >
              {opt.icon ? (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  {opt.icon}
                  {opt.label}
                </span>
              ) : (
                opt.label
              )}
            </OptionButton>
          </li>
        ))
      )}
    </>
  );

  return (
    <div ref={containerRef} data-camp={name} className={`relative ${className}`} onKeyDown={handleKeyDown}>
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
          {required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}

      {/* Input pentru submit. NU type="hidden": inputurile hidden sunt excluse
          din validarea browserului, deci `required` ar fi doar decor (așa au
          trecut cereri cu dropdown-uri obligatorii goale până pe 4 aug 2026).
          Un text input invizibil dar focusabil intră în validare: la submit cu
          valoarea goală, browserul îl focusează (asta deschide lista) și
          arată bula nativă „completați acest câmp" ancorată pe control. */}
      <input
        type="text"
        name={name}
        value={currentValue}
        required={required}
        onChange={() => {}}
        onFocus={openList}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0"
      />

      {/* Trigger button */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : openList())}
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`w-full rounded-lg border px-3 py-2.5 text-base sm:text-sm text-left bg-white focus:ring-1 outline-none transition-colors pr-10 relative ${
          error
            ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
            : 'border-gray-300 focus:border-primary focus:ring-primary'
        } ${triggerClassName}`}
      >
        <span className={selectedLabel ? 'text-gray-900' : 'text-gray-500'}>
          {selectedLabel || placeholder}
        </span>
        <svg
          className={`w-5 h-5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {/* Lista sub câmp (ecran lat) */}
      {open && !sheetRoot && (
        <div className="absolute z-50 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden">
          {showSearch && (
            <div className="p-2 border-b border-gray-100">
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Caută..."
                className="w-full px-3 py-2 text-sm border border-gray-200 rounded-md outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </div>
          )}
          {/* Plafonul e și în vh: pe ecrane mici o listă de 400px ar ieși sub
              marginea de jos a ferestrei. */}
          <ul className="max-h-[min(26rem,60vh)] overflow-y-auto py-1">{optionList}</ul>
        </div>
      )}

      {/* Panoul de jos (telefon) */}
      {open &&
        sheetRoot &&
        createPortal(
          <div
            ref={sheetRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={label || ariaLabel || placeholder}
            className="fixed inset-0 z-[70] outline-none"
          >
            <div aria-hidden="true" onClick={close} className="absolute inset-0 bg-black/40" />
            {/* Listele cu căutare au înălțime fixă: altfel panoul s-ar strânge la
                fiecare literă și rezultatele ar coborî sub tastatură. */}
            <div
              className={`absolute inset-x-0 bottom-0 flex flex-col rounded-t-2xl bg-white shadow-2xl animate-[sheetUp_220ms_ease-out] ${
                showSearch ? 'h-[85dvh]' : 'max-h-[85dvh]'
              }`}
            >
              <div className="flex items-center justify-between gap-3 border-b border-border py-2 pl-4 pr-2">
                <p className="text-base font-semibold text-gray-900">{label || ariaLabel || placeholder}</p>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Închide lista"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              {showSearch && (
                <div className="border-b border-gray-100 px-4 py-2.5">
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Caută..."
                    className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}
              <ul className="flex-1 overflow-y-auto overscroll-contain py-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {optionList}
              </ul>
            </div>
          </div>,
          sheetRoot,
        )}

      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

function OptionButton({
  active,
  muted = false,
  sheet,
  onClick,
  children,
}: {
  active: boolean;
  /** Opțiunea de golire: mai ștearsă decât răspunsurile. */
  muted?: boolean;
  sheet: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left hover:bg-primary/5 transition-colors flex items-center gap-2 ${
        sheet ? 'min-h-[48px] px-4 py-2.5 text-base' : 'px-3 py-2 text-sm'
      } ${active ? 'text-primary-dark font-medium bg-primary/5' : muted ? 'text-gray-600' : 'text-gray-700'}`}
    >
      {active && (
        <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
        </svg>
      )}
      <span className={active ? '' : 'pl-6'}>{children}</span>
    </button>
  );
}
