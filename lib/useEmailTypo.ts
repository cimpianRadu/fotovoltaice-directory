'use client';

import { useEffect, useRef, useState } from 'react';
import { trackEvent } from '@/lib/analytics';

// „Nu cumva nume@gmail.com?” sub câmpul de email (14 dec 2026). O adresă cu
// domeniul greșit trece de orice validare, iar codul de intrare sau oferta nu mai
// ajung niciodată la om.
//
// Un singur rând, arătat ca orice eroare de câmp. La prima trimitere oprim o dată;
// a doua trimitere a aceleiași adrese trece, pentru cine chiar are adresa aceea.

export function useEmailTypo(email: string, loc: string) {
  const [suggestion, setSuggestion] = useState('');
  /** Adresa pentru care omul a văzut deja mesajul la trimitere. */
  const asked = useRef('');
  /** Ultima adresă propusă, ca să știm dacă omul a corectat-o. */
  const proposed = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    void import('@/lib/email-typo');
    return () => clearTimeout(timer.current);
  }, []);

  async function look(): Promise<string> {
    try {
      const { suggestEmail } = await import('@/lib/email-typo');
      const next = suggestEmail(email);
      if (next && next !== proposed.current) {
        proposed.current = next;
        trackEvent('email_typo_suggested', { loc });
      }
      setSuggestion(next);
      return next;
    } catch {
      // Fără bibliotecă (rețea căzută) formularul merge ca înainte.
      return '';
    }
  }

  return {
    /** Mesajul de sub câmp, sau gol. */
    message: suggestion ? `Nu cumva ${suggestion}?` : '',
    /**
     * La ieșirea din câmp. Cu o mică pauză: dacă omul a ieșit apăsând butonul,
     * mesajul apărut pe loc l-ar împinge de sub deget și apăsarea s-ar pierde.
     */
    onBlur: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void look(), 300);
    },
    /** La fiecare tastă: mesajul vechi nu mai e despre adresa de acum. */
    clear: () => {
      clearTimeout(timer.current);
      setSuggestion('');
    },
    /** La trimitere: false = oprește-te, mesajul e pe ecran. */
    async ok(): Promise<boolean> {
      clearTimeout(timer.current);
      const now = email.trim().toLowerCase();
      if (asked.current !== now && (await look())) {
        asked.current = now;
        // Pe telefon, câmpul poate fi lipit de tastatură, cu mesajul sub ea.
        requestAnimationFrame(() =>
          document.querySelector('input[type="email"]')?.scrollIntoView({ block: 'center' }),
        );
        return false;
      }
      if (proposed.current && proposed.current.toLowerCase() === now) {
        proposed.current = '';
        trackEvent('email_typo_accepted', { loc });
      }
      return true;
    },
  };
}
