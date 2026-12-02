-- Ce s-a aflat la prima citire (2 dec 2026), pe pagină:
-- moneda: singura monedă acceptată; altă monedă = ofertă neclară.
-- fara_panouri: pagină doar cu baterii, „5 kW” de acolo e invertorul.
-- accepta_de_la: „de la X lei” e prețul unui pachet concret, nu un interval.
ALTER TABLE preturi_surse ADD COLUMN IF NOT EXISTS moneda text CHECK (moneda IN ('RON', 'EUR'));
ALTER TABLE preturi_surse ADD COLUMN IF NOT EXISTS fara_panouri boolean NOT NULL DEFAULT false;
ALTER TABLE preturi_surse ADD COLUMN IF NOT EXISTS accepta_de_la boolean NOT NULL DEFAULT false;
