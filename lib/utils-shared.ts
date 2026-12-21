// Helpers "ușoare" — tipuri, formatare, filtre — fără companies.json.
// Componentele CLIENT importă de AICI (sau din lib/anre-certs), nu din lib/utils,
// ca să nu tragă directorul de firme (~300 KB) în bundle pe pagini care nu-l afișează.
// lib/utils re-exportă totul de aici, deci codul server poate importa oricare din ele.
import specializationsData from '@/data/specializations.json';
import countiesData from '@/data/counties.json';
import firmePlatforma from '@/data/firme-platforma.json';
import { hasActiveAnreCert } from '@/lib/anre-certs';

// Model simplificat (iunie 2026): listare Free + Slot Popup (carousel, infra separată
// în PartnerCarousel) + Premium. Premium = vizibilitate "peste tot" — acoperă atât
// plasarea pe județ/ANRE cât și pool-ul global. „Studiu de caz" e o ofertă de conținut,
// nu un promoTier de card.
export type PromoTier = 'free' | 'popup' | 'premium';

// Market segment a company serves. Drives the "Casă vs Firmă" split across the site.
// 'ambele' = serves both residential and commercial.
export type Segment = 'comercial' | 'rezidential' | 'ambele';

export interface CompanySocials {
  facebook?: string;
  linkedin?: string;
  instagram?: string;
  youtube?: string;
}

// Recenzie publicată pe pagina firmei. Provenance contează: o recenzie ajunsă la noi
// prin platformă (clientul a venit din /cere-oferta) nu e același lucru cu una
// transmisă de firmă. `source` e obligatoriu ca să putem eticheta onest fiecare
// recenzie în UI, iar textul se publică doar cu acordul clientului.
export type TestimonialSource = 'platforma' | 'firma';

export interface Testimonial {
  // Numele afișat, așa cum a aprobat clientul: „Maria P." sau numele firmei client.
  author: string;
  text: string;
  // ISO date (YYYY-MM-DD) — când a fost dată recenzia, nu când am publicat-o.
  date: string;
  // Nota 1-5. Opțională: multe recenzii vin ca text liber, fără notă.
  rating?: number;
  // Oraș sau județ al proiectului.
  location?: string;
  // Capacitatea instalată, când clientul o confirmă.
  projectKw?: number;
  source: TestimonialSource;
}

export interface FinancialYear {
  year: number;
  revenue: number;
  profit: number;
  employees?: number;
}

export interface Company {
  id: string;
  slug: string;
  name: string;
  cui: string;
  logo?: string;
  description: string;
  longDescription?: string;
  founded: number;
  employees: number;
  location: { city: string; county: string; address: string };
  contact: { phone: string; email: string; website: string };
  socials?: CompanySocials;
  coverage: string[];
  specializations: string[];
  certifications: string[];
  capacity: { minProjectKw: number; maxProjectKw: number; projectsCompleted: number };
  financials: {
    year: number;
    revenue: number;
    profit: number;
    // Bilanțurile ANAF pe ultimii ani, cel mai vechi primul. Scris de
    // scripts/refresh-financials.js; absent pe firmele fără date în API.
    history?: FinancialYear[];
  };
  tags: string[];
  featured: boolean;
  verified: boolean;
  promoTier?: PromoTier;
  createdAt: string;
  updatedAt: string;
  anreMatch: { societate: string; judet: string } | null;
  // Pagina firmei cu documentele publice (atestat ANRE, certificate). Doar la cererea firmei.
  documentsUrl?: string;
  // Market segment served. Defaults to 'comercial' when absent (legacy entries).
  segment?: Segment;
  // Recenzii de la clienți, publicate manual după acordul clientului. Absent pe
  // majoritatea firmelor.
  testimonials?: Testimonial[];
}

// Normalize a company's segment, treating legacy entries (no field) as commercial.
export function getCompanySegment(c: Company): Segment {
  return c.segment ?? 'comercial';
}

// Does a company belong in the given view? 'ambele' shows in both. A null/undefined
// view (no choice made yet) shows everything.
export function companyMatchesSegment(c: Company, view: Segment | null | undefined): boolean {
  if (!view) return true;
  const s = getCompanySegment(c);
  return s === 'ambele' || s === view;
}

export const PROMO_CAPS = {
  popup: 8, // max parteneri în popup carousel (infra PartnerCarousel)
  plusPerCounty: 3, // max firme Premium în „Promovate" pe pagina județului
  plusOnAnre: 5, // max firme Premium featured pe /verificare-anre
  premiumPool: 5, // max firme Premium în pool-ul global
} as const;

// Premium acoperă „peste tot": atât plasarea pe județ/ANRE (fostul Plus) cât și
// pool-ul global. Ambele helper-e întorc true pentru 'premium' — păstrate separat
// pentru claritate la punctele de plasare diferite.
export function hasPlusPlacement(c: Company): boolean {
  return c.promoTier === 'premium';
}

export function hasPremiumPlacement(c: Company): boolean {
  return c.promoTier === 'premium';
}

export type Specialization = (typeof specializationsData.specializations)[number];

export function getSpecializations(): Specialization[] {
  return specializationsData.specializations;
}

export function getSpecializationLabel(id: string): string {
  const spec = specializationsData.specializations.find((s) => s.id === id);
  return spec?.label ?? id;
}

export function getCounties(): string[] {
  return countiesData.counties;
}

// Slugurile tipProiect din LeadForm (comercial + rezidențial) → etichete de afișat.
// Folosit pe /cereri și în notificările de revendicare.
export function getProjectTypeLabel(slug: string): string {
  const labels: Record<string, string> = {
    'hala-industriala': 'Hală industrială',
    'cladire-birouri': 'Clădire de birouri',
    'parc-logistic': 'Parc logistic',
    'agricol': 'Agricol (fermă, seră, depozit)',
    'retail': 'Retail (magazin, centru comercial)',
    'hotel': 'Hotel / Pensiune',
    'institutie': 'Instituție publică',
    'casa-individuala': 'Casă individuală',
    'vila': 'Vilă',
    'casa-vacanta': 'Casă de vacanță',
    'apartament': 'Apartament / bloc',
    'altele': 'Alt tip de proiect',
  };
  return labels[slug] ?? slug;
}

// Tip acoperiș + fazare: cerute de instalatori ca să poată oferta fără un tur
// telefonic prealabil (feedback JTS Instal Construct, iulie 2026). Listele diferă
// pe segment — o hală industrială n-are șindrilă. „Panouri sandwich" stă totuși
// pe ambele: anexele și garajele pe structură metalică de la case sunt frecvente
// în rural (feedback instalator, august 2026).
export const ROOF_TYPES_REZIDENTIAL = [
  { value: 'tigla-ceramica', label: 'Țiglă ceramică sau din beton' },
  { value: 'tabla', label: 'Tablă (fălțuită sau trapezoidală)' },
  { value: 'panouri-sandwich', label: 'Panouri sandwich' },
  { value: 'terasa', label: 'Terasă / acoperiș plat cu membrană' },
  // Adăugată pe 25 aug 2026, după o cerere din Cluj: un om de la bloc care voia
  // panouri pe terasa lui a bifat „Terasă / acoperiș plat", singurul lucru care
  // semăna, iar firma citea „acoperișul blocului" — cu totul altă lucrare și
  // alte avize.
  { value: 'balcon-terasa-apartament', label: 'Balcon / terasa apartamentului' },
  { value: 'sindrila', label: 'Șindrilă bituminoasă' },
  { value: 'azbociment', label: 'Azbociment / eternit' },
  { value: 'la-sol', label: 'La sol (curte sau teren)' },
  { value: 'carport', label: 'Carport / parcare acoperită' },
  { value: 'nu-stiu', label: 'Altul / nu știu' },
] as const;

// Valorile comune celor două liste folosesc aceeași etichetă intenționat:
// ROOF_LABELS le indexează după slug, iar etichete divergente ar face afișajul
// de pe /cereri să depindă de ordinea de construire a mapei.

export const ROOF_TYPES_COMERCIAL = [
  { value: 'tabla-cutata', label: 'Tablă cutată / trapezoidală' },
  { value: 'panouri-sandwich', label: 'Panouri sandwich' },
  { value: 'terasa', label: 'Terasă / acoperiș plat cu membrană' },
  { value: 'beton', label: 'Planșeu de beton' },
  { value: 'tigla-ceramica', label: 'Țiglă ceramică sau din beton' },
  { value: 'azbociment', label: 'Azbociment / eternit' },
  { value: 'la-sol', label: 'La sol (curte sau teren)' },
  { value: 'carport', label: 'Carport / parcare acoperită' },
  { value: 'nu-stiu', label: 'Altul / nu știu' },
] as const;

export const PHASE_TYPES = [
  { value: 'monofazat', label: 'Monofazat (o fază)' },
  { value: 'trifazat', label: 'Trifazat (trei faze)' },
  { value: 'nu-stiu', label: 'Nu știu' },
] as const;

/**
 * Branșamentul electric la locul instalării, cerut de instalatori pe 18 aug
 * 2026: „unii pun cerere și nici măcar n-au branșament făcut". Fără el nu se
 * poate racorda nimic, deci schimbă complet discuția și termenul, nu doar
 * prețul. „Nu știu" e răspuns valid: pe o casă cumpărată recent chiar nu se
 * știe fără să te uiți la contract.
 */
export const CONNECTION_OPTIONS = [
  { value: 'da', label: 'Da, există branșament' },
  { value: 'nu', label: 'Nu, trebuie făcut' },
  { value: 'nu-stiu', label: 'Nu știu' },
] as const;

export function getConnectionLabel(slug: string): string {
  return CONNECTION_OPTIONS.find((o) => o.value === slug)?.label ?? slug;
}

/** Varianta scurtă, pentru cardurile din feed și pastilele din portal. */
export function getConnectionShort(slug: string): string {
  if (slug === 'da') return 'Da';
  if (slug === 'nu') return 'Nu, de făcut';
  return 'Nu știe';
}

const ROOF_LABELS: Record<string, string> = Object.fromEntries(
  [...ROOF_TYPES_REZIDENTIAL, ...ROOF_TYPES_COMERCIAL].map((o) => [o.value, o.label]),
);

export function getRoofTypeLabel(slug: string): string {
  return ROOF_LABELS[slug] ?? slug;
}

export function getPhaseLabel(slug: string): string {
  return PHASE_TYPES.find((o) => o.value === slug)?.label ?? slug;
}

// Ruta de finanțare (iulie 2026). Separă clientul care cumpără acum de cel care
// așteaptă un program, iar diferența e mare: Casa Verde Fotovoltaice nu are
// sesiune deschisă în 2026, iar ghidul pentru baterii nu era publicat la 27 iul.
// Fără câmpul ăsta, instalatorul sună la nimereală, dă peste clienți care
// așteaptă, și încetează să mai sune. Listele diferă pe segment: Casa Verde e
// pentru persoane fizice, Electric Up pentru IMM.
// „Fonduri proprii" și „caută finanțare" sunt intenționat separate: sunt doi
// clienți diferiți. Unul cumpără acum, celălalt cumpără dacă îi iese creditul,
// iar amestecate într-o singură opțiune semnalul se pierde exact acolo unde
// contează, la trimiterea cererii mai departe.
export const FINANCING_REZIDENTIAL = [
  { value: 'fonduri-proprii', label: 'Fonduri proprii' },
  { value: 'credit', label: 'Vreau finanțare sau credit' },
  // „Aștept Casa Verde (AFM)” (Casa Verde Fotovoltaice, panouri noi) scos pe
  // 16 nov 2026, cerut de Radu: programul n-are sesiune anunțată, iar opțiunea
  // doar trimitea oamenii să aștepte ceva ce nu vine. Cererile vechi își
  // păstrează eticheta (LEGACY_FINANCING_LABELS mai jos).
  // „Baterii prin AFM (am deja panouri)” scos pe 4 dec 2026, cerut de Radu:
  // înscrierea la Casa Verde Baterii s-a închis pe 25 nov, după ea au mai venit
  // 3 cereri și niciuna din 28 nov. Cine a depus deja așteaptă rezultatele; cine
  // n-a depus nu mai are la ce să se înscrie. Revine ca „Am fost aprobat” când
  // AFM publică listele.
  { value: 'nu-stiu', label: 'Nu știu încă, vreau să aflu' },
] as const;

export const FINANCING_COMERCIAL = [
  { value: 'fonduri-proprii', label: 'Fonduri proprii' },
  { value: 'credit', label: 'Vreau finanțare sau credit' },
  // „Electric Up” scos pe 4 dec 2026: nicio sesiune din mai 2024 și nicio
  // cerere care să-l aleagă din 1 sept.
  { value: 'alt-program', label: 'Alt program (Fond Modernizare, SME Eco-Tech, AFIR)' },
  { value: 'nu-stiu', label: 'Nu știu încă, vreau să aflu' },
] as const;

// Bugetul orientativ (16 sept 2026). Cerut de instalatori de fiecare dată
// (instalatorul din 19 aug, postarea Solarem din 16 sept, opțiunea „Bugetul
// clientului" din feedbackul firmelor): nu ca să dea prețul maxim, ci ca să
// aleagă componentele care încap (panouri + invertor acum, bateria mai târziu).
// Intervale, nu cifră liberă: clientul rezidențial rar știe o sumă exactă, dar
// știe în ce bandă e. Benzile rezidențiale urmăresc prețurile cu montaj din
// data/kit-prices.json (6 kW ≈ 20 mii, 10 kW ≈ 30 mii, 10 kW hibrid ≈ 46 mii).
export const BUDGET_REZIDENTIAL = [
  { value: 'sub-20k', label: 'Sub 20.000 lei' },
  { value: '20-35k', label: '20.000 – 35.000 lei' },
  { value: '35-50k', label: '35.000 – 50.000 lei' },
  { value: '50-80k', label: '50.000 – 80.000 lei' },
  { value: 'peste-80k', label: 'Peste 80.000 lei' },
  { value: 'nu-stiu', label: 'Nu știu încă' },
] as const;

export const BUDGET_COMERCIAL = [
  { value: 'sub-100k', label: 'Sub 100.000 lei' },
  { value: '100-250k', label: '100.000 – 250.000 lei' },
  { value: '250-500k', label: '250.000 – 500.000 lei' },
  { value: '500k-1m', label: '500.000 – 1.000.000 lei' },
  { value: 'peste-1m', label: 'Peste 1.000.000 lei' },
  { value: 'nu-stiu', label: 'Nu știu încă' },
] as const;

const BUDGET_LABELS: Record<string, string> = Object.fromEntries(
  [...BUDGET_REZIDENTIAL, ...BUDGET_COMERCIAL].map((o) => [o.value, o.label]),
);

/**
 * Eticheta bugetului. „Nu știu încă" se afișează „Nehotărât", nu gol: altfel
 * firma nu deosebește clientul care n-are un buget în minte de cererea veche,
 * de dinainte de 16 sept 2026, care n-a fost întrebată deloc.
 */
export function getBudgetLabel(slug: string): string {
  if (!slug) return '';
  if (slug === 'nu-stiu') return 'Nehotărât';
  return BUDGET_LABELS[slug] ?? slug;
}

// Ca la ROOF_*: valorile comune celor două liste au aceeași etichetă, altfel
// afișajul ar depinde de ordinea de construire a mapei.
// Valori care nu mai sunt în formular, dar există pe cereri vechi.
const LEGACY_FINANCING_LABELS: Record<string, string> = {
  'casa-verde': 'Aștept Casa Verde (AFM)',
  'afm-baterii': 'Baterii prin AFM (am deja panouri)',
  'electric-up': 'Electric Up',
};

const FINANCING_LABELS: Record<string, string> = {
  ...LEGACY_FINANCING_LABELS,
  ...Object.fromEntries([...FINANCING_REZIDENTIAL, ...FINANCING_COMERCIAL].map((o) => [o.value, o.label])),
};

// Etichete scurte pentru chip-uri (card /cereri, card CRM).
const FINANCING_SHORT: Record<string, string> = {
  'fonduri-proprii': 'Fonduri proprii',
  credit: 'Caută finanțare',
  'casa-verde': 'Așteaptă Casa Verde',
  'afm-baterii': 'Baterii prin AFM',
  'electric-up': 'Electric Up',
  'alt-program': 'Alt program',
  'nu-stiu': 'Nu știe încă',
};

/**
 * `ready` = cumpără pe banii lui, `credit` = cumpără dacă îi iese finanțarea,
 * `program` = depinde de o sesiune care poate să nu fie deschisă, `unknown` = nu
 * s-a lămurit. Sunt patru pentru că fiecare cere alt următor pas din partea ta.
 */
export type FinancingTone = 'ready' | 'credit' | 'program' | 'unknown';

export function getFinancingLabel(slug: string): string {
  return FINANCING_LABELS[slug] ?? slug;
}

export function getFinancingShort(slug: string): string {
  return FINANCING_SHORT[slug] ?? slug;
}

export function getFinancingTone(slug: string): FinancingTone {
  if (slug === 'fonduri-proprii') return 'ready';
  if (slug === 'credit') return 'credit';
  if (!slug || slug === 'nu-stiu') return 'unknown';
  return 'program';
}

// Baterie, stație de încărcare, termen (aug 2026) — câmpurile care fac o cerere
// „ofertabilă pe orb": fără ele, prețul variază cu zeci de mii de lei (o baterie
// dublează proiectul) iar firmele nu pot estima nimic din feedul anonimizat.
export const STORAGE_OPTIONS = [
  { value: 'da', label: 'Da, vreau și baterie' },
  { value: 'nu', label: 'Nu' },
  { value: 'nu-stiu', label: 'Nu m-am hotărât' },
] as const;

export const WALLBOX_OPTIONS = [
  { value: 'da', label: 'Da, vreau și stație' },
  { value: 'nu', label: 'Nu' },
  { value: 'nu-stiu', label: 'Nu m-am hotărât' },
] as const;

// „Mă informez" e opțiune onestă intenționat: separă clientul care cumpără de
// cel care compară prețuri, exact ca la finanțare. O cerere „mă informez" e tot
// o cerere, dar firma știe să n-o sune de trei ori pe zi.
/**
 * Ce lucrare vrea, de fapt. Adăugat pe 25 aug 2026 fiindcă feedul nu avea cum să
 * exprime „am deja panouri, vreau doar baterie": omul era obligat să scrie ceva
 * în câmpul de putere și scria orice. Un prosumator din București cu 6 kW montați
 * a trecut acolo „15", crezând că așa se încadrează la Casa Verde Baterii, iar
 * cardul îl arăta firmelor ca pe o cerere de sistem de 15 kW.
 *
 * Sunt cel puțin șase cereri de retrofit în feed (Bihor, Ilfov, Constanța,
 * Ialomița, Timiș, Brăila), iar Casa Verde Baterii abia se deschide.
 */
export const WORK_TYPES = [
  { value: 'sistem-nou', label: 'Sistem fotovoltaic nou (panouri + invertor)' },
  { value: 'doar-baterie', label: 'Doar baterie de stocare (am deja panouri)' },
  { value: 'extindere', label: 'Extindere sau modernizare a unui sistem existent' },
  // Sept 2026: al doilea om în două zile care scrisese în mesajul liber că are
  // deja invertorul și panourile cumpărate și caută doar pe cineva să i le
  // monteze. Nu e retrofit (sistemul nu există încă, deci puterea declarată e a
  // cererii), dar schimbă complet oferta: firma vinde manoperă, nu marfă.
  { value: 'doar-montaj', label: 'Am deja echipamentele, vreau doar montajul' },
] as const;

/** Eticheta scurtă, pentru cardul din /cereri unde spațiul e puțin. */
const WORK_TYPE_SHORT: Record<string, string> = {
  'sistem-nou': 'Sistem nou',
  'doar-baterie': 'Doar baterie',
  extindere: 'Extindere sistem',
  'doar-montaj': 'Doar montaj',
};

export function getWorkTypeLabel(slug: string): string {
  return WORK_TYPES.find((o) => o.value === slug)?.label ?? slug;
}

export function getWorkTypeShort(slug: string): string {
  return WORK_TYPE_SHORT[slug] ?? slug;
}

/** Lucrările pe un sistem care există deja: puterea declarată e a lui, nu a cererii. */
export function isRetrofit(tipLucrare: string): boolean {
  return tipLucrare === 'doar-baterie' || tipLucrare === 'extindere';
}

/**
 * Clientul a cumpărat deja echipamentele și cere doar manoperă. Se citește ca
 * badge pe /cereri, nu ca rând de detaliu: e primul lucru pe care o firmă
 * trebuie să-l vadă înainte să revendice, fiindcă din cerere lipsește exact
 * partea pe care mulți instalatori își fac marja.
 */
export function isDoarMontaj(tipLucrare: string): boolean {
  return tipLucrare === 'doar-montaj';
}

export const TIMELINE_OPTIONS = [
  { value: 'cat-mai-repede', label: 'Cât mai repede' },
  { value: '1-3-luni', label: 'În 1-3 luni' },
  { value: 'peste-3-luni', label: 'Peste 3 luni' },
  { value: 'ma-informez', label: 'Deocamdată mă informez' },
] as const;

/** Clientul a ales „Deocamdată mă informez” la termen. Atât a spus: dacă vrea
 *  sau nu o ofertă acum decide firma care sună, nu noi. */
export function isSeInformeaza(termen: string): boolean {
  return termen === 'ma-informez';
}

/**
 * „Ce vă lipsește ca să mergeți mai departe?", întrebat DOAR celor care au
 * bifat „mă informez", la pasul 5, după trimitere (14 sept 2026). Din 64 de
 * cereri intrate după 18 aug, 18 aveau termenul ăsta și 12 dintre ele așteptau
 * un program de finanțare: nu erau curioși, așteptau Casa Verde Baterii.
 * Răspunsul decide ce primește omul de la platformă (emailul de întâmpinare) și
 * ce vede firma pe card, ca să știe dacă merită un telefon scurt sau deloc.
 */
export const BLOCAJ_OPTIONS = [
  { value: 'astept-program', label: 'Aștept să se deschidă programul de finanțare' },
  { value: 'pret', label: 'Nu știu cât ar costa, vreau un preț orientativ' },
  { value: 'merita', label: 'Nu știu dacă merită pentru consumul meu' },
  { value: 'buget', label: 'Nu am bugetul acum, mă interesează finanțarea' },
  { value: 'ce-sistem', label: 'Vreau să înțeleg ce sistem mi se potrivește' },
  { value: 'altceva', label: 'Altceva' },
] as const;

export type Blocaj = (typeof BLOCAJ_OPTIONS)[number]['value'];

export function isBlocaj(s: string): s is Blocaj {
  return BLOCAJ_OPTIONS.some((o) => o.value === s);
}

export function getBlocajLabel(slug: string): string {
  return BLOCAJ_OPTIONS.find((o) => o.value === slug)?.label ?? slug;
}

/** Ce vede firma pe card, sub badge-ul „Se informează": scurt, la persoana a treia. */
const BLOCAJ_SHORT: Record<string, string> = {
  'astept-program': 'așteaptă programul de finanțare',
  pret: 'vrea un preț orientativ',
  merita: 'nu știe dacă merită',
  buget: 'nu are bugetul acum',
  'ce-sistem': 'vrea să înțeleagă ce sistem i se potrivește',
  altceva: 'are alt motiv',
};

export function getBlocajShort(slug: string): string {
  return BLOCAJ_SHORT[slug] ?? '';
}

/**
 * „Ce vreți să rezolvați?", obligatoriu la pasul 5, după trimitere (17 sept
 * 2026). Din feedbackul Stromline: firmele pierd timp pe cereri cu așteptări
 * nerealiste (curent iarna, fără rețea, din 3-4 panouri). Nu blocăm pe nimeni:
 * firma vede pe card ce vrea omul, iar cine bifează „deloc de rețea" află din
 * hint ce implică. Mai multe bife posibile; în Sheet, slugurile cu „; ".
 */
export const SCOP_OPTIONS = [
  { value: 'factura', label: 'O factură mai mică la curent', short: 'factură mai mică' },
  { value: 'backup', label: 'Să am curent când se ia de la rețea', short: 'curent când pică rețeaua' },
  { value: 'independenta', label: 'Să nu mai depind deloc de rețea', short: 'independență totală de rețea' },
  {
    value: 'consumatori',
    label: 'Să încarc mașina electrică sau să alimentez o pompă de căldură',
    short: 'mașină electrică sau pompă de căldură',
  },
  { value: 'altceva', label: 'Altceva', short: 'altceva' },
] as const;

export const SCOP_INDEPENDENTA_HINT =
  'Înseamnă baterii mari și un sistem mai scump decât unul legat la rețea. Instalatorul vă spune ce e realist pentru consumul dumneavoastră.';

/** Slugurile valide, în ordinea din listă, fără dubluri. Acceptă „a; b" sau un array. */
export function parseScop(raw: string | readonly string[]): string[] {
  const parts = typeof raw === 'string' ? raw.split(';') : raw;
  const set = new Set(parts.map((s) => s.trim()));
  return SCOP_OPTIONS.map((o) => o.value).filter((v) => set.has(v));
}

/**
 * Eticheta scurtă pentru card, portal, CRM și emailuri. `detalii` (textul de la
 * „Altceva") se pune doar unde e privat: pe feedul public rămâne „altceva".
 */
export function getScopLabel(raw: string, detalii = ''): string {
  return parseScop(raw)
    .map((v) => {
      if (v === 'altceva' && detalii.trim()) return detalii.trim();
      return SCOP_OPTIONS.find((o) => o.value === v)?.short ?? v;
    })
    .join(', ');
}

/**
 * Programul pe care îl așteaptă, după ruta de finanțare bifată. Numele apare în
 * emailurile către client și în subtitlul de pe card; gol dacă finanțarea nu e
 * un program.
 */
export function getProgramName(finantare: string): string {
  switch (finantare) {
    case 'afm-baterii':
      return 'Casa Verde Baterii';
    case 'casa-verde':
      return 'Casa Verde Fotovoltaice';
    case 'alt-program':
      return 'programul de finanțare';
    default:
      return '';
  }
}

// „Cât depinde proiectul de finanțare?” (16 nov 2026, varianta A aleasă de
// Radu). Întrebată doar la finanțările prin program, unde firmele ocoleau
// cererile: 0,26 preluări pe cerere față de 1,39 la banii proprii (13 nov).
// „Îl fac oricum” înseamnă un client care cumpără și fără sesiune, deci o
// cerere bună de sunat acum; pe card devine „Face și fără finanțare”.
export const PROGRAM_FINANCING: readonly string[] = ['casa-verde', 'afm-baterii', 'electric-up', 'alt-program'];

export function isProgramFinancing(finantare: string): boolean {
  return PROGRAM_FINANCING.includes((finantare || '').trim());
}

export const DEPENDENTA_OPTIONS = [
  { value: 'oricum', label: 'Îl fac oricum, finanțarea ar fi un bonus' },
  { value: 'doar-cu', label: 'Îl fac doar dacă primesc finanțarea' },
  { value: 'nehotarat', label: 'Încă nu m-am hotărât' },
] as const;

const DEPENDENTA_VALUES: readonly string[] = DEPENDENTA_OPTIONS.map((o) => o.value);

/** Valoarea curată sau gol: doar cele trei sluguri, și doar la finanțare prin program. */
export function cleanDependenta(value: string | undefined, finantare: string | undefined): string {
  const v = (value || '').trim();
  return isProgramFinancing(finantare || '') && DEPENDENTA_VALUES.includes(v) ? v : '';
}

/** Întrebarea din formular, cu numele programului ales. */
export function dependentaQuestion(finantare: string): string {
  const program =
    finantare === 'afm-baterii' || finantare === 'casa-verde'
      ? 'AFM'
      : finantare === 'electric-up'
        ? 'Electric Up'
        : 'programului';
  return `Cât depinde proiectul de finanțarea ${program}?`;
}

/** Pe cardul firmei: doar răspunsurile care spun ceva; „nehotărât” nu are etichetă. */
export function getDependentaLabel(slug: string): string {
  if (slug === 'oricum') return 'Face și fără finanțare';
  if (slug === 'doar-cu') return 'Doar cu finanțare';
  return '';
}

/**
 * Invertorul pe care îl are deja clientul, la „doar baterie” și extindere
 * (19 nov 2026, cerut de Greenseiro). Schimbă mult costul: pe un invertor care
 * nu e hibrid bateria cere un invertor nou sau unul de baterie (AC-coupled), iar
 * la Casa Verde Baterii invertorul hibrid nu e cheltuială eligibilă.
 * Coloanele BE (tipul: hibrid / nu-hibrid / nu-stiu / fara), BF (marca și modelul) și BG (cine l-a spus: formular / watt).
 */
export const INVERTOR_OPTIONS = [
  { value: 'hibrid', label: 'Hibrid (are intrare pentru baterie)' },
  { value: 'nu-hibrid', label: 'Nu e hibrid (doar pentru panouri)' },
  { value: 'nu-stiu', label: 'Nu știu' },
  // Cine vrea o baterie fără panouri (backup la pană de curent) nu trebuie
  // blocat de întrebare (Radu, 19 nov 2026).
  { value: 'fara', label: 'Nu am invertor' },
] as const;

const INVERTOR_VALUES: readonly string[] = INVERTOR_OPTIONS.map((o) => o.value);

/**
 * Unde întrebăm de invertorul existent: la „doar baterie” și extindere, și la
 * orice cerere cu finanțare „Baterii prin AFM” (Radu, 19 nov 2026): Casa Verde
 * Baterii e pentru prosumatori, deci omul are de regulă deja un sistem, chiar
 * dacă a ales „sistem nou” la lucrare.
 */
export function cereInvertor(tipLucrare: string | undefined, finantare: string | undefined): boolean {
  return isRetrofit((tipLucrare || '').trim()) || (finantare || '').trim() === 'afm-baterii';
}

/** Tipul curat sau gol: doar slugurile din listă, și doar unde întrebăm (cereInvertor). */
export function cleanInvertorTip(value: string | undefined, tipLucrare: string | undefined, finantare?: string): string {
  const v = (value || '').trim();
  return cereInvertor(tipLucrare, finantare) && INVERTOR_VALUES.includes(v) ? v : '';
}

/** Marca și modelul, text liber scurt, pe un rând. */
export function cleanInvertorModel(value: string | undefined, tipLucrare: string | undefined, finantare?: string): string {
  if (!cereInvertor(tipLucrare, finantare)) return '';
  return (value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Pe cardul firmei: „Hibrid”, „Nu e hibrid”, „Tip necunoscut”. */
export function getInvertorShort(slug: string): string {
  if (slug === 'hibrid') return 'Hibrid';
  if (slug === 'nu-hibrid') return 'Nu e hibrid';
  if (slug === 'nu-stiu') return 'Tip necunoscut';
  if (slug === 'fara') return 'Nu are';
  return '';
}

/** „Hibrid · Huawei SUN2000-6KTL”, sau doar una din ele; gol când nu știm nimic. */
export function getInvertorLabel(tip: string, model: string): string {
  const t = getInvertorShort(tip);
  const m = (model || '').trim();
  if (m && tip === 'nu-stiu') return m;
  return [t, m].filter(Boolean).join(' · ');
}

/** Răspunsurile posibile ale clientului la check-in-ul de 30 de zile. */
export const CLIENT_RESPONSES = ['gata', 'astept', 'renunt'] as const;
export type ClientResponse = (typeof CLIENT_RESPONSES)[number];

// Intervalul în care clientul vrea să fie sunat (aug 2026). Nu e un detaliu de
// proiect, e singura variabilă din formular care atinge direct problema
// măsurată: din cei 7 clienți întrebați dacă i-a sunat vreo firmă, 5 au spus nu.
// Un om sunat când poate răspunde e un om care răspunde.
// Scos din formular pe 4 dec 2026 (cerut de Radu, pasul de contact cere doar ce
// folosește firma). Lista rămâne pentru etichetele cererilor vechi.
export const CALL_WINDOW_OPTIONS = [
  { value: 'dimineata', label: 'Dimineața (9-12)' },
  { value: 'dupa-amiaza', label: 'După-amiaza (12-17)' },
  { value: 'seara', label: 'Seara (17-20)' },
  { value: 'oricand', label: 'Oricând' },
] as const;

/**
 * „Cum ai aflat de noi?", întrebat firmelor la revendicare și la listare (din
 * 7 sept 2026). Atribuirea automată (`lib/attribution.ts`) spune de unde a venit
 * sesiunea, dar nu și de ce: o firmă care intră „direct" a putut afla de la un
 * alt instalator, dintr-un telefon de-al nostru sau dintr-un reel văzut cu o
 * săptămână în urmă. Opțional peste tot: e o întrebare, nu o condiție.
 */
export const FIRM_SOURCE_OPTIONS = [
  { value: 'facebook', label: 'Facebook / Instagram' },
  { value: 'google', label: 'Căutare Google' },
  { value: 'email', label: 'Email de la noi' },
  { value: 'telefon', label: 'Telefon / WhatsApp de la noi' },
  { value: 'recomandare', label: 'Recomandare (instalator, client)' },
  { value: 'altceva', label: 'Altceva' },
] as const;

export type FirmSource = (typeof FIRM_SOURCE_OPTIONS)[number]['value'];

export function isFirmSource(value: string): value is FirmSource {
  return FIRM_SOURCE_OPTIONS.some((o) => o.value === value);
}

export function getFirmSourceLabel(slug: string): string {
  return FIRM_SOURCE_OPTIONS.find((o) => o.value === slug)?.label ?? slug;
}

export function getCallWindowLabel(slug: string): string {
  return CALL_WINDOW_OPTIONS.find((o) => o.value === slug)?.label ?? slug;
}

const YES_NO_LABELS: Record<string, string> = {
  da: 'Da',
  nu: 'Nu',
  'nu-stiu': 'Nehotărât',
};

export function getYesNoLabel(slug: string): string {
  return YES_NO_LABELS[slug] ?? slug;
}

export function getTimelineLabel(slug: string): string {
  return TIMELINE_OPTIONS.find((o) => o.value === slug)?.label ?? slug;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('ro-RO', {
    style: 'currency',
    currency: 'RON',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNumber(num: number): string {
  return new Intl.NumberFormat('ro-RO').format(num);
}

// Vârsta unei cereri în zile CALENDARISTICE pe ora României, nu în ferestre
// glisante de 24h: o cerere de ieri seara e „ieri" din prima clipă a zilei de
// azi, nu abia după ce trec 24 de ore de la trimitere. en-CA dă „YYYY-MM-DD",
// pe care Date.parse îl citește ca miezul nopții UTC, deci diferența e mereu
// un multiplu exact de zile.
const RO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function calendarAgeDays(iso: string, now: Date = new Date()): number {
  const midnight = (d: Date) => Date.parse(RO_DAY.format(d));
  return Math.round((midnight(now) - midnight(new Date(iso))) / 86_400_000);
}

export function cerereAgeLabel(days: number): string {
  if (days <= 0) return 'azi';
  if (days === 1) return 'ieri';
  return `acum ${days} zile`;
}

const RO_MONTHS_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];

export function formatShortDate(iso: string | undefined | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  const year = m[1];
  const month = RO_MONTHS_SHORT[parseInt(m[2], 10) - 1];
  const day = parseInt(m[3], 10);
  return `${day} ${month} ${year}`;
}

// Fuzzy-match a company by name: diacritic-insensitive, token-based substring match,
// ignoring common legal suffixes (S.R.L., S.A.). Returns true if every token in the
// normalized query appears as a substring of the normalized candidate.
export function normalizeCompanyName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(s\.?r\.?l\.?|s\.?a\.?)\b/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fuzzyMatchCompanyName(name: string, query: string): boolean {
  const q = normalizeCompanyName(query);
  if (!q) return true;
  const n = normalizeCompanyName(name);
  const tokens = q.split(' ').filter(Boolean);
  return tokens.every((t) => n.includes(t));
}

export function getCertificationLabel(cert: string): string {
  const labels: Record<string, string> = {
    'ANRE-C2A': 'ANRE C2A',
    'ANRE-B': 'ANRE B',
    'ISO-9001': 'ISO 9001',
    'ISO-14001': 'ISO 14001',
    'ISO-45001': 'ISO 45001',
    'ISO-27001': 'ISO 27001',
    'ISO-37001': 'ISO 37001',
    'ISO-50001': 'ISO 50001',
  };
  return labels[cert] ?? cert;
}

export function getCertificationDescription(cert: string): string {
  const descriptions: Record<string, string> = {
    'ANRE-C2A': 'Atestat pentru executare linii electrice aeriene/subterane de 0,4–20 kV, posturi de transformare de până la 20 kV și partea de medie tensiune a stațiilor. Include competențele Be, Bi, A1 și A2. Necesar când racordarea se face în medie tensiune.',
    'ANRE-B': 'Atestat pentru proiectare și executare instalații electrice și branșamente la 0,4 kV (joasă tensiune). Acoperă instalația clădirii și racordarea în joasă tensiune.',
    'ISO-9001': 'Sistem de management al calității conform standardului internațional ISO 9001.',
    'ISO-14001': 'Sistem de management de mediu conform standardului internațional ISO 14001.',
    'ISO-45001': 'Sistem de management al sănătății și securității ocupaționale conform ISO 45001.',
    'ISO-27001': 'Sistem de management al securității informației conform standardului internațional ISO 27001.',
    'ISO-37001': 'Sistem de management anti-mită conform standardului internațional ISO 37001.',
    'ISO-50001': 'Sistem de management al energiei conform standardului internațional ISO 50001.',
  };
  return descriptions[cert] ?? '';
}

export function isAnreCertification(cert: string): boolean {
  return cert.startsWith('ANRE-');
}

export function getTagLabel(tag: string): string {
  const labels: Record<string, string> = {
    'experienta-10-ani': 'Experiență 10+ ani',
    'proiecte-mari': 'Proiecte mari (>500kW)',
    'mentenanta-inclusa': 'Mentenanță inclusă',
    'finantare-disponibila': 'Finanțare disponibilă',
    'garantie-extinsa': 'Garanție extinsă',
    'monitorizare-inclusa': 'Monitorizare inclusă',
    'pv-rezidential': 'Fotovoltaice rezidențiale',
    'pv-comercial': 'Fotovoltaice comerciale',
    'pv-industrial': 'Fotovoltaice industriale',
    'stocare-baterii': 'Stocare cu baterii',
    'statii-incarcare-ev': 'Stații de încărcare EV',
    'casa-verde': 'Dosare Casa Verde',
    proiectare: 'Proiectare',
    'partener-huawei': 'Partener Huawei',
    'partener-goodwe': 'Partener oficial GoodWe',
    'electric-up': 'Dosare Electric Up',
    'instalatii-electrice': 'Instalații electrice',
    'curenti-slabi': 'Curenți slabi',
    'sisteme-securitate': 'Sisteme de securitate',
    'detectie-incendiu': 'Detecție incendiu',
    'retele-voce-date': 'Rețele voce-date',
    automatizari: 'Automatizări porți și bariere',
    'bransamente-electrice': 'Branșamente electrice',
  };
  return labels[tag] ?? tag;
}

export function filterCompanies(
  companies: Company[],
  filters: {
    county?: string;
    specialization?: string;
    minCapacity?: number;
    certification?: string;
    tag?: string;
    search?: string;
  }
): Company[] {
  return companies.filter((company) => {
    if (filters.county && company.location.county !== filters.county) {
      return false;
    }
    if (
      filters.specialization &&
      !company.specializations.includes(filters.specialization)
    ) {
      return false;
    }
    if (
      filters.minCapacity &&
      company.capacity.maxProjectKw < filters.minCapacity
    ) {
      return false;
    }
    if (filters.certification) {
      if (filters.certification.startsWith('ANRE-')) {
        const code = filters.certification.replace(/^ANRE-/, '');
        if (!hasActiveAnreCert(company.anreMatch, code)) return false;
      } else if (!company.certifications.includes(filters.certification)) {
        return false;
      }
    }
    if (filters.tag && !company.tags.includes(filters.tag)) {
      return false;
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      return (
        company.name.toLowerCase().includes(q) ||
        company.description.toLowerCase().includes(q) ||
        company.location.city.toLowerCase().includes(q) ||
        company.location.county.toLowerCase().includes(q)
      );
    }
    return true;
  });
}

const PE_PLATFORMA = new Set<string>(firmePlatforma.slugs);

/**
 * Firma are cont activ în /portal și primește cereri prin platformă. Lista o
 * scrie `scripts/generate-firme-platforma.mjs` (din Sheets), la cerere.
 */
export function isPePlatforma(slug: string): boolean {
  return PE_PLATFORMA.has(slug);
}

export function sortCompanies(
  companies: Company[],
  sortBy: string
): Company[] {
  const sorted = [...companies];
  switch (sortBy) {
    case 'projects':
      return sorted.sort(
        (a, b) => b.capacity.projectsCompleted - a.capacity.projectsCompleted
      );
    case 'founded':
      return sorted.sort((a, b) => a.founded - b.founded);
    case 'capacity':
      return sorted.sort(
        (a, b) => b.capacity.maxProjectKw - a.capacity.maxProjectKw
      );
    case 'newest':
      return sorted.sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
    default:
      // Relevanța: întâi firmele cu cont în portal, cu care lucrăm (19 nov 2026,
      // cerut de Radu), apoi featured, verificate, după proiecte.
      return sorted.sort((a, b) => {
        const pa = isPePlatforma(a.slug);
        const pb = isPePlatforma(b.slug);
        if (pa !== pb) return pa ? -1 : 1;
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        if (a.verified !== b.verified) return a.verified ? -1 : 1;
        return b.capacity.projectsCompleted - a.capacity.projectsCompleted;
      });
  }
}

export function slugifyCounty(county: string): string {
  return county
    .toLowerCase()
    .replace(/ă/g, 'a')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/ș/g, 's')
    .replace(/ț/g, 't')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function getCountyBySlug(slug: string): string | undefined {
  return countiesData.counties.find((c) => slugifyCounty(c) === slug);
}

export function slugifyCity(city: string): string {
  return city
    .toLowerCase()
    .replace(/ă/g, 'a')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/ș/g, 's')
    .replace(/ț/g, 't')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// Major cities that get dedicated pages (enough search volume)
export const MAJOR_CITIES = [
  'București', 'Cluj-Napoca', 'Timișoara', 'Iași', 'Brașov', 'Craiova', 'Sibiu', 'Oradea',
] as const;

/**
 * Reședințele de județ care au pagină de oraș (16 dec 2026). ChatGPT citează la „firme de panouri
 * în Pitești” pagina al cărei titlu sună ca întrebarea; aveam doar cele 8 orașe mari și pierdeam
 * în rest. Ilfov n-are reședință cu căutări proprii, deci lipsește.
 */
export const CITY_PAGES: Record<string, string> = {
  'Alba Iulia': 'Alba', Arad: 'Arad', Pitești: 'Argeș', Bacău: 'Bacău', Oradea: 'Bihor',
  Bistrița: 'Bistrița-Năsăud', Botoșani: 'Botoșani', Brăila: 'Brăila', Brașov: 'Brașov',
  București: 'București', Buzău: 'Buzău', Călărași: 'Călărași', Reșița: 'Caraș-Severin',
  'Cluj-Napoca': 'Cluj', Constanța: 'Constanța', 'Sfântu Gheorghe': 'Covasna', Târgoviște: 'Dâmbovița',
  Craiova: 'Dolj', Galați: 'Galați', Giurgiu: 'Giurgiu', 'Târgu Jiu': 'Gorj', 'Miercurea Ciuc': 'Harghita',
  Deva: 'Hunedoara', Slobozia: 'Ialomița', Iași: 'Iași', 'Baia Mare': 'Maramureș',
  'Drobeta-Turnu Severin': 'Mehedinți', 'Târgu Mureș': 'Mureș', 'Piatra Neamț': 'Neamț', Slatina: 'Olt',
  Ploiești: 'Prahova', Zalău: 'Sălaj', 'Satu Mare': 'Satu Mare', Sibiu: 'Sibiu', Suceava: 'Suceava',
  Alexandria: 'Teleorman', Timișoara: 'Timiș', Tulcea: 'Tulcea', Vaslui: 'Vaslui',
  'Râmnicu Vâlcea': 'Vâlcea', Focșani: 'Vrancea',
};

/** Orașul cu pagină după slug („piatra-neamt” → „Piatra Neamț”). */
export function getCityPageBySlug(slug: string): string | undefined {
  return Object.keys(CITY_PAGES).find((c) => slugifyCity(c) === slug);
}

/** Reședința de județ cu pagină, dacă există („Argeș” → „Pitești”). */
export function getCountySeat(county: string): string | undefined {
  return Object.keys(CITY_PAGES).find((c) => CITY_PAGES[c] === county);
}

/** Taie un meta description la limita de afișare din SERP, pe graniță de cuvânt. */
export function clampMeta(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if ([...clean].length <= max) return clean;
  const cut = [...clean].slice(0, max - 1).join('');
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:.\-–—]+$/, '') + '…';
}

export const SITE_NAME = 'Instalatori Fotovoltaice România';
export const SITE_URL = 'https://instalatori-fotovoltaice.ro';
export const SITE_DESCRIPTION =
  'Platforma prin care proprietarii de case și firmele primesc oferte de la instalatori de panouri fotovoltaice verificați din România.';
