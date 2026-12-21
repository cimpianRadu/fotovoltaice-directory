'use client';

// Modalul firmei cu facturi restante (21 dec 2026), pe /portal și /cereri. Nu
// se închide: singura ieșire e „Ieși din cont”. Se pornește și se oprește din
// /admin/portal („Oprește până la plată”). Accesul real îl taie serverul
// (pagina /portal, revendicarea, urmărirea, Watt AI), modalul explică de ce.
// Pagina de sub el se blurează din globals.css (data-cont-blocat): cu
// `backdrop-filter`, textul de la marginile ecranului rămânea citibil.

import { useModalBlocant } from '@/lib/useModalBlocant';

export default function PlataRestantaModal() {
  const { panou, tineFocusul } = useModalBlocant();

  async function iesi() {
    await fetch('/api/portal/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/portal/login';
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-end justify-center bg-gray-900/80 p-0 sm:items-center sm:p-4"
      data-cont-blocat
      role="dialog"
      aria-modal="true"
      aria-labelledby="plata-titlu"
      aria-describedby="plata-text"
      onKeyDown={tineFocusul}
    >
      <div
        ref={panou}
        tabIndex={-1}
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl bg-white px-5 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl sm:px-6"
      >
        <h2 id="plata-titlu" className="text-lg font-bold leading-snug text-gray-900">
          Accesul la cereri este blocat temporar
        </h2>
        <div id="plata-text" className="mt-2 space-y-3 text-[15px] leading-relaxed text-gray-700">
          <p>
            Contul firmei tale are facturi restante. Te rugăm să le achiți, iar după ce confirmăm
            plata îți redeschidem accesul la cereri.
          </p>
          <p>
            Ai plătit deja sau ai nevoie din nou de factură? Scrie-ne sau sună-ne și rezolvăm.
          </p>
        </div>

        <a
          href="mailto:contact@instalatori-fotovoltaice.ro?subject=Facturi%20restante"
          className="mt-5 flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
        >
          Scrie-ne pe email
        </a>
        <a
          href="tel:+40751547174"
          className="mt-2 flex min-h-12 w-full items-center justify-center rounded-xl border border-border px-4 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50"
        >
          Sună la 0751 547 174
        </a>
        <button
          type="button"
          onClick={iesi}
          className="mx-auto mt-1 flex min-h-11 items-center px-3 text-sm text-gray-500 underline hover:text-gray-800"
        >
          Ieși din cont
        </button>
      </div>
    </div>
  );
}
