import { run } from '@zootools/email-spell-checker';

// Greșeala de domeniu dintr-un email („gmial.com”, „iahoo.com”), cu biblioteca
// standard (urmașa lui mailcheck). Se încarcă leneș, din useEmailTypo.
//
// Propunem DOAR furnizorii de mai jos. Cu setările implicite ale bibliotecii,
// domeniile bune ale firmelor ar fi „corectate” (probat pe 14 dec 2026 pe cele
// 259 de domenii din cereri, revendicări și fișe: „.solar” devenea „.so”).
// Fără domenii scurte în listă (me.com, live.com, msn.com): seamănă cu prea multe.
const PROVIDERS = [
  'gmail.com',
  'yahoo.com',
  'yahoo.ro',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'protonmail.com',
];

// Furnizorii mari au și domenii de țară: yahoo.es sau hotmail.it sunt bune.
const COUNTRY_TLDS = [
  'com', 'ro', 'es', 'it', 'fr', 'de', 'at', 'be', 'nl', 'gr', 'hu', 'pl', 'pt',
  'ie', 'ch', 'se', 'dk', 'no', 'ca', 'co.uk', 'com.au', 'com.tr', 'co.il',
];

// Există și seamănă cu unul din listă.
const REAL = new Set(['email.com', 'mail.com', 'gmx.com', 'googlemail.com']);

/** Adresa propusă, sau '' dacă emailul pare bun (ori nu știm să-l corectăm). */
export function suggestEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  const domain = email.split('@')[1];
  if (!domain || REAL.has(domain)) return '';
  const found = run({
    email,
    domains: PROVIDERS,
    secondLevelDomains: ['yahoo', 'hotmail', 'outlook'],
    topLevelDomains: COUNTRY_TLDS,
  });
  return found && PROVIDERS.includes(found.domain) ? found.full : '';
}
