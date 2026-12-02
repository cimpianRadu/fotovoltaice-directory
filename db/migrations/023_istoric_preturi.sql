-- Istoricul lunar al prețurilor afișate de firmele de montaj (din dec 2026).
-- Stă în bază, nu în repo: repo-ul e public, iar istoricul e partea pe care nu o
-- are nimeni altcineva. Numele firmelor și adresele paginilor sunt doar interne.
-- Se scrie cu scripts/istoric-preturi.mjs, o dată pe lună.

-- Cota de TVA a fiecărei luni, pentru sisteme fotovoltaice cu montaj și baterii.
-- Un preț se aduce mereu la cota lunii LUI, deci o schimbare de cotă nu rescrie
-- lunile vechi.
CREATE TABLE IF NOT EXISTS tva_lunar (
  luna date PRIMARY KEY,
  cota numeric(5,4) NOT NULL CHECK (cota >= 0 AND cota < 1),
  sursa text NOT NULL,
  verificat_la date NOT NULL
);

-- Paginile citite. `tva` și `montaj` completate aici înseamnă: verificat de un om
-- pe pagină, cu `dovada`. Goale înseamnă: se ia ce scrie pagina la fiecare ofertă.
-- tva: inclus | exclus. montaj: inclus | separat | fara.
-- cota_afisata: doar când pagina afișează altă cotă decât cea a lunii (ex. 0.09).
CREATE TABLE IF NOT EXISTS preturi_surse (
  id serial PRIMARY KEY,
  firma text NOT NULL,
  url text NOT NULL UNIQUE,
  tva text CHECK (tva IN ('inclus', 'exclus')),
  cota_afisata numeric(5,4),
  montaj text CHECK (montaj IN ('inclus', 'separat', 'fara')),
  dovada text NOT NULL DEFAULT '',
  activa boolean NOT NULL DEFAULT true,
  creat_la timestamptz NOT NULL DEFAULT now()
);

-- Pagina brută, pe lună. Din ea se recalculează totul dacă se repară citirea.
-- status: ok | eroare | suspect (mult mai puține oferte decât luna trecută).
CREATE TABLE IF NOT EXISTS preturi_pagini (
  id serial PRIMARY KEY,
  luna date NOT NULL,
  sursa_id int NOT NULL REFERENCES preturi_surse (id),
  luat_la timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  eroare text NOT NULL DEFAULT '',
  markdown text NOT NULL DEFAULT '',
  extras jsonb NOT NULL DEFAULT '[]',
  UNIQUE (luna, sursa_id)
);

-- Ofertele citite din pagini. Doar status = 'bun' intră în cifre și grafice.
CREATE TABLE IF NOT EXISTS preturi_oferte (
  id serial PRIMARY KEY,
  luna date NOT NULL,
  sursa_id int NOT NULL REFERENCES preturi_surse (id),
  cheie text NOT NULL,
  nume text NOT NULL,
  pachet text,
  kwp numeric,
  kwh numeric,
  pret_afisat numeric NOT NULL,
  montaj_separat numeric,
  moneda text NOT NULL,
  curs numeric NOT NULL,
  tva text NOT NULL,
  cota_afisata numeric(5,4),
  montaj text NOT NULL,
  pret_fara_tva numeric,
  pret_cu_tva numeric,
  status text NOT NULL,
  motiv text NOT NULL DEFAULT '',
  UNIQUE (luna, sursa_id, cheie)
);

CREATE INDEX IF NOT EXISTS preturi_oferte_pachet ON preturi_oferte (pachet, luna);
