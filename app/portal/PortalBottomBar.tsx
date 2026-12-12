'use client';

// Bara de jos a portalului, doar pe telefon (Radu, 12 dec 2026): căutarea, pe tot
// rândul, rămâne sub degetul mare oricât ar derula firma. Pe ecran lat stă
// deasupra listei (PortalClaimList).
//
// Bara își scrie înălțimea în `--bara-jos`, pe <html>: pagina lasă atâta loc la
// capăt (globals.css), iar bula Watt AI se ridică deasupra ei. Când vor veni
// taburi jos, stau sub ea fără altă schimbare.

import { useEffect, useRef, useState } from 'react';

const SAFARI_LABEL = 14;

export default function PortalBottomBar({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    // Zero când bara e ascunsă: ecran lat sau alt tab al portalului.
    const ro = new ResizeObserver(() => root.style.setProperty('--bara-jos', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--bara-jos');
    };
  }, []);

  // Pe iPhone tastatura acoperă ce e lipit jos. Cât e deschisă, ridicăm bara cu
  // exact cât ocupă ea; unde browserul micșorează singur pagina, diferența e zero.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => {
      const typing = Boolean(ref.current?.contains(document.activeElement));
      const hidden = window.innerHeight - vv.height - vv.offsetTop;
      // Plus eticheta cu adresa, pe care Safari (iOS 26) o ține peste pagină, chiar
      // deasupra tastaturii: altfel acoperă marginea câmpului.
      setLift(typing && hidden > 80 ? hidden + SAFARI_LABEL : 0);
    };
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, []);

  return (
    <div
      ref={ref}
      style={lift ? { transform: `translateY(-${lift}px)` } : undefined}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white transition-transform duration-200 ease-out px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] sm:hidden"
    >
      {children}
      {/* Ridicată deasupra tastaturii: fără fâșie din listă între ele. */}
      {lift > 0 && <div aria-hidden="true" className="absolute inset-x-0 top-full h-32 bg-white" />}
    </div>
  );
}
