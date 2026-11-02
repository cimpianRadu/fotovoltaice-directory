-- Când a primit fiecare firmă ultimul rezumat despre ofertele ei (2 nov 2026, Radu:
-- „eventual un email, la 2 zile, cu un digest, dacă e cazul”). Rândul se scrie doar
-- după ce emailul a plecat; ce s-a întâmplat după data asta intră în rezumatul următor.
CREATE TABLE IF NOT EXISTS offer_digests (
  firm_email text PRIMARY KEY,
  last_sent_at timestamptz NOT NULL
);
