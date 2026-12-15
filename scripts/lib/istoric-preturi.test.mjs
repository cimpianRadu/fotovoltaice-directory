import test from 'node:test';
import assert from 'node:assert/strict';
import { alegePachet, citesteNumar, cheieOferta, doarContributie, dovadaApare, evalueazaOferta, lunaRo, normalizeaza, numereDinPagina, simplifica, tvaDinCitat } from './istoric-preturi.mjs';

test('numere în format românesc și englezesc', () => {
  for (const [t, n] of [['18.250,00', 18250], ['11,699.00', 11699], ['26 400', 26400], ['18250', 18250], ['16659.82', 16659.82], ['20.680', 20680], ['10,24', 10.24], ['1.234.567', 1234567]]) assert.equal(citesteNumar(t), n, t);
  assert.equal(citesteNumar('5 kW'), null);
});

test('numerele din pagină se găsesc și la capăt de propoziție', () => {
  const n = numereDinPagina('Preț: **18.250,00 lei** sau 11,699.00 lei\\+ TVA. Total 26 400 lei, apoi 20.680.');
  for (const x of [18250, 11699, 26400, 20680]) assert.ok(n.has(x), String(x));
  assert.ok(!n.has(99999));
});

test('TVA: aceeași ofertă, afișată diferit, dă același preț', () => {
  const cotaLuna = 0.21;
  assert.equal(normalizeaza({ pret: 10000, tva: 'exclus', cotaLuna }).cuTva, 12100);
  assert.equal(normalizeaza({ pret: 12100, tva: 'inclus', cotaLuna }).cuTva, 12100);
  assert.equal(normalizeaza({ pret: 10900, tva: 'inclus', cotaAfisata: 0.09, cotaLuna }).cuTva, 12100);
  assert.equal(normalizeaza({ pret: 12100, tva: 'necunoscut', cotaLuna }).cuTva, null);
});

test('TVA: o cotă nouă schimbă prețul final, nu și prețul fără TVA', () => {
  const vechi = normalizeaza({ pret: 10000, tva: 'exclus', cotaLuna: 0.21 });
  const nou = normalizeaza({ pret: 10000, tva: 'exclus', cotaLuna: 0.24 });
  assert.equal(vechi.faraTva, nou.faraTva);
  assert.equal(nou.cuTva, 12400);
});

test('montajul separat și euro intră în preț', () => {
  assert.equal(normalizeaza({ pret: 12112.1, montajSeparat: 4961, tva: 'inclus', cotaLuna: 0.21 }).cuTva, 17073.1);
  assert.equal(normalizeaza({ pret: 1000, curs: 5, tva: 'exclus', cotaLuna: 0.21 }).cuTva, 6050);
});

test('pachetele nu amestecă sisteme, baterii și invertoare', () => {
  assert.equal(alegePachet({ panouri: true, kwp: 5.15 }), 'sistem-5kw');
  assert.equal(alegePachet({ panouri: true, kwp: 10, baterie: true, kwh: 16 }), 'sistem-10kw-baterie-16kwh');
  assert.equal(alegePachet({ panouri: true, kwp: 10, baterie: true }), null);
  assert.equal(alegePachet({ baterie: true, kwh: 10.24 }), 'baterie-10kwh');
  assert.equal(alegePachet({ baterie: true, kwh: 16.07, invertor: true }), 'baterie-16kwh-invertor');
  assert.equal(alegePachet({ baterie: true, kwh: 20 }), null);
  assert.equal(alegePachet({ panouri: true, kwp: 7 }), null);
});

const pagina = 'Sistem 5 kW X 18.000,00 lei. Pretul include TVA 21%. Montaj, transport incluse în preț.';
const ctx = (sursa = {}) => ({ sursa, numere: numereDinPagina(pagina), paginaSimpla: simplifica(pagina), cotaLuna: 0.21, curs: 5.1 });
const oferta = { nume: 'Sistem 5 kW X', kwp: 5, arePanouri: true, areInvertor: true, pret: 18000, moneda: 'RON', tva: 'inclus', tvaDovada: 'Pretul include TVA 21%', montaj: 'inclus', montajDovada: 'Montaj, transport incluse în preț' };

test('oferta cu dovezi e bună', () => {
  const r = evalueazaOferta(oferta, ctx());
  assert.equal(r.status, 'bun');
  assert.equal(r.pachet, 'sistem-5kw');
  assert.equal(r.pret_cu_tva, 18000);
});

test('oferta inventată sau fără dovadă nu intră în cifre', () => {
  assert.match(evalueazaOferta({ ...oferta, pret: 17500 }, ctx()).motiv, /nu apare/);
  assert.match(evalueazaOferta({ ...oferta, tvaDovada: 'TVA inclus în preț' }, ctx()).motiv, /TVA neclar/);
  assert.match(evalueazaOferta({ ...oferta, montajDovada: '' }, ctx()).motiv, /montaj neclar/);
  // O frază din pagină care nu vorbește despre montaj nu e dovadă de montaj.
  assert.match(evalueazaOferta({ ...oferta, montajDovada: 'Pretul include TVA 21%' }, ctx()).motiv, /montaj neclar/);
  assert.match(evalueazaOferta({ ...oferta, deLa: true }, ctx()).motiv, /de la/);
});

test('ce a verificat un om pe pagină bate extragerea', () => {
  const r = evalueazaOferta({ ...oferta, tva: 'inclus', tvaDovada: '' }, ctx({ tva: 'exclus' }));
  assert.equal(r.pret_cu_tva, 21780);
});

test('dovada: diacriticele și markdown-ul nu contează', () => {
  assert.ok(dovadaApare('montaj, transport incluse in pret', simplifica(pagina)));
  assert.ok(!dovadaApare('da', simplifica(pagina)));
});

test('cheia rămâne aceeași la schimbări de scriere', () => {
  assert.equal(cheieOferta({ nume: 'Sistem 5 kW – X!', kwp: 5 }), cheieOferta({ nume: 'sistem 5 kw x', kwp: 5 }));
});

test('luna e cea din București', () => {
  assert.equal(lunaRo(new Date('2026-12-31T23:00:00Z')), '2027-01-01');
});

test('TVA: hotărăște citatul, nu eticheta de la extragere', () => {
  const t = (c, p = 39177) => tvaDinCitat(c, p, 0.21);
  // Cazul real firma D (2 dec 2026): etichetat greșit „exclus”.
  assert.equal(t('Fără TVA: 32.377,69 RON'), 'inclus');
  assert.equal(t('47.404,17 lei cu TVA 21%'), 'exclus');
  assert.equal(t('35.000 lei fără TVA'), null);
  for (const c of ['Pretul include TVA 21%', 'TVA inclus', 'TVA 21% inclus', 'Prețurile includ TVA și montajul', 'TVA și montaj incluse', 'cu TVA', 'Pretul contine TVA']) assert.equal(t(c), 'inclus', c);
  for (const c of ['+ 21% TVA', 'Prețurile sunt fără TVA', 'Prețul afișat nu conține TVA', '+TVA']) assert.equal(t(c), 'exclus', c);
  assert.equal(t('TVA-ul se calculează la facturare'), null);
});

test('dovada: spațiul dintre preț și monedă nu contează', () => {
  assert.ok(dovadaApare('Fără TVA: 32.377,69 RON', simplifica('Fără TVA:32.377,69RON')));
});

test('contribuția clientului nu e preț (cazul real firma A)', () => {
  const md = 'Plătești tu **10.700 lei** _50% din preț_Plătește AFM **10.700 lei** _50% din preț_Preț total **21.400 lei**';
  assert.ok(doarContributie(10700, md));
  assert.ok(!doarContributie(21400, md));
  assert.ok(!doarContributie(13500, '| EC7 | 13.500 lei | AFM vă dă 11.000 | Preț total 13.500 lei |'));
  assert.match(evalueazaOferta({ ...oferta, pret: 10700 }, { ...ctx(), numere: numereDinPagina(md), markdown: md }).motiv, /contribuție/);
});

test('anul din citat nu e alt preț', () => {
  assert.equal(tvaDinCitat('TVA și montaj incluse · valabilă până la 31.12.2026', 22000, 0.21), 'inclus');
});

test('regulile pe sursă: monedă, fără panouri, „de la”', () => {
  assert.match(evalueazaOferta(oferta, ctx({ moneda: 'EUR' })).motiv, /altă monedă/);
  assert.equal(evalueazaOferta({ ...oferta, areBaterie: true, kwh: 16 }, ctx({ fara_panouri: true })).pachet, 'baterie-16kwh-invertor');
  assert.equal(evalueazaOferta({ ...oferta, deLa: true }, ctx({ accepta_de_la: true })).status, 'bun');
});

test('montajul din denumire', () => {
  const md = 'Montaj Sistem Fotovoltaic 20 KW 18.000,00 lei + 21% TVA. Sistem Fotovoltaic 20 KW 12.000 lei';
  const c = { ...ctx({ tva: 'exclus' }), numere: numereDinPagina(md), paginaSimpla: simplifica(md), markdown: md };
  assert.equal(evalueazaOferta({ nume: 'Montaj Sistem Fotovoltaic 20 KW', arePanouri: true, kwp: 20, pret: 18000 }, c).montaj, 'inclus');
  assert.match(evalueazaOferta({ nume: 'Sistem Fotovoltaic 20 KW', arePanouri: true, kwp: 20, pret: 12000 }, c).motiv, /montaj neclar/);
});

test('contribuția se prinde și prin calcul (firma B, firma C, firma A, 2 dec 2026)', () => {
  assert.ok(doarContributie(15000, 'Preț total, cu TVA30.000 lei Finanțare AFM− 15.000 lei Plătești tu15.000 lei'));
  assert.ok(doarContributie(18000, '15 kWh 3 × 5 kWh 33.000 −15.000 18.000 lei'));
  assert.ok(doarContributie(15900, 'Plătești tu 15.900 lei. Pachetele: 15 kWh cu 15.900 lei contribuția ta și 20,7 kWh'));
  assert.ok(!doarContributie(30500, 'Preț total, cu TVA30.500 lei Finanțare AFM− 15.000 lei Plătești tu15.500 lei'));
  assert.ok(!doarContributie(22500, 'Monofazat, 16 kWh 22.500 lei AFM 15.000 · tu 7.500'));
});
