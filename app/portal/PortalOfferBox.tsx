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

export const dayTime = (iso: string) =>
  new Date(iso).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/**
 * Formularul de trimitere, într-un modal deschis direct de pe card (21 dec 2026):
 * în „Detalii” nu-l găsea nimeni, iar pe telefon ajungea cu butonul sub ecran.
 */
export function OfferForm({
  leadId,
  onSent,
  onCancel,
  onBusy,
}: {
  leadId: string;
  onSent: () => void;
  onCancel: () => void;
  /** Cât urcă fișierele, modalul nu se închide. */
  onBusy: (busy: boolean) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [valoare, setValoare] = useState('');
  const [putere, setPutere] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [busy, setBusy] = useState(false);
  // Eroarea stă sub câmpul ei; „trimitere” e pentru ce vine de la server.
  const [error, setError] = useState<{ field: 'fisier' | 'valoare' | 'putere' | 'trimitere'; text: string } | null>(null);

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
    onBusy(true);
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
      onSent();
      router.refresh();
    } catch (err) {
      setError({ field: 'trimitere', text: err instanceof Error ? err.message : 'Oferta nu s-a putut trimite.' });
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <div ref={boxRef} className="space-y-3">
      <p className="text-sm leading-relaxed text-gray-600">
        Clientul o vede în contul lui, iar tu afli când a deschis-o.
      </p>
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
              onChange={(e) => {
                setValoare(e.target.value);
                if (error?.field === 'valoare') setError(null);
              }}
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
              onChange={(e) => {
                setPutere(e.target.value);
                if (error?.field === 'putere') setError(null);
              }}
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
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy}
          className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:opacity-60"
        >
          {busy ? 'Se trimite…' : 'Trimite clientului'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="min-h-12 px-4 text-sm text-gray-600 hover:text-gray-900 disabled:opacity-60"
        >
          Renunță
        </button>
      </div>
    </div>
  );
}

/** Ofertele trimise pe cererea asta, la detaliile cardului: când le-a deschis clientul și ce a scris. */
export default function PortalOfferBox({
  offers,
  canSend,
  onSend,
}: {
  offers: PortalOffer[];
  canSend: boolean;
  onSend: () => void;
}) {
  if (!offers.length) return null;

  return (
    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Oferta prin platformă</div>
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
      {canSend && (
        <button
          type="button"
          onClick={onSend}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-border bg-white px-4 text-sm font-semibold text-gray-700 hover:border-gray-400 sm:min-h-10"
        >
          Trimite încă o ofertă
        </button>
      )}
    </div>
  );
}
