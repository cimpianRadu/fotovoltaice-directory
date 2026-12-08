-- Raportul de prosumator (8 dec 2026): „câți lei v-au adus panourile luna asta”,
-- făcut din factura de curent și captura din aplicația invertorului. Testul pornește
-- cu 20 de rapoarte gratuite; după ele, cererile intră pe lista de așteptare.
-- Un rând pe email. Fișierele stau în Blob privat, sub rapoarte/<id>/, iar aici
-- e doar evidența lor.
--
-- status: loc (are unul din cele 20 de locuri) · asteptare (lista de așteptare)
-- · trimis (raportul a plecat) · renuntat.
-- fisiere: [{ tip: factura|invertor, pathname, nume, size, contentType, la }]
CREATE TABLE IF NOT EXISTS rapoarte_prosumator (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'loc',
  putere_kw numeric,
  judet text NOT NULL DEFAULT '',
  localitate text NOT NULL DEFAULT '',
  montat text NOT NULL DEFAULT '',
  cost_lei integer,
  firma text NOT NULL DEFAULT '',
  fisiere jsonb NOT NULL DEFAULT '[]'::jsonb,
  sursa text NOT NULL DEFAULT '',
  nota text NOT NULL DEFAULT '',
  raport_trimis_la timestamptz,
  fisiere_sterse_la timestamptz,
  creat_la timestamptz NOT NULL DEFAULT now(),
  actualizat_la timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rapoarte_prosumator_status ON rapoarte_prosumator (status);
