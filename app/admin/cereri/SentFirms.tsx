import type { OpenState } from '@/lib/lead-sends';
import type { SentFirm } from '@/lib/admin-cereri';
import { firmDisplayName } from '@/lib/client-account';
import { Icon, type IconName } from './icons';
import { fmtDateTime, fmtDay } from './shared';

// La ce firme a plecat cererea pe email și cine a deschis-o (21 dec 2026, cerut
// de Radu: până atunci lista arăta doar cifrele, iar două adrese ale aceleiași
// firme se numărau ca două firme). Fiecare firmă e o etichetă cu culoare și
// iconiță, aceleași peste tot în admin.

export const OPEN_STATE: Record<OpenState, { label: string; icon: IconName; chip: string; title: string }> = {
  apasat: {
    label: 'a apăsat',
    icon: 'click',
    chip: 'border-emerald-600 bg-emerald-600 text-white',
    title: 'A apăsat pe linkul spre cerere din email',
  },
  deschis: {
    label: 'deschis',
    icon: 'plicDeschis',
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    title: 'Imaginea din email s-a încărcat',
  },
  poate: {
    label: 'poate deschis',
    icon: 'intrebare',
    chip: 'border-amber-200 bg-amber-50 text-amber-800',
    title: 'Apple Mail sau în primul minut după trimitere: imaginea se poate încărca și singură',
  },
  nedeschis: {
    label: 'nedeschis',
    icon: 'plic',
    chip: 'border-slate-200 bg-slate-100 text-slate-600',
    title: 'Imaginea din email nu s-a încărcat. Unele programe o blochează, deci nu e sigur că nu l-a citit',
  },
  'fara-pixel': {
    label: 'nu se știe',
    icon: 'plic',
    chip: 'border-dashed border-slate-300 bg-white text-slate-500',
    title: 'Email trimis înainte de 12 noiembrie, când am început să măsurăm deschiderile',
  },
};

/** Eticheta colorată a unei stări; `children` pune altceva în locul numelui stării. */
export function OpenStateChip({
  state,
  title,
  children,
}: {
  state: OpenState;
  title?: string;
  children?: React.ReactNode;
}) {
  const s = OPEN_STATE[state];
  return (
    <span
      title={title ?? s.title}
      className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-snug ${s.chip}`}
    >
      <Icon name={s.icon} className="size-3" />
      <span className="min-w-0">{children ?? s.label}</span>
    </span>
  );
}

/** Ce înseamnă culorile, o dată, deasupra listei. */
export function OpenStateLegend() {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
      Emailul către firmă:
      {(['apasat', 'deschis', 'poate', 'nedeschis'] as const).map((s) => (
        <OpenStateChip key={s} state={s} />
      ))}
    </div>
  );
}

export default function SentFirms({ firms }: { firms?: SentFirm[] }) {
  if (!firms?.length) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {firms.map((f) => {
        const s = OPEN_STATE[f.state];
        const at = f.clickedAt ?? f.openedAt;
        return (
          <li key={f.emails[0]} className="max-w-full">
            <OpenStateChip
              state={f.state}
              title={`${f.emails.join(', ')}\n${s.title}${
                f.openedAt ? `. Deschis prima dată ${fmtDateTime(f.openedAt)}, de ${f.opens} ori în total` : ''
              }`}
            >
              <span className="font-semibold">{firmDisplayName(f.name)}</span> {s.label}
              {at && ` ${fmtDay(at)}`}
            </OpenStateChip>
          </li>
        );
      })}
    </ul>
  );
}
