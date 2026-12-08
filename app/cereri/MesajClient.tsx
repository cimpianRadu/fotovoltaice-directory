'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

/**
 * Mesajul clientului pe card: primele 200 de caractere la vedere, iar când e
 * mai lung, textul întreg într-un element separat, deasupra paginii (23 nov
 * 2026). Pe desktop se deschide la hover, pe telefon la tap; cardul nu se
 * lungește. Textul întreg vine curățat de pe server (sanitizeMesajPublic cu
 * `complet`), la fel ca bucata scurtă.
 *
 * Popover-ul e cel nativ al browserului (`popover` + `popovertarget`): închidere
 * la Esc și la click în afară, aria-expanded pe buton, fără bibliotecă.
 */
export default function MesajClient({ scurt, complet }: { scurt: string; complet: string }) {
  if (!complet) {
    return <p className="mt-2 text-sm text-gray-500 italic leading-relaxed">„{scurt}”</p>;
  }
  return <MesajCuPopover scurt={scurt} complet={complet} />;
}

const MARGINE = 8;
const LATIME_MAX = 440;

function MesajCuPopover({ scurt, complet }: { scurt: string; complet: string }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Deschis de hover: se închide când pleacă mouse-ul. Un click îl fixează.
  const dinHover = useRef(false);
  const [deschis, setDeschis] = useState(false);
  const [pozitie, setPozitie] = useState<React.CSSProperties>({});

  const aseaza = useCallback(() => {
    const t = trigger.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Mesajul a ieșit din ecran la scroll: un popover lipit de nimic doar încurcă.
    if (r.bottom < 0 || r.top > vh) {
      pop.current?.hidePopover();
      return;
    }
    const latime = Math.min(LATIME_MAX, vw - 2 * MARGINE);
    const left = Math.max(MARGINE, Math.min(r.left, vw - latime - MARGINE));
    const jos = vh - r.bottom - MARGINE;
    const sus = r.top - MARGINE;
    // Sub mesaj dacă încape cât de cât, altfel deasupra, unde e mai mult loc.
    if (jos >= 220 || jos >= sus) {
      setPozitie({ top: r.bottom + 6, left, width: latime, maxHeight: Math.max(160, jos - 6) });
    } else {
      setPozitie({ bottom: vh - r.top + 6, left, width: latime, maxHeight: Math.max(160, sus - 6) });
    }
  }, []);

  useEffect(() => {
    if (!deschis) return;
    const f = () => aseaza();
    window.addEventListener('scroll', f, true);
    window.addEventListener('resize', f);
    return () => {
      window.removeEventListener('scroll', f, true);
      window.removeEventListener('resize', f);
    };
  }, [deschis, aseaza]);

  const anuleaza = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const deschide = () => {
    anuleaza();
    if (deschis) return;
    timer.current = setTimeout(() => {
      dinHover.current = true;
      pop.current?.showPopover();
    }, 150);
  };

  const inchide = () => {
    anuleaza();
    if (!dinHover.current) return;
    timer.current = setTimeout(() => pop.current?.hidePopover(), 200);
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        onPointerEnter={(e) => e.pointerType === 'mouse' && deschide()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && inchide()}
        onClick={(e) => {
          anuleaza();
          // Deschis deja din hover: click-ul îl fixează, nu-l închide.
          if (deschis && dinHover.current) {
            e.preventDefault();
            dinHover.current = false;
          }
        }}
        className="group mt-2 block w-full text-left text-sm text-gray-500 italic leading-relaxed rounded-md -mx-1 px-1 hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
      >
        „{scurt}”{' '}
        <span className="not-italic text-xs font-medium text-secondary underline decoration-dotted underline-offset-2 group-hover:decoration-solid whitespace-nowrap">
          tot mesajul
        </span>
      </button>
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="Mesajul clientului"
        onToggle={(e) => {
          const open = (e as unknown as ToggleEvent).newState === 'open';
          if (open) aseaza();
          else dinHover.current = false;
          setDeschis(open);
        }}
        onPointerEnter={(e) => e.pointerType === 'mouse' && anuleaza()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && inchide()}
        style={{ position: 'fixed', top: 'auto', right: 'auto', bottom: 'auto', margin: 0, ...pozitie }}
        className="overflow-y-auto rounded-xl border border-border bg-white p-4 shadow-xl text-sm leading-relaxed text-gray-700"
      >
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400 not-italic">
          Mesajul clientului
        </p>
        <p className="whitespace-pre-line italic">„{complet}”</p>
      </div>
    </>
  );
}
