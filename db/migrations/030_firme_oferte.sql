-- Firmele care pot trimite oferte prin portal (2 nov 2026, rollout progresiv, cerut de
-- Radu: „să adaug eu firmele care să vadă partea asta”). Se pornesc din /admin/portal,
-- pe toate adresele contului, fără deploy. Tabelul pornește gol.
CREATE TABLE IF NOT EXISTS offer_firms (
  email text PRIMARY KEY,
  added_at timestamptz NOT NULL DEFAULT now()
);
