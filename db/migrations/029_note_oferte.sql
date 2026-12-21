-- Mesajele clientului despre o ofertă primită prin portal (2 nov 2026, Radu: „așa ar
-- ști când sună, cum să se poziționeze”). Spre deosebire de client_firm_notes, le vede
-- firma care a trimis oferta, pe cardul din portal și în rezumatul la două zile. Clientul își poate șterge mesajul.
CREATE TABLE IF NOT EXISTS offer_notes (
  id serial PRIMARY KEY,
  offer_id integer NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  lead_id text NOT NULL,
  nota text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS offer_notes_offer ON offer_notes (offer_id, created_at);
