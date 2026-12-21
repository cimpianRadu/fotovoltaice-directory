-- Momentul ultimului mesaj primit de la firmă despre care Radu a fost anunțat
-- (3 dec 2026). Rutina anunță doar mesajele mai noi, la firmele care nu mai
-- primesc follow-up-uri (a_raspuns, manual, refuzat, oprit).
ALTER TABLE campanie_furnizori ADD COLUMN IF NOT EXISTS ultimul_mesaj_la timestamptz;
