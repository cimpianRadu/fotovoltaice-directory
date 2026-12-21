'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState, useRef, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSegment } from '@/components/segment/SegmentProvider';
import { trackEvent } from '@/lib/analytics';
import { useClientLoggedIn, usePortalLoggedIn } from '@/lib/portal-hint';
import { arePortalNav } from '@/lib/portal-tab';
import { BellIcon, NoutatiCount, NoutatiModal, useNoutati } from '@/components/noutati/Noutati';

// În bara principală stau destinațiile pentru clientul care caută, plus pagina
// de instalatori: firmele sunt jumătatea de piață care lipsește, iar cererile
// nerevendicate se văd chiar lângă ea. Calculatorul a ieșit din bară (trafic
// mic, iar în el se intră oricum din widgeturile din ghiduri), dar pagina
// rămâne. /cere-oferta nu e link aici: e CTA-ul amber al headerului, pe ambele
// lățimi — conversia principală a site-ului nu concurează cu propriul link.
// `badge` marchează o intrare nouă. E temporar prin natura lui: un „NOU" lăsat
// permanent nu mai înseamnă nimic și începe să arate neîngrijit. Ultimul,
// pe „Pentru instalatori”, a ieșit pe 26 oct 2026.
const primaryLinks: { href: string; label: string; badge?: string }[] = [
  { href: '/firme', label: 'Firme' },
  { href: '/cereri', label: 'Cereri Clienți' },
  { href: '/pentru-instalatori', label: 'Pentru instalatori' },
  { href: '/studii-de-caz', label: 'Studii de Caz' },
  // Listarea a ieșit din „Mai multe": e intrarea firmei în director, deci
  // capătul comercial al site-ului, nu o unealtă. Stă înaintea ghidurilor
  // pentru că ghidurile se găsesc oricum din Google, listarea nu.
  { href: '/listeaza-firma', label: 'Listează-ți firma' },
  { href: '/ghid', label: 'Ghiduri' },
];

// Uneltele primele, paginile despre site la urmă.
const moreLinks = [
  { href: '/verificare-anre', label: 'Verificare ANRE' },
  { href: '/clasament', label: 'Clasament' },
  // Calculatorul iese din bara principală, dar rămâne accesibil de aici: se
  // intră în el mai ales din widgeturile din ghiduri, nu din navigație.
  { href: '/calculator-panouri-fotovoltaice', label: 'Calculator' },
  { href: '/calculator-casa-verde-baterii', label: 'Calculator Casa Verde Baterii' },
  { href: '/publicitate', label: 'Publicitate' },
  { href: '/intrebari-frecvente', label: 'Întrebări frecvente' },
  { href: '/despre', label: 'Despre noi' },
];

// Firma logată vine pentru cereri, nu ca să caute instalator: bara ei are doar
// cererile, noutățile și contul (feedback de la un instalator, 6 nov 2026).
// Restul site-ului rămâne la un click, în „Mai multe".
const firmPrimaryLinks: { href: string; label: string; badge?: string }[] = [
  { href: '/cereri', label: 'Cereri Clienți' },
  { href: '/ghid', label: 'Ghiduri' },
];

const firmMoreLinks = [
  { href: '/firme', label: 'Firme' },
  { href: '/studii-de-caz', label: 'Studii de Caz' },
  ...moreLinks,
];

function DocumentIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

function PersonIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  );
}

export default function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const pathname = usePathname();
  const { segment } = useSegment();
  const moreRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  function isActive(href: string) {
    if (href === '/') return pathname === '/';
    return pathname.startsWith(href);
  }

  // Se recitește la fiecare randare, deci și după navigarea din login spre /portal.
  const portalLoggedIn = usePortalLoggedIn();
  const navLinks = portalLoggedIn ? firmPrimaryLinks : primaryLinks;
  const navMoreLinks = portalLoggedIn ? firmMoreLinks : moreLinks;
  // Clientul care a trimis o cerere vine înapoi ca să vadă ce s-a întâmplat cu
  // ea: butonul principal devine „Cererea mea", în locul lui „Cere oferte".
  // Restul meniului rămâne cel public. Firma logată are prioritate.
  const clientLoggedIn = useClientLoggedIn() && !portalLoggedIn;
  const isMoreActive = navMoreLinks.some((l) => isActive(l.href));
  // Portalul e al firmelor: eticheta spune asta înainte de click, ca un client
  // care caută instalator să nu intre acolo crezând că e contul lui.
  const portalLabel = portalLoggedIn ? 'Contul firmei' : 'Acces instalatori';
  // Noutățile platformei sunt pentru firme, deci apar în meniu doar cât firma e
  // logată. Clientul care caută instalator n-are ce face cu ele.
  const noutati = useNoutati('meniu');
  const noutatiDot = portalLoggedIn && noutati.unreadCount > 0;
  const noutatiDesktopRef = useRef<HTMLButtonElement>(null);
  const noutatiMobileRef = useRef<HTMLButtonElement>(null);

  // Pe desktop Noutățile au buton în bară: la închiderea modalului focusul se
  // întoarce pe el. Pe mobil modalul ia locul meniului, iar la închidere (X,
  // Esc, fundal) firma se întoarce în meniu, pe același rând. După un link din
  // modal meniul rămâne închis.
  function openNoutati(from: 'desktop' | 'mobile') {
    if (from === 'desktop') {
      noutati.open(() => noutatiDesktopRef.current?.focus());
      return;
    }
    setMobileOpen(false);
    noutati.open(() => {
      setMobileOpen(true);
      // După randarea care scoate `hidden` de pe meniu: ascuns, rândul nu ia focus.
      setTimeout(() => noutatiMobileRef.current?.focus(), 0);
    });
  }

  // Close "Mai multe" dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    }
    if (moreOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [moreOpen]);

  // Close the mobile menu when tapping/clicking outside the header
  useEffect(() => {
    function handleClickOutside(e: Event) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    }
    if (mobileOpen) document.addEventListener('pointerdown', handleClickOutside);
    return () => document.removeEventListener('pointerdown', handleClickOutside);
  }, [mobileOpen]);

  return (
    <header ref={headerRef} className="sticky top-0 z-50 bg-white border-b border-border">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
        {/* Logoul duce pe prima pagină și pentru firma logată: în portal intră
            din „Contul firmei" (Radu, 6 nov 2026). */}
        <Link href="/" className="flex items-center gap-2 font-bold text-lg text-secondary-dark shrink-0">
          <Image src="/logo.svg" alt="Instalatori Fotovoltaice" width={32} height={32} className="w-8 h-8" />
          {/* Între lg și xl textul logo-ului dispare — nav-ul are prioritate */}
          <span className="hidden sm:inline lg:hidden xl:inline whitespace-nowrap">Instalatori Fotovoltaice</span>
        </Link>

        {/* Desktop nav */}
        {/* Desktop nav de la lg în sus — linkuri + toggle + CTA nu încap sub 1024px */}
        <nav
          className={`hidden lg:flex items-center ${
            portalLoggedIn ? 'gap-5 xl:gap-6' : 'gap-2.5 xl:gap-3 min-[1440px]:gap-5'
          }`}
        >
          {navLinks.map((link) =>
            link.badge ? (
              // Bordură neutră, ca structură, iar singurul accent de culoare e
              // cuvântul călare pe linia de sus. Eticheta are fundal alb ca să
              // taie bordura curat; headerul e alb inclusiv la scroll.
              <Link
                key={link.href}
                href={link.href}
                className={`relative rounded-lg border border-border px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive(link.href) ? 'text-primary-dark' : 'text-gray-600 hover:text-secondary-dark'
                }`}
              >
                <span className="absolute -top-1.5 left-2.5 bg-white px-1 text-[9px] font-bold leading-none tracking-wider text-primary-dark">
                  {link.badge}
                </span>
                {link.label}
              </Link>
            ) : (
              <Link
                key={link.href}
                href={link.href}
                className={`text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive(link.href)
                    ? 'text-primary-dark border-b-2 border-primary pb-0.5'
                    : 'text-gray-600 hover:text-secondary-dark'
                }`}
              >
                {link.label}
              </Link>
            )
          )}

          {portalLoggedIn && (
            <button
              type="button"
              aria-haspopup="dialog"
              ref={noutatiDesktopRef}
              onClick={() => openNoutati('desktop')}
              className="inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap text-gray-600 transition-colors hover:text-secondary-dark"
            >
              <BellIcon className="h-4 w-4 text-gray-400" />
              Noutăți
              <NoutatiCount count={noutati.unreadCount} />
            </button>
          )}

          {/* "Mai multe" dropdown */}
          <div ref={moreRef} className="relative">
            <button
              onClick={() => setMoreOpen(!moreOpen)}
              className={`inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap transition-colors ${
                isMoreActive
                  ? 'text-primary-dark border-b-2 border-primary pb-0.5'
                  : 'text-gray-600 hover:text-secondary-dark'
              }`}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
            >
              Mai multe
              <svg
                className={`w-4 h-4 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {/* Always render in DOM (SEO) — toggle visibility with CSS */}
            <div
              role="menu"
              className={`absolute right-0 mt-2 w-60 rounded-xl border border-border bg-white shadow-lg py-2 ${
                moreOpen ? 'block' : 'hidden'
              }`}
            >
              {navMoreLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                  className={`block px-4 py-2.5 text-sm transition-colors ${
                    isActive(link.href)
                      ? 'text-primary-dark bg-primary/5 font-medium'
                      : 'text-gray-700 hover:bg-surface hover:text-secondary-dark'
                  }`}
                >
                  {link.label}
                </Link>
              ))}
            </div>
          </div>

          <Link
            href="/portal"
            title={portalLoggedIn ? 'Contul firmei în Portalul Instalatorilor' : 'Portalul e doar pentru firmele de instalare'}
            className={
              portalLoggedIn
                ? // Butonul principal al firmei, în locul lui „Cere oferte".
                  'inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-primary-dark'
                : 'inline-flex items-center gap-1.5 rounded-lg border border-primary/60 px-2.5 py-1.5 text-sm font-semibold whitespace-nowrap text-primary-dark transition-colors hover:bg-primary/10'
            }
          >
            <PersonIcon className="h-4 w-4" />
            {/* Între lg și xl bara publică nu mai are loc de text: rămâne iconița.
                Bara firmei are puține linkuri, deci textul încape mereu. */}
            <span className={portalLoggedIn ? '' : 'sr-only xl:not-sr-only'}>{portalLabel}</span>
          </Link>

          {/* Firma nu cere oferte: pentru ea butonul principal e contul. */}
          {clientLoggedIn ? (
            <Link
              href="/cont"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-primary-dark"
            >
              <DocumentIcon className="h-4 w-4" />
              Cererea mea
            </Link>
          ) : !portalLoggedIn && (
            <Link
              href="/cere-oferta?sursa=header"
              onClick={() => trackEvent('cere_oferta_click', { segment, source: 'header_desktop' })}
              className="bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-4 py-2 rounded-lg whitespace-nowrap transition-colors"
            >
              Cere oferte
            </Link>
          )}
        </nav>

        {/* Mobile hamburger */}
        <div className="flex items-center gap-2 lg:hidden">
          {portalLoggedIn ? (
            // Firma are un singur buton, contul, cu text: fără „Cere oferte"
            // lângă el, eticheta încape și pe 375px.
            <Link
              href="/portal"
              // Pe paginile firmei, contul e în bara de jos.
              className={`min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-white transition-colors hover:bg-primary-dark ${
                arePortalNav(pathname) ? 'hidden sm:inline-flex' : 'inline-flex'
              }`}
            >
              <PersonIcon className="h-4 w-4" />
              {portalLabel}
            </Link>
          ) : (
            <>
              {/* Doar iconița pe telefon: textul „Acces instalatori" nu încape lângă
                  „Cere oferte" pe 375px. Eticheta completă e în meniu. */}
              <Link
                href="/portal"
                aria-label={portalLabel}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-primary/60 text-primary-dark"
              >
                <PersonIcon className="h-5 w-5" />
              </Link>
              {clientLoggedIn ? (
                <Link
                  href="/cont"
                  className="inline-flex items-center gap-1.5 justify-center bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-3 min-h-[44px] rounded-lg transition-colors"
                >
                  <DocumentIcon className="w-4 h-4" />
                  Cererea mea
                </Link>
              ) : (
                <Link
                  href="/cere-oferta?sursa=header"
                  onClick={() => trackEvent('cere_oferta_click', { segment, source: 'header_mobile' })}
                  className="inline-flex items-center gap-1.5 justify-center bg-primary hover:bg-primary-dark text-white font-semibold text-sm px-3 min-h-[44px] rounded-lg transition-colors"
                >
                  <DocumentIcon className="w-4 h-4" />
                  Cere oferte
                </Link>
              )}
            </>
          )}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 rounded-lg hover:bg-surface"
            aria-label="Meniu"
            aria-expanded={mobileOpen}
          >
            {noutatiDot && !mobileOpen && (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary" aria-label="noutăți nevăzute" />
            )}
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile nav overlay — always in DOM for SEO, toggled with CSS */}
      <div className={`lg:hidden border-t border-border bg-white ${mobileOpen ? 'block' : 'hidden'}`}>
        <nav className="flex flex-col p-4 gap-1">
          {clientLoggedIn && (
            <Link
              href="/cont"
              onClick={() => setMobileOpen(false)}
              className="mb-2 flex items-center gap-3 rounded-lg border border-primary bg-primary/5 px-3 py-2.5 text-gray-700 hover:bg-primary/10"
            >
              <DocumentIcon className="h-5 w-5 shrink-0 text-primary-dark" />
              <span>
                <span className="block text-base font-semibold text-gray-900">Cererea mea</span>
                <span className="block text-xs text-gray-500">Firmele care au preluat-o, telefoanele și ofertele</span>
              </span>
            </Link>
          )}
          <Link
            href="/portal"
            onClick={() => setMobileOpen(false)}
            className="mb-2 flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-gray-700 hover:bg-surface"
          >
            <PersonIcon className="h-5 w-5 shrink-0 text-secondary-dark" />
            <span>
              <span className="block text-base font-medium">{portalLabel}</span>
              <span className="block text-xs text-gray-500">
                {portalLoggedIn ? 'Cererile și alertele firmei tale' : 'Doar pentru firmele de instalare'}
              </span>
            </span>
          </Link>
          {portalLoggedIn && (
            <button
              type="button"
              aria-haspopup="dialog"
              ref={noutatiMobileRef}
              onClick={() => openNoutati('mobile')}
              className="mb-2 flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-base font-medium text-gray-700 hover:bg-surface"
            >
              <span className="inline-flex items-center gap-3">
                <BellIcon className="h-5 w-5 shrink-0 text-gray-400" />
                Noutăți în platformă
              </span>
              <NoutatiCount count={noutati.unreadCount} />
            </button>
          )}
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className={`text-base font-medium rounded-lg px-3 py-2.5 transition-colors ${
                isActive(link.href)
                  ? 'text-primary-dark bg-primary/5'
                  : 'text-gray-700 hover:text-secondary-dark hover:bg-surface'
              }`}
            >
              {link.label}
              {/* Pe mobil rândul e lat cât ecranul, iar o legendă pe bordură ar
                  arăta prost pe atâta lățime: aici „NOU" stă lângă text. */}
              {link.badge && (
                <span className="ml-2 align-middle text-[10px] font-bold tracking-wider text-primary-dark">
                  {link.badge}
                </span>
              )}
            </Link>
          ))}

          {/* Aceeași grupare ca pe desktop: pe mobil nu e dropdown, ci o secțiune
              separată cu etichetă, ca ordinea linkurilor să fie identică pe ambele. */}
          <p className="text-xs font-semibold text-gray-400 px-3 pt-4 pb-1 border-t border-border mt-2">
            Mai multe
          </p>
          {navMoreLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMobileOpen(false)}
              className={`text-base font-medium rounded-lg px-3 py-2.5 transition-colors ${
                isActive(link.href)
                  ? 'text-primary-dark bg-primary/5'
                  : 'text-gray-700 hover:text-secondary-dark hover:bg-surface'
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>

      <NoutatiModal {...noutati.modalProps} />
    </header>
  );
}
