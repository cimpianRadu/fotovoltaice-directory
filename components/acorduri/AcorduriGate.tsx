'use client';

// Modalul de acorduri pe tot site-ul, pentru firma logată care n-a bifat
// versiunea curentă (de ex. intră direct pe /cereri din emailul de alertă).
// Pe /portal îl pune pagina, de pe server; aici sărim peste el. Pe paginile cu
// documentele (termeni, publicitate, confidențialitate) nu apare, ca firma să
// le poată citi. Accesul real îl taie serverul (revendicare, Watt AI), nu
// modalul: el doar explică de ce.
//
// Aceeași citire aduce și firmele oprite până la plată (21 dec 2026): pe
// /cereri văd modalul despre facturile restante. Restul site-ului rămâne liber.

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { usePortalLoggedIn } from '@/lib/portal-hint';
import { PAGINI_FARA_MODAL, type AcordId } from '@/lib/acorduri-shared';
import PlataRestantaModal from '@/components/portal/PlataRestantaModal';
import AcorduriModal from './AcorduriModal';

export default function AcorduriGate() {
  const logat = usePortalLoggedIn();
  const pathname = usePathname() || '/';
  const sarim =
    pathname.startsWith('/portal') ||
    pathname.startsWith('/admin') ||
    PAGINI_FARA_MODAL.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const [stare, setStare] = useState<{
    lipsa: AcordId[];
    actualizate: AcordId[];
    firma: string;
    plataRestanta: boolean;
  }>({
    lipsa: [],
    actualizate: [],
    firma: '',
    plataRestanta: false,
  });

  useEffect(() => {
    if (!logat || sarim) return;
    let anulat = false;
    fetch('/api/portal/acorduri', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((j: { lipsa?: AcordId[]; actualizate?: AcordId[]; firma?: string; plataRestanta?: boolean }) => {
        if (anulat) return;
        setStare({
          lipsa: Array.isArray(j.lipsa) ? j.lipsa : [],
          actualizate: Array.isArray(j.actualizate) ? j.actualizate : [],
          firma: typeof j.firma === 'string' ? j.firma : '',
          plataRestanta: j.plataRestanta === true,
        });
      })
      .catch(() => {});
    return () => {
      anulat = true;
    };
  }, [logat, sarim]);

  if (!logat || sarim) return null;
  if (stare.plataRestanta) {
    return pathname === '/cereri' || pathname.startsWith('/cereri/') ? <PlataRestantaModal /> : null;
  }
  if (stare.lipsa.length === 0) return null;
  // Reîncărcare, nu doar ascundere: bula Watt și cardurile de pe /cereri își
  // cer starea din nou, acum cu acordurile bifate.
  return (
    <AcorduriModal
      lipsa={stare.lipsa}
      actualizate={stare.actualizate}
      firma={stare.firma}
      onAccepted={() => window.location.reload()}
    />
  );
}
