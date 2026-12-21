'use client';

import { useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { useRouter } from 'next/navigation';
import {
  OFFER_MAX_BYTES,
  OFFER_MAX_FILES,
  OFFER_TYPES,
  PUTERE_ERROR,
  VALOARE_ERROR,
  fileSizeLabel,
  offerPrefix,
  parseKw,
  parseLei,
  safeOfferName,
} from '@/lib/oferte-shared';
import type { PortalOffer } from './PortalClaimCard';

// Oferta trimisă prin platformă, pe cardul cererii din portal (din 23 oct
// 2026). Clientul o vede în contul lui, iar firma vede aici când a deschis-o și ce
// i-a scris. Fișierele urcă direct din browser în Blob, ca pozele cererii.

const dayTime = (iso: string) =>
  new Date(iso).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function PortalOfferBox({
  leadId,
  offers,
  canSend,
}: {
  leadId: string;
  offers: PortalOffer[];
  canSend: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [valoare, setValoare] = useState('');
  const [putere, setPutere] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // Eroarea stă sub câmpul ei; „trimitere” e pentru ce vine de la server.
  const [error, setError] = useState<{ field: 'fisier' | 'valoare' | 'putere' | 'trimitere'; text: string } | null>(null);
  const [done, setDone] = useState(false);

  // Imediat după trimitere, până vine pagina nouă de pe server, oferta contează deja ca trimisă.
  const sent = offers.length > 0 || done;

  if (!offers.length && !canSend) return null;

  function pick(list: FileList | null) {
    setError(null);
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    if (chosen.length > OFFER_MAX_FILES) {
      setError({ field: 'fisier', text: `Poți trimite cel mult ${OFFER_MAX_FILES} fișiere.` });
      return;
    }
    const tooBig = chosen.find((f) => f.size > OFFER_MAX_BYTES);
    if (tooBig) {
      setError({ field: 'fisier', text: `„${tooBig.name}” are peste ${fileSizeLabel(OFFER_MAX_BYTES)}.` });
      return;
    }
    setFiles(chosen);
  }

  // Pe telefon câmpul greșit poate fi deasupra ecranului: omul e dus la el.
  function fail(field: 'fisier' | 'valoare' | 'putere', text: string) {
    setError({ field, text });
    setTimeout(() => boxRef.current?.querySelector(`[data-camp="${field}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0);
  }

  async function send() {
    if (!files.length) {
      return fail('fisier', 'Alege fișierul cu oferta.');
    }
    if (valoare.trim() && parseLei(valoare) === null) return fail('valoare', VALOARE_ERROR);
    if (putere.trim() && parseKw(putere) === null) return fail('putere', PUTERE_ERROR);
    setBusy(true);
    setError(null);
    try {
      const uploaded = [];
      for (const file of files) {
        const blob = await upload(`${offerPrefix(leadId)}${safeOfferName(file.name)}`, file, {
          access: 'private',
          handleUploadUrl: '/api/oferte/upload',
          clientPayload: JSON.stringify({ leadId }),
        });
        uploaded.push({ pathname: blob.pathname, name: file.name });
      }
      const res = await fetch('/api/portal/oferta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, files: uploaded, valoare, putere, mesaj }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Oferta nu s-a putut trimite.');
      setDone(true);
      setOpen(false);
      setFiles([]);
      setValoare('');
      setPutere('');
      setMesaj('');
      // Caseta se strânge după trimitere: fără asta, confirmarea rămâne deasupra ecranului.
      setTimeout(() => boxRef.current?.scrollIntoView({ block: 'center' }), 0);
      router.refresh();
    } catch (err) {
      setError({ field: 'trimitere', text: err instanceof Error ? err.message : 'Oferta nu s-a putut trimite.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={boxRef} className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Oferta prin platformă</div>

      {offers.length > 0 && (
        <ul className="mt-2 space-y-1.5 text-sm">
          {offers.map((o) => (
            <li key={o.id} className="text-gray-800">
              Trimisă pe {dayTime(o.createdAt)} · {o.files.map((f) => f.name).join(', ')}
              <br />
              {o.clientOpenedAt ? (
                <span className="font-semibold text-emerald-700">
                  ✓ Clientul a deschis-o pe {dayTime(o.clientOpenedAt)}
                  {o.clientOpens > 1 ? ` · de ${o.clientOpens} ori` : ''}
                </span>
              ) : (
                <span className="text-gray-500">Clientul n-a deschis-o încă.</span>
              )}
              {o.notes.length > 0 && (
                <div className="mt-2 rounded-md border border-amber-200 bg-white px-3 py-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                    Clientul ți-a scris despre ofertă
                  </p>
                  <ul className="mt-1 space-y-1.5">
                    {o.notes.map((n) => (
                      <li key={n.id} className="text-gray-900">
                        <span className="mr-2 text-xs text-gray-400">{dayTime(n.at)}</span>
                        <span className="whitespace-pre-line break-words">{n.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {done && <p className="mt-2 text-sm font-medium text-emerald-700">Oferta e trimisă. Clientul o vede în contul lui și primește și un email.</p>}

      {canSend && !open && (
        <div className="mt-2">
          {!sent && (
            <p className="mb-2 text-xs text-gray-600">
              Trimite oferta prin noi: clientul o vede în contul lui, iar tu afli când a deschis-o.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setDone(false);
              setOpen(true);
            }}
            className={`inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold sm:min-h-10 ${
              sent
                ? 'border border-border bg-white text-gray-700 hover:border-gray-400'
                : 'bg-primary text-white hover:bg-primary-dark max-sm:w-full max-sm:justify-center'
            }`}
          >
            {sent ? 'Trimite încă o ofertă' : 'Trimite oferta'}
          </button>
        </div>
      )}

      {canSend && open && (
        <div className="mt-3 space-y-3">
          <div data-camp="fisier">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={OFFER_TYPES.join(',')}
              onChange={(e) => {
                pick(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            {/* Butonul nostru, nu al browserului: acela scrie „Choose Files” în limba telefonului. */}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={`flex min-h-12 w-full items-center justify-center rounded-lg border border-dashed bg-white px-3 text-sm font-semibold text-gray-900 hover:border-gray-500 sm:w-auto sm:px-5 ${
                error?.field === 'fisier' ? 'border-red-400' : 'border-gray-400'
              }`}
            >
              {files.length ? 'Schimbă fișierul' : 'Alege fișierul cu oferta'}
            </button>
            {files.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm text-gray-800">
                {files.map((f) => (
                  <li key={f.name} className="break-all">
                    ✓ {f.name} <span className="text-xs text-gray-500">{fileSizeLabel(f.size)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-gray-500">
                PDF sau poze, până la {OFFER_MAX_FILES} fișiere de maximum {fileSizeLabel(OFFER_MAX_BYTES)}.
              </p>
            )}
            {error?.field === 'fisier' && <p className="mt-1 text-sm text-red-600">{error.text}</p>}
          </div>
          <div className="flex flex-wrap gap-3">
            <label data-camp="valoare" className="text-xs text-gray-600">
              Valoare fără TVA (opțional)
              <span className="mt-1 flex items-center gap-1">
                <input
                  inputMode="decimal"
                  value={valoare}
                  onChange={(e) => setValoare(e.target.value)}
                  placeholder="31.500"
                  className="min-h-11 w-32 rounded-lg border border-border bg-white px-2 py-1.5 text-sm max-sm:text-base"
                />
                lei
              </span>
            </label>
            <label data-camp="putere" className="text-xs text-gray-600">
              Putere (opțional)
              <span className="mt-1 flex items-center gap-1">
                <input
                  inputMode="decimal"
                  value={putere}
                  onChange={(e) => setPutere(e.target.value)}
                  placeholder="10"
                  className="min-h-11 w-20 rounded-lg border border-border bg-white px-2 py-1.5 text-sm max-sm:text-base"
                />
                kW
              </span>
            </label>
          </div>
          {(error?.field === 'valoare' || error?.field === 'putere') && <p className="text-sm text-red-600">{error.text}</p>}
          {/* Suma așa cum o citim noi, ca o virgulă pusă greșit să se vadă înainte de trimitere. */}
          {parseLei(valoare) !== null && (
            <p className="text-xs text-gray-600">Clientul vede: {parseLei(valoare)!.toLocaleString('ro-RO')} lei fără TVA</p>
          )}
          <label className="block text-xs text-gray-600">
            Un mesaj pentru client (opțional)
            <textarea
              value={mesaj}
              onChange={(e) => setMesaj(e.target.value)}
              rows={2}
              maxLength={500}
              className="mt-1 w-full rounded-lg border border-border bg-white px-2 py-1.5 text-sm max-sm:text-base"
            />
          </label>
          {error?.field === 'trimitere' && <p className="text-sm text-red-600">{error.text}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm max-sm:flex-1 font-semibold text-white hover:bg-primary-dark disabled:opacity-60"
            >
              {busy ? 'Se trimite…' : 'Trimite clientului'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-3 text-sm text-gray-500 hover:text-gray-800">
              Renunță
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
