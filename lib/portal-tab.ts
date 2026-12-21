'use client';

import { useSyncExternalStore } from 'react';

/**
 * Tabul deschis din /portal, citit din ancora din URL: bara de jos (în layout) și
 * conținutul (PortalTabs) arată mereu același lucru, iar un link din email spre
 * `#alerte` merge la fel. Pe ecran lat „alerte” și „cont” sunt aceleași setări.
 */
export type PortalTab = 'cereri' | 'alerte' | 'cont' | 'conditii';

/** Paginile firmei: aici stă bara de jos, iar butonul „Contul firmei” din antet nu mai e necesar pe telefon. */
export const arePortalNav = (pathname: string | null) => pathname === '/portal' || pathname === '/cereri';

const TAB_EVENT = 'portal-tab';

const FROM_HASH: Record<string, PortalTab> = {
  '#setari': 'alerte',
  '#alerte': 'alerte',
  '#adrese': 'cont',
  '#cont': 'cont',
  '#conditii': 'conditii',
};

const TAB_HASH: Record<PortalTab, string> = {
  cereri: '',
  alerte: '#alerte',
  cont: '#cont',
  conditii: '#conditii',
};

export const portalTabHref = (tab: PortalTab) => `/portal${TAB_HASH[tab]}`;

/** Schimbă tabul fără navigare: `replaceState`, ca „înapoi” să iasă din portal. */
export function setPortalTab(tab: PortalTab) {
  window.history.replaceState(null, '', portalTabHref(tab));
  refreshPortalTab();
}

/** După o navigare Next (`pushState`, fără niciun eveniment): tabul se recitește din ancoră. */
export const refreshPortalTab = () => window.dispatchEvent(new Event(TAB_EVENT));

function subscribe(onChange: () => void) {
  const events = [TAB_EVENT, 'hashchange', 'popstate'];
  events.forEach((e) => window.addEventListener(e, onChange));
  return () => events.forEach((e) => window.removeEventListener(e, onChange));
}

const read = (): PortalTab => FROM_HASH[window.location.hash] ?? 'cereri';

export function usePortalTab(): PortalTab {
  return useSyncExternalStore(subscribe, read, () => 'cereri');
}
