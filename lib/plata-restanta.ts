// Firma oprită până la achitarea facturilor restante: mesajele rutelor.
// Modalul e în components/portal/PlataRestantaModal.tsx, lista în lib/sheets.

/** Pentru firma logată: știe despre ce e vorba. */
export const PLATA_EROARE_CONT =
  'Accesul la cereri este blocat până la achitarea facturilor restante. Scrie-ne la contact@instalatori-fotovoltaice.ro sau sună la 0751 547 174.';

/** În formularele fără cont: nu spunem motivul, poate scrie oricine numele firmei. */
export const PLATA_EROARE_PUBLIC =
  'Nu am putut înregistra solicitarea. Scrie-ne la contact@instalatori-fotovoltaice.ro sau sună la 0751 547 174.';
