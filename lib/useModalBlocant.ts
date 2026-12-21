'use client';

// Purtarea unui modal care nu se închide (acorduri, facturi restante): pagina
// din spate nu se derulează, iar focusul intră în modal și rămâne acolo.

import { useEffect, useRef } from 'react';

const FOCUSABILE = 'a[href], button:not([disabled]), input:not([disabled])';

export function useModalBlocant() {
  const panou = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const inainte = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // setTimeout, nu focus direct: pe unele browsere focusul dat la montare se pierde.
    const t = setTimeout(() => panou.current?.focus(), 0);
    return () => {
      document.body.style.overflow = inainte;
      clearTimeout(t);
    };
  }, []);

  function tineFocusul(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !panou.current) return;
    const el = [...panou.current.querySelectorAll<HTMLElement>(FOCUSABILE)];
    if (el.length === 0) return;
    const primul = el[0];
    const ultimul = el[el.length - 1];
    const activ = document.activeElement;
    if (e.shiftKey && (activ === primul || activ === panou.current)) {
      e.preventDefault();
      ultimul.focus();
    } else if (!e.shiftKey && activ === ultimul) {
      e.preventDefault();
      primul.focus();
    }
  }

  return { panou, tineFocusul };
}
