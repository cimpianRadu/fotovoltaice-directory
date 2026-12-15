'use client';

import { usePathname } from 'next/navigation';

/**
 * Ascunde elementele de site public (header, footer, popup de ofertă, banner de
 * sponsor) pe rutele de admin. Panourile interne au propriul lor cadru, iar
 * popup-urile acopereau exact coloanele de lucru din CRM.
 */
export default function PublicChrome({
  children,
  floating = false,
}: {
  children: React.ReactNode;
  /** Elemente plutitoare (popup, casete în colț, pastile). Pe pagina de
   * previzualizare a unui partener acopereau reclama lui și arătau alt partener. */
  floating?: boolean;
}) {
  const pathname = usePathname();
  if (pathname?.startsWith('/admin')) return null;
  if (floating && pathname?.startsWith('/previzualizare')) return null;
  return <>{children}</>;
}
