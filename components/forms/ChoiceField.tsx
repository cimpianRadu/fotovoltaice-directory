'use client';

// Listă scurtă de răspunsuri, toate la vedere: o atingere, nu deschide, caută,
// alege (12 dec 2026). Pentru liste lungi (județ, tip de acoperiș) rămâne Select.

import FieldError from '@/components/ui/FieldError';

export default function ChoiceField({
  name,
  label,
  options,
  value,
  onChange,
  required = false,
  hint,
  error,
  stacked = false,
}: {
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (name: string, value: string) => void;
  required?: boolean;
  hint?: string;
  error?: string;
  /** Un răspuns pe rând, pentru texte lungi. Altfel două pe rând. */
  stacked?: boolean;
}) {
  return (
    <fieldset data-camp={name} className="relative min-w-0">
      <legend className="mb-1.5 block text-sm font-medium text-gray-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </legend>
      {/* Ca la SearchableSelect: un text input invizibil, ca `required` să intre
          în validarea formularului și numele câmpului să existe în DOM. */}
      <input
        type="text"
        name={name}
        value={value}
        required={required}
        onChange={() => {}}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0"
      />
      <div className={`grid gap-2 ${stacked ? 'grid-cols-1' : 'grid-cols-2'}`}>
        {options.map((o, i) => {
          const on = value === o.value;
          // Ultimul dintr-un număr impar stă pe tot rândul, ca să nu rămână un gol.
          const wide = !stacked && i === options.length - 1 && options.length % 2 === 1;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(name, on && !required ? '' : o.value)}
              className={`flex min-h-[46px] items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm leading-snug transition-colors ${
                wide ? 'col-span-2' : ''
              } ${
                on
                  ? 'border-primary bg-primary/10 font-semibold text-gray-900 ring-1 ring-primary'
                  : error
                    ? 'border-red-400 bg-white text-gray-800'
                    : 'border-gray-300 bg-white text-gray-800 hover:border-primary/50 hover:bg-primary/5'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${
                  on ? 'border-primary bg-primary' : 'border-gray-300 bg-white'
                }`}
              >
                {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              <span className="min-w-0">{o.label}</span>
            </button>
          );
        })}
      </div>
      {error ? <FieldError>{error}</FieldError> : hint ? <p className="mt-1.5 text-xs text-gray-500">{hint}</p> : null}
    </fieldset>
  );
}
