import FieldError from './FieldError';

interface InputProps {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'tel' | 'number' | 'textarea' | 'url';
  required?: boolean;
  placeholder?: string;
  value?: string;
  /** Necontrolat, precompletat (ex: emailul firmei logate). */
  defaultValue?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  error?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'numeric' | 'url';
  autoComplete?: string;
  hint?: string;
  /** Dezactivat vizibil (ex: „Nu știu" bifat). Exclus din FormData la submit. */
  disabled?: boolean;
}

export default function Input({
  label,
  name,
  type = 'text',
  required = false,
  placeholder,
  value,
  defaultValue,
  onChange,
  onBlur,
  error,
  inputMode,
  autoComplete,
  hint,
  disabled = false,
}: InputProps) {
  // text-base pe telefon: sub 16px, iOS mărește pagina la fiecare atingere.
  const baseStyles =
    'w-full rounded-lg border px-3 py-2.5 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:ring-1 outline-none transition-colors disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed';
  const errorStyles = error
    ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
    : 'border-gray-300 focus:border-primary focus:ring-primary';

  return (
    <div data-camp={name}>
      <label htmlFor={name} className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {type === 'textarea' ? (
        <textarea
          id={name}
          name={name}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          defaultValue={defaultValue}
          onChange={onChange}
          onBlur={onBlur}
          rows={4}
          aria-invalid={error ? true : undefined}
          className={`${baseStyles} ${errorStyles} resize-y`}
        />
      ) : (
        <input
          id={name}
          name={name}
          type={type}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          defaultValue={defaultValue}
          onChange={onChange}
          onBlur={onBlur}
          inputMode={inputMode}
          autoComplete={autoComplete}
          // Nume, firme, modele: corectarea automată a telefonului le strică.
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          className={`${baseStyles} ${errorStyles}`}
        />
      )}
      {error ? (
        <FieldError>{error}</FieldError>
      ) : hint ? (
        <p className="mt-1 text-xs text-gray-500">{hint}</p>
      ) : null}
    </div>
  );
}
