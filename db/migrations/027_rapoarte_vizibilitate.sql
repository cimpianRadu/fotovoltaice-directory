-- Raportul lunar de vizibilitate (Google + ChatGPT), din dec 2026: unde suntem,
-- cine ne bate, pașii propuși și ce s-a făcut din ei. Stă în bază, nu în repo:
-- repo-ul e public, iar raportul are cifre din Search Console și concurenți.
-- Un rând pe lună; pașii și starea lor sunt în `raport.actiuni`.
-- Se scrie cu scripts/raport-vizibilitate.mjs, se citește în /admin/rapoarte/vizibilitate.
CREATE TABLE IF NOT EXISTS rapoarte_vizibilitate (
  luna date PRIMARY KEY,
  raport jsonb NOT NULL,
  actualizat_la timestamptz NOT NULL DEFAULT now()
);
