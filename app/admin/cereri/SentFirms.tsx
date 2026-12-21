import type { OpenState } from '@/lib/lead-sends';
import type { SentFirm } from '@/lib/admin-cereri';
import { firmDisplayName } from '@/lib/client-account';
import { fmtDateTime, fmtDay } from './shared';

// La ce firme a plecat cererea pe email și cine a deschis-o (21 dec 2026, cerut
// de Radu: până atunci lista arăta doar cifrele, iar două adrese ale aceleiași
// firme se numărau ca două firme).

export const OPEN_STATE_TEXT: Record<OpenState, { label: string; tone: string; title: string }> = {
  apasat: { label: 'a apăsat', tone: 'text-emerald-700 font-semibold', title: 'A apăsat pe linkul spre cerere din email' },
  deschis: { label: 'deschis', tone: 'text-emerald-700', title: 'Imaginea din email s-a încărcat' },
  poate: {
    label: 'poate deschis',
    tone: 'text-slate-500',
    title: 'Apple Mail sau în primul minut după trimitere: imaginea se poate încărca și singură',
  },
  nedeschis: {
    label: 'nedeschis',
    tone: 'text-slate-400',
    title: 'Imaginea din email nu s-a încărcat. Unele programe o blochează, deci nu e sigur că nu l-a citit',
  },
  'fara-pixel': {
    label: 'nu se știe',
    tone: 'text-slate-400',
    title: 'Email trimis înainte de 12 noiembrie, când am început să măsurăm deschiderile',
  },
};

export default function SentFirms({ firms, open = false }: { firms?: SentFirm[]; open?: boolean }) {
  if (!firms?.length) return null;
  const count = (s: OpenState) => firms.filter((f) => f.state === s).length;
  const clicked = count('apasat');
  const sure = count('deschis') + clicked;
  const maybe = count('poate');
  const measured = firms.length - count('fara-pixel');
  return (
    <details open={open} className="group/email mt-0.5 font-normal">
      <summary className="cursor-pointer list-none text-[11px] text-slate-500 select-none hover:text-slate-900">
        <span className="mr-0.5 inline-block text-slate-400 transition group-open/email:rotate-90">▸</span>
        email la {firms.length} {firms.length === 1 ? 'firmă' : 'firme'}
        {measured > 0 && ` · ${sure} ${sure === 1 ? 'a deschis' : 'au deschis'}`}
        {clicked > 0 && `, ${clicked} ${clicked === 1 ? 'a apăsat' : 'au apăsat'}`}
        {maybe > 0 && `, ${maybe} poate`}
      </summary>
      <ul className="mt-0.5 space-y-0.5 text-[11px] leading-snug">
        {firms.map((f) => {
          const t = OPEN_STATE_TEXT[f.state];
          const at = f.clickedAt ?? f.openedAt;
          return (
            <li key={f.emails[0]}>
              <span className="text-slate-700" title={f.emails.join(', ')}>
                {firmDisplayName(f.name)}
              </span>{' '}
              <span
                className={t.tone}
                title={`${t.title}${f.openedAt ? `. Deschis prima dată ${fmtDateTime(f.openedAt)}, de ${f.opens} ori în total` : ''}`}
              >
                {t.label}
                {at && ` ${fmtDay(at)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
