'use client';

// Bara de jos a firmei logate, doar pe telefon (Radu, 21 dec 2026): aproape
// jumătate din intrările în portal sunt de pe telefon, iar cererile noi și
// clienții firmei stăteau pe pagini fără nicio legătură între ele. Stă în
// layout, ca să rămână pe loc de la o pagină la alta (unde anume: `arePortalNav`).
//
// Bara își scrie înălțimea în `--bara-jos`, pe <html>: pagina lasă atâta loc la
// capăt (globals.css), iar bula Watt AI se ridică deasupra ei.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { usePortalLoggedIn } from '@/lib/portal-hint';
import { arePortalNav, portalTabHref, refreshPortalTab, setPortalTab, usePortalTab, type PortalTab } from '@/lib/portal-tab';
import { useNoutati } from '@/components/noutati/Noutati';
import { trackEvent } from '@/lib/analytics';
import { slugifyCity } from '@/lib/utils-shared';

type Id = 'noi' | Exclude<PortalTab, 'conditii'>;

const ICONS: Record<Id, React.ReactNode> = {
  noi: <path d="M4 13h4l1.5 3h5L16 13h4M4 13l2.5-8h11L20 13v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z" />,
  cereri: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 19.5c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.4c2.2.7 3.5 2.6 3.5 5.1" />
    </>
  ),
  alerte: <path d="M6 9.5a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4s2-1.5 2-6.5M10 19.5a2.2 2.2 0 0 0 4 0" />,
  cont: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c0-3.9 3.4-6.5 7.5-6.5s7.5 2.6 7.5 6.5" />
    </>
  ),
};

export default function PortalNav() {
  const pathname = usePathname();
  const logged = usePortalLoggedIn();
  if (!logged || !arePortalNav(pathname)) return null;
  return <Bar pathname={pathname} />;
}

function Bar({ pathname }: { pathname: string }) {
  const ref = useRef<HTMLElement>(null);
  const portalTab = usePortalTab();
  const { unreadCount } = useNoutati('portal');
  const [info, setInfo] = useState<{ judete: string[]; cereriNoi: number } | null>(null);
  // Tabul atins se aprinde pe loc, nu abia când vine pagina de pe server.
  const [target, setTarget] = useState<{ id: Id; from: string } | null>(null);
  const loading = target && target.from === pathname ? target.id : null;

  useEffect(() => {
    if (!window.matchMedia('(max-width: 639px)').matches) return;
    let cancelled = false;
    fetch('/api/portal/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && Array.isArray(j?.me?.judete)) {
          setInfo({ judete: j.me.judete, cereriNoi: Number(j.me.cereriNoi) || 0 });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Un tab deschis începe de sus. Next derulează doar până la primul element al
  // paginii, iar pe /cereri acela e ascuns pentru firmă; „înapoi” nu trece pe aici.
  const fromTap = useRef(false);
  useEffect(() => {
    refreshPortalTab();
    if (!fromTap.current) return;
    fromTap.current = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    // Zero cât bara e ascunsă (ecran lat, contul fără datele firmei).
    const ro = new ResizeObserver(() => root.style.setProperty('--bara-jos', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--bara-jos');
    };
  }, []);

  // Pe restul site-ului niciun tab nu e cel deschis.
  const current: Id | null =
    pathname === '/cereri' ? 'noi' : pathname !== '/portal' ? null : portalTab === 'conditii' ? 'cont' : portalTab;
  const active = loading ?? current;
  const judete = info?.judete ?? [];

  const items: { id: Id; label: string; href: string; count?: number; dot?: string }[] = [
    {
      id: 'noi',
      label: 'Cereri noi',
      href: judete.length ? `/cereri?judet=${judete.map(slugifyCity).join(',')}` : '/cereri',
      count: info?.cereriNoi,
    },
    { id: 'cereri', label: 'Clienții mei', href: portalTabHref('cereri') },
    {
      id: 'alerte',
      label: 'Alerte',
      href: portalTabHref('alerte'),
      dot: info && !judete.length ? 'niciun județ bifat' : undefined,
    },
    { id: 'cont', label: 'Cont', href: portalTabHref('cont'), dot: unreadCount > 0 ? 'noutăți nevăzute' : undefined },
  ];

  function onTap(e: React.MouseEvent, id: Id) {
    trackEvent('portal_tab', { tab: id, din: pathname === '/portal' || pathname === '/cereri' ? 'firma' : 'site' });
    // Al doilea tap pe tabul deschis urcă la început, ca în aplicațiile de telefon.
    if (id === current) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (id !== 'noi' && pathname === '/portal') {
      e.preventDefault();
      setPortalTab(id);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    fromTap.current = true;
    setTarget({ id, from: pathname });
  }

  return (
    <nav
      ref={ref}
      data-portal-nav
      aria-label="Contul firmei"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] sm:hidden"
    >
      <ul className="grid grid-cols-4">
        {items.map((t) => {
          const on = t.id === active;
          return (
            <li key={t.id}>
              <Link
                href={t.href}
                prefetch={false}
                aria-current={on ? 'page' : undefined}
                onClick={(e) => onTap(e, t.id)}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] leading-none active:bg-gray-100 ${
                  on ? 'font-semibold text-primary-dark' : 'font-medium text-gray-600'
                }`}
              >
                <span className={`relative ${loading === t.id ? 'animate-pulse' : ''}`}>
                  <svg
                    viewBox="0 0 24 24"
                    className="h-6 w-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={on ? 2.2 : 1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {ICONS[t.id]}
                  </svg>
                  {Boolean(t.count) && (
                    <span className="absolute -right-3 -top-1.5 min-w-[18px] rounded-full bg-red-600 px-1 py-[3px] text-center text-[10px] font-bold leading-none text-white ring-2 ring-white">
                      {t.count}
                    </span>
                  )}
                  {t.dot && (
                    <span
                      className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-white"
                      aria-label={t.dot}
                    />
                  )}
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
