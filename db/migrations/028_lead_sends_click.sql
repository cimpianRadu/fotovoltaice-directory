-- Click-ul din emailurile cu cereri către firme (21 dec 2026, cerut de Radu, ca să
-- măsurăm cât aduc emailurile). Linkul spre cerere trece prin
-- app/api/e/[token]/click, care notează click-ul și duce firma mai departe.
-- Codul e același cu al pixelului (`open_token`). În rezumatul de luni, linkul
-- unei cereri marchează doar rândul ei, iar butonul general pe toate.
ALTER TABLE lead_sends ADD COLUMN IF NOT EXISTS clicked_at timestamptz;
ALTER TABLE lead_sends ADD COLUMN IF NOT EXISTS last_clicked_at timestamptz;
ALTER TABLE lead_sends ADD COLUMN IF NOT EXISTS clicks int NOT NULL DEFAULT 0;
-- Canalul trimiterii: azi doar email, apoi WhatsApp și Telegram cu același link
-- măsurat, ca să se compare trimis, apăsat, revendicat pe fiecare.
ALTER TABLE lead_sends ADD COLUMN IF NOT EXISTS canal text NOT NULL DEFAULT 'email';
