// Partea fără rețea a istoricului de prețuri: citește numere, verifică dovezi,
// normalizează TVA-ul, așază ofertele pe pachete. Testele: istoric-preturi.test.mjs.

/** „18.250,00”, „18,250.00”, „18 250”, „18250” → 18250. Null dacă nu e număr. */
export function citesteNumar(text) {
  let s = String(text).replace(/[\s  ]/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const punct = s.lastIndexOf('.');
  const virgula = s.lastIndexOf(',');
  const ultim = Math.max(punct, virgula);
  if (ultim !== -1) {
    const dupa = s.length - ultim - 1;
    const areAmbele = punct !== -1 && virgula !== -1;
    const sep = s[ultim];
    const deMaiMulteOri = s.split(sep).length > 2;
    // Trei cifre după un singur fel de separator = mii, nu zecimale.
    const zecimal = areAmbele ? !deMaiMulteOri : dupa !== 3 && !deMaiMulteOri;
    s = zecimal
      ? `${s.slice(0, ultim).replace(/[.,]/g, '')}.${s.slice(ultim + 1)}`
      : s.replace(/[.,]/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Toate numerele scrise în pagină, ca să verificăm că un preț chiar apare. */
export function numereDinPagina(markdown) {
  const out = new Set();
  const curat = markdown.replace(/\\/g, '').replace(/&nbsp;/g, ' ');
  for (const m of curat.replace(/\b\d{1,2}\.\d{1,2}\.20\d{2}\b/g, ' ').matchAll(/\d{1,3}(?:[   ]\d{3})+(?:[.,]\d{1,2})?|\d[\d.,]*\d|\d/g)) {
    const n = citesteNumar(m[0].replace(/[.,]+$/, ''));
    if (n !== null) out.add(n);
    // „1 12.099” scris lipit de altă cifră: încercăm și ultima bucată.
    const bucati = m[0].split(/[   ]/);
    if (bucati.length > 1) for (const b of bucati) { const x = citesteNumar(b); if (x !== null) out.add(x); }
  }
  return out;
}

const simplu = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** Citatul vorbește despre montaj (nu doar apare în pagină)? */
export function vorbesteDespreMontaj(citat) {
  return /montaj|monteaz|montam|instal|manoper|la cheie|punere in functiune|punerea in functiune/.test(simplu(citat));
}

/** Citatul dat ca dovadă chiar apare în pagină? */
export function dovadaApare(citat, paginaSimpla) {
  // Fără spații: pagina scrie des „32.377,69RON”, iar citatul „32.377,69 RON”.
  const c = simplu(citat).replace(/ /g, '');
  return c.length >= 5 && paginaSimpla.replace(/ /g, '').includes(c);
}

/**
 * Ce spune chiar citatul despre TVA, fără să credem eticheta pusă la extragere.
 * Un citat cu alt preț („Fără TVA: 32.377,69”, lângă 39.177) descrie prețul
 * acela, nu pe al nostru: atunci hotărăște calculul, iar dacă nu se potrivește
 * nicio cotă, rămâne null.
 */
export function tvaDinCitat(citat, pret, cotaLuna) {
  const text = String(citat ?? '');
  const t = simplu(text);
  const altele = [...numereDinPagina(text)].filter((n) => n >= 500 && !(Number.isInteger(n) && n >= 2020 && n <= 2040) && Math.abs(n - pret) > 1);
  if (altele.length) {
    const aproape = (a, b) => Math.abs(a - b) <= 2;
    if (altele.some((n) => aproape(n * (1 + cotaLuna), pret))) return 'inclus';
    if (altele.some((n) => aproape(pret * (1 + cotaLuna), n))) return 'exclus';
    if (![...numereDinPagina(text)].some((n) => Math.abs(n - pret) <= 1)) return null;
  }
  const exclus = /fara tva|\+ ?tva|plus tva|nu (contine|include) tva|nu includ tva|exclusiv tva|tva neinclus/.test(t) || /\+\s*(\d+\s*%\s*)?TVA/i.test(text);
  const inclus = /(cu|include|includ|contine|incluzand) (si )?(\d+% )?tva|tva (de )?(\d+ ?%? )?(este |e |sunt )?(inclus|incluse|inclusa)|tva si montaj(ul)? incluse|include montajul si tva|includ(e)? [a-z0-9 ]{0,60}tva|tva \d+%? inclus/.test(t) && !/nu (contine|include|includ) tva/.test(t);
  if (exclus === inclus) return null;
  return inclus ? 'inclus' : 'exclus';
}

export const simplifica = simplu;

/**
 * Pachetele urmărite. `null` = se păstrează, dar nu intră în niciun pachet.
 * Cele cu și fără invertor nu se amestecă: prețul diferă cu mii de lei.
 */
export function alegePachet({ panouri, baterie, invertor, kwp, kwh }) {
  if (panouri && kwp) {
    const marime = kwp >= 4.5 && kwp <= 6.5 ? '5kw' : kwp >= 9 && kwp <= 11.5 ? '10kw' : null;
    if (!marime) return null;
    if (!baterie) return `sistem-${marime}`;
    if (!kwh) return null;
    const b = marimeBaterie(kwh);
    return b ? `sistem-${marime}-baterie-${b}` : null;
  }
  if (!panouri && baterie && kwh) {
    const b = marimeBaterie(kwh);
    return b ? `baterie-${b}${invertor ? '-invertor' : ''}` : null;
  }
  return null;
}

function marimeBaterie(kwh) {
  if (kwh >= 9.5 && kwh <= 10.9) return '10kwh';
  if (kwh >= 15 && kwh <= 16.9) return '16kwh';
  return null;
}

/**
 * Prețul fără TVA și prețul la cota lunii. Un preț pe care nu-l putem aduce la
 * aceeași bază rămâne null și nu intră în nicio cifră.
 */
export function normalizeaza({ pret, montajSeparat = 0, curs = 1, tva, cotaAfisata, cotaLuna }) {
  const lei = (pret + (montajSeparat || 0)) * curs;
  let faraTva;
  if (tva === 'exclus') faraTva = lei;
  else if (tva === 'inclus') faraTva = lei / (1 + (cotaAfisata ?? cotaLuna));
  else return { faraTva: null, cuTva: null };
  return { faraTva: rotund(faraTva), cuTva: rotund(faraTva * (1 + cotaLuna)) };
}

const rotund = (n) => Math.round(n * 100) / 100;

/**
 * Prețul apare în pagină doar ca sumă plătită de client sau de AFM, nu ca preț
 * total? („Plătești tu 10.700 … Plătește AFM 10.700 … Preț total 21.400”.)
 */
export function doarContributie(pret, markdown) {
  const text = markdown.replace(/[*_\\~]/g, '').replace(/\s+/g, ' ');
  let total = 0;
  let contributii = 0;
  for (const m of text.matchAll(/\d[\d.,]*\d/g)) {
    if (citesteNumar(m[0].replace(/[.,]+$/, '')) !== pret) continue;
    total++;
    // Doar textul de după suma dinainte: ea poate avea altă etichetă.
    const inainte = simplu(text.slice(Math.max(0, m.index - 60), m.index).split(/\d/).pop());
    const eticheta = /(platesti|platiti|plateste|contributi[ae]|aport|afm|finantare|subventie|rata|economi)/.test(inainte) && !/pret total|valoare totala/.test(inainte);
    const dupa = simplu(text.slice(m.index + m[0].length, m.index + m[0].length + 30));
    const etichetaDupa = /^(lei |ron )?(contributia|aportul)/.test(dupa);
    // Contribuția + banii AFM = prețul total, toate trei scrise una lângă alta.
    const fereastra = text.slice(Math.max(0, m.index - 110), m.index + m[0].length + 110);
    const vecine = [...numereDinPagina(fereastra)].filter((n) => n >= 3000);
    const suma = vecine.some((afm) => (afm === 15000 || /afm/i.test(fereastra)) && vecine.includes(pret + afm));
    if (eticheta || etichetaDupa || suma) contributii++;
  }
  return total > 0 && total === contributii;
}

/** Aceeași ofertă, luna asta și luna viitoare: numele fără zgomot + mărimile. */
export function cheieOferta(o) {
  return [simplu(o.nume), o.kwp ?? '', o.kwh ?? ''].join('|').slice(0, 300);
}

/**
 * O ofertă din extragere → rândul pentru bază. `sursa` aduce ce a verificat un om
 * pe pagină; în rest se crede doar ce are dovadă în textul paginii.
 */
export function evalueazaOferta(o, { sursa, numere, paginaSimpla, markdown = '', cotaLuna, curs }) {
  const motive = [];
  const pret = Number(o.pret);
  const montajSeparat = Number(o.pretMontajSeparat) > 0 ? Number(o.pretMontajSeparat) : null;
  const moneda = /eur|€/i.test(o.moneda ?? '') ? 'EUR' : 'RON';
  const arePanouri = !!o.arePanouri && !sursa.fara_panouri;
  const kwp = arePanouri && Number(o.kwp) > 0 ? Number(o.kwp) : null;
  const kwh = Number(o.kwh) > 0 ? Number(o.kwh) : null;

  if (!numere.has(pret)) motive.push('prețul nu apare în pagină');
  else if (doarContributie(pret, markdown)) motive.push('contribuție, nu preț total');
  if (sursa.moneda && sursa.moneda !== moneda) motive.push('altă monedă');
  if (montajSeparat && !numere.has(montajSeparat)) motive.push('prețul montajului nu apare în pagină');

  let tva = sursa.tva ?? null;
  if (!tva && dovadaApare(o.tvaDovada, paginaSimpla)) {
    const spune = tvaDinCitat(o.tvaDovada, pret, cotaLuna);
    if (spune) tva = spune;
  }
  if (!tva) { tva = 'necunoscut'; motive.push('TVA neclar'); }

  // Cota scrisă pe pagină (ex. „cu TVA 9%”) bate presupunerea că e cota lunii.
  let cotaAfisata = sursa.cota_afisata == null ? null : Number(sursa.cota_afisata);
  if (cotaAfisata == null && tva === 'inclus') {
    const m = String(o.tvaDovada ?? '').match(/(\d{1,2})\s*%/);
    if (m && dovadaApare(o.tvaDovada, paginaSimpla)) cotaAfisata = Number(m[1]) / 100;
  }

  let montaj = sursa.montaj ?? null;
  // Dovada trebuie să și vorbească despre montaj: pe 15 dec 2026 extragerea a dat drept
  // dovadă „Funcția de backup este integrată în unitatea SigenStor.”, care apare în pagină.
  if (!montaj && dovadaApare(o.montajDovada, paginaSimpla) && vorbesteDespreMontaj(o.montajDovada)
    && ['inclus', 'separat', 'fara'].includes(o.montaj)) montaj = o.montaj;
  // Montajul scris chiar în denumirea ofertei, dacă denumirea apare în pagină.
  if (!montaj && dovadaApare(o.nume, paginaSimpla)) {
    const n = simplu(o.nume);
    if (/fara montaj|fara instalare/.test(n)) montaj = 'fara';
    else if (/montaj inclus|cu montaj|^montaj (sistem|panouri)/.test(n)) montaj = 'inclus';
  }
  if (!montaj) { montaj = 'necunoscut'; motive.push('montaj neclar'); }
  if (montaj === 'fara') motive.push('fără montaj');
  if (montaj === 'separat' && !montajSeparat) motive.push('montaj separat, fără preț');

  if (o.deLa === true && !sursa.accepta_de_la) motive.push('preț „de la”');
  if (moneda === 'EUR' && !curs) motive.push('lipsește cursul');

  const pachet = alegePachet({ panouri: arePanouri, baterie: !!o.areBaterie, invertor: !!o.areInvertor, kwp, kwh });
  const { faraTva, cuTva } = normalizeaza({
    pret, montajSeparat: montaj === 'separat' ? montajSeparat : 0,
    curs: moneda === 'EUR' ? curs : 1, tva, cotaAfisata, cotaLuna,
  });

  return {
    cheie: cheieOferta({ nume: o.nume, kwp, kwh }),
    nume: String(o.nume ?? '').trim().slice(0, 300),
    pachet, kwp, kwh,
    pret_afisat: pret,
    montaj_separat: montaj === 'separat' ? montajSeparat : null,
    moneda,
    curs: moneda === 'EUR' ? curs : 1,
    tva, cota_afisata: cotaAfisata, montaj,
    pret_fara_tva: faraTva, pret_cu_tva: cuTva,
    status: motive.length ? 'neclar' : 'bun',
    motiv: motive.join('; '),
  };
}

/** Prima zi a lunii, în București: „2026-12-01”. */
export function lunaRo(d = new Date()) {
  return `${d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Bucharest' }).slice(0, 7)}-01`;
}
