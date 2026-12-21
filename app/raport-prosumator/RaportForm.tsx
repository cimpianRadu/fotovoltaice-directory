'use client';

// Formularul raportului de prosumator (8 dec 2026), după regulile din
// skill-ul formular-lead: întâi pasul ușor (sistemul, cu butoane), apoi
// contactul (doar emailul, pe el trimitem raportul), iar factura și detaliile
// după ce locul e rezervat. Un abandon la factură nu mai costă cererea: omul
// are linkul de încărcare și în emailul de confirmare.
//
// Fiecare pas are evenimentul lui în Umami (raport_step_*), vezi
// docs/PALNIE_RAPORT_PROSUMATOR.md.

import { upload } from '@vercel/blob/client';
import { useRef, useState } from 'react';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { trackEvent } from '@/lib/analytics';
import {
  LOCURI_GRATUITE,
  PUTERI_RAPIDE,
  RAPORT_FISIERE_MAX,
  RAPORT_FISIER_MAX_BYTES,
  raportPrefix,
  safeFileName,
  validEmail,
  type TipFisier,
} from '@/lib/raport-prosumator-shared';

type Pas = 'sistem' | 'contact' | 'fisiere' | 'detalii' | 'gata' | 'asteptare' | 'existent';

export interface RaportInitial {
  id: string;
  token: string;
  status: 'loc' | 'asteptare' | 'trimis' | 'renuntat';
  facturi: string[];
  capturi: string[];
}

interface Props {
  judete: string[];
  locuriRamase: number;
  sursa: string;
  initial?: RaportInitial;
}

const CHIP =
  'rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const CHIP_ON = 'border-primary bg-primary text-white shadow-sm';
const CHIP_OFF = 'border-border bg-white text-gray-700 hover:border-gray-400';
const INPUT =
  'w-full rounded-lg border border-border px-3 py-2.5 text-base focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30';
const BTN =
  'w-full rounded-lg bg-primary px-5 py-3 text-base font-semibold text-white hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60';

function Eroare({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="mt-1.5 text-sm text-red-600" role="alert">
      {text}
    </p>
  );
}

function PasCap({ nr, din, titlu }: { nr: number; din: number; titlu: string }) {
  return (
    <div className="mb-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary-dark">
        Pasul {nr} din {din}
      </p>
      <h2 className="mt-1 text-lg font-bold text-gray-900">{titlu}</h2>
    </div>
  );
}

export default function RaportForm({ judete, locuriRamase, sursa, initial }: Props) {
  const [pas, setPas] = useState<Pas>(() => {
    if (!initial) return 'sistem';
    if (initial.status === 'asteptare') return 'asteptare';
    return 'fisiere';
  });
  const [putere, setPutere] = useState<string>('');
  const [altaPutere, setAltaPutere] = useState(false);
  const [judet, setJudet] = useState('');
  const [localitate, setLocalitate] = useState('');
  const [email, setEmail] = useState('');
  const [erori, setErori] = useState<Record<string, string>>({});
  const [trimit, setTrimit] = useState(false);
  const [sesiune, setSesiune] = useState<{ id: string; token: string } | null>(
    initial ? { id: initial.id, token: initial.token } : null,
  );
  const [locuri, setLocuri] = useState(locuriRamase);
  const [fisiere, setFisiere] = useState<Record<TipFisier, string[]>>({
    factura: initial?.facturi ?? [],
    invertor: initial?.capturi ?? [],
  });
  const [urc, setUrc] = useState<TipFisier | null>(null);
  const [eroareFisier, setEroareFisier] = useState<Partial<Record<TipFisier, string>>>({});
  const [montat, setMontat] = useState('');
  const [cost, setCost] = useState('');
  const [firma, setFirma] = useState('');

  const started = useRef(false);
  const contactStarted = useRef(false);
  const plin = locuri <= 0;

  function porneste() {
    if (started.current) return;
    started.current = true;
    trackEvent('raport_form_started', { sursa: sursa || 'direct' });
  }

  function eroare(step: string, field: string, text: string, sursaEroare: 'browser' | 'server' = 'browser') {
    setErori((e) => ({ ...e, [field]: text }));
    trackEvent('raport_step_error', { step, field, sursa: sursaEroare });
  }

  function continuaSistem() {
    setErori({});
    let ok = true;
    if (!putere) {
      eroare('sistem', 'putere', 'Alegeți puterea sau „Nu știu exact”.');
      ok = false;
    } else if (putere !== 'nu-stiu' && !(Number(putere.replace(',', '.')) > 0)) {
      eroare('sistem', 'putere', 'Scrieți puterea în kW, de exemplu 6 sau 6,5.');
      ok = false;
    }
    if (!judet) {
      eroare('sistem', 'judet', 'Alegeți județul.');
      ok = false;
    }
    if (!ok) return;
    trackEvent('raport_step_sistem', { putere: putere === 'nu-stiu' ? 'nu-stiu' : 'da' });
    setPas('contact');
  }

  async function trimiteContact(e: React.FormEvent) {
    e.preventDefault();
    setErori({});
    if (!validEmail(email)) {
      eroare('contact', 'email', 'Adresa de email nu pare corectă.');
      return;
    }
    setTrimit(true);
    try {
      const res = await fetch('/api/raport-prosumator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          putereKw: putere === 'nu-stiu' ? null : Number(putere.replace(',', '.')),
          judet,
          localitate,
          sursa,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const field = typeof data.field === 'string' ? data.field : 'server';
        eroare('contact', field, data.error || 'N-am putut salva cererea. Încercați din nou.', 'server');
        return;
      }
      setLocuri(data.locuriRamase);
      if (data.existent) {
        trackEvent('raport_form_submitted', { rezultat: 'existent', sursa: sursa || 'direct' });
        setPas('existent');
        return;
      }
      setSesiune({ id: data.id, token: data.token });
      trackEvent('raport_form_submitted', { rezultat: data.status, sursa: sursa || 'direct' });
      setPas(data.status === 'asteptare' ? 'asteptare' : 'fisiere');
    } catch {
      eroare('contact', 'retea', 'Nu s-a putut trimite. Verificați conexiunea și încercați din nou.', 'server');
    } finally {
      setTrimit(false);
    }
  }

  async function incarca(tip: TipFisier, files: FileList | null) {
    if (!files?.length || !sesiune) return;
    setEroareFisier((e) => ({ ...e, [tip]: undefined }));
    setUrc(tip);
    try {
      for (const file of Array.from(files)) {
        if (fisiere[tip].length >= RAPORT_FISIERE_MAX) break;
        if (file.size > RAPORT_FISIER_MAX_BYTES) {
          throw new Error(`„${file.name}” are peste 12 MB.`);
        }
        const blob = await upload(`${raportPrefix(sesiune.id, tip)}${safeFileName(file.name)}`, file, {
          access: 'private',
          handleUploadUrl: '/api/raport-prosumator/upload',
          clientPayload: JSON.stringify({ id: sesiune.id, token: sesiune.token, tip }),
        });
        const res = await fetch('/api/raport-prosumator/fisier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...sesiune, tip, pathname: blob.pathname, nume: file.name }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error || 'Fișierul s-a încărcat, dar nu s-a putut salva. Încercați din nou.');
        }
        setFisiere((f) => ({ ...f, [tip]: [...f[tip], file.name] }));
        trackEvent('raport_fisier_incarcat', { tip });
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Încărcarea n-a mers. Încercați din nou.';
      setEroareFisier((e) => ({ ...e, [tip]: text }));
      trackEvent('raport_step_error', { step: 'fisiere', field: tip, sursa: 'server' });
    } finally {
      setUrc(null);
    }
  }

  function continuaFisiere() {
    if (!fisiere.factura.length) {
      setEroareFisier((e) => ({ ...e, factura: 'Încărcați factura, sau alegeți „O trimit mai târziu”.' }));
      trackEvent('raport_step_error', { step: 'fisiere', field: 'factura', sursa: 'browser' });
      return;
    }
    trackEvent('raport_step_fisiere', { invertor: fisiere.invertor.length ? 'da' : 'nu' });
    setPas('detalii');
  }

  async function trimiteDetalii(e: React.FormEvent) {
    e.preventDefault();
    if (!sesiune) return;
    setTrimit(true);
    try {
      await fetch('/api/raport-prosumator/detalii', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sesiune, montat, costLei: cost, firma }),
      });
      trackEvent('raport_step_detalii', {
        campuri: [montat && 'montat', cost && 'cost', firma && 'firma'].filter(Boolean).join(',') || 'niciunul',
      });
    } finally {
      setTrimit(false);
      setPas('gata');
    }
  }

  // ── Ecrane ────────────────────────────────────────────────────────────────

  if (pas === 'asteptare') {
    return (
      <div className="text-center py-4">
        <p className="text-3xl" aria-hidden="true">📝</p>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Sunteți pe lista de așteptare</h2>
        <p className="mt-2 text-gray-600">
          Cele {LOCURI_GRATUITE} de rapoarte gratuite din această rundă s-au ocupat. Vă scriem pe email când deschidem
          locuri noi.
        </p>
      </div>
    );
  }

  if (pas === 'existent') {
    return (
      <div className="text-center py-4">
        <p className="text-3xl" aria-hidden="true">✉️</p>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Aveți deja o cerere cu acest email</h2>
        <p className="mt-2 text-gray-600">
          Deschideți emailul primit de la noi și continuați din linkul de acolo.
        </p>
        <p className="mt-3 text-sm text-gray-500">Dacă nu îl vedeți, uitați-vă și în Spam sau Promoții.</p>
      </div>
    );
  }

  if (pas === 'gata') {
    const areFactura = fisiere.factura.length > 0;
    return (
      <div className="text-center py-4">
        <p className="text-3xl" aria-hidden="true">✅</p>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Gata, v-am rezervat raportul</h2>
        <p className="mt-2 text-gray-600">
          {areFactura
            ? 'Raportul vine pe email în cel mult 5 zile lucrătoare.'
            : 'Când aveți factura la îndemână, o încărcați din linkul pe care vi l-am trimis pe email. Raportul vine în cel mult 5 zile lucrătoare de la factură.'}
        </p>
        <p className="mt-3 text-sm text-gray-500">Dacă nu vedeți emailul nostru, uitați-vă și în Spam sau Promoții.</p>
      </div>
    );
  }

  if (pas === 'detalii') {
    return (
      <form onSubmit={trimiteDetalii} noValidate>
        <PasCap nr={4} din={4} titlu="Încă trei lucruri, ca să calculăm și când vă recuperați banii" />
        <p className="-mt-2 mb-4 text-sm text-gray-500">Toate sunt opționale. Factura e deja la noi.</p>

        <label className="block text-sm font-medium text-gray-800" htmlFor="montat">
          Când a fost montat sistemul?
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          {['2026', '2025', '2024', '2023', 'Mai demult'].map((an) => (
            <button
              key={an}
              type="button"
              onClick={() => setMontat(montat === an ? '' : an)}
              className={`${CHIP} ${montat === an ? CHIP_ON : CHIP_OFF}`}
              aria-pressed={montat === an}
            >
              {an}
            </button>
          ))}
        </div>

        <label className="mt-5 block text-sm font-medium text-gray-800" htmlFor="cost">
          Cât a costat, cu montaj (lei)?
        </label>
        <input
          id="cost"
          inputMode="numeric"
          className={`${INPUT} mt-1.5`}
          placeholder="ex. 28000"
          value={cost}
          onChange={(e) => setCost(e.target.value)}
        />
        <p className="mt-1 text-xs text-gray-500">Dacă ați avut Casa Verde, scrieți ce ați plătit dumneavoastră.</p>

        <label className="mt-5 block text-sm font-medium text-gray-800" htmlFor="firma">
          Ce firmă l-a montat?
        </label>
        <input
          id="firma"
          className={`${INPUT} mt-1.5`}
          placeholder="numele firmei"
          value={firma}
          onChange={(e) => setFirma(e.target.value)}
        />

        <button type="submit" className={`${BTN} mt-6`} disabled={trimit}>
          {trimit ? 'Se salvează…' : 'Trimite'}
        </button>
        <button
          type="button"
          onClick={() => setPas('gata')}
          className="mt-3 w-full text-sm text-gray-500 underline hover:text-gray-800"
        >
          Sar peste
        </button>
      </form>
    );
  }

  if (pas === 'fisiere') {
    const cutie = (tip: TipFisier, titlu: string, text: string, accept: string) => (
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="font-semibold text-gray-900">{titlu}</p>
        <p className="mt-1 text-sm text-gray-600">{text}</p>
        {fisiere[tip].length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-gray-800">
            {fisiere[tip].map((n, i) => (
              <li key={`${n}-${i}`} className="flex items-center gap-2">
                <span className="text-accent" aria-hidden="true">✓</span>
                <span className="truncate">{n}</span>
              </li>
            ))}
          </ul>
        )}
        <label
          className={`mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:border-gray-500 ${urc ? 'pointer-events-none opacity-60' : ''}`}
        >
          {urc === tip ? 'Se încarcă…' : fisiere[tip].length ? 'Mai adaug una' : 'Alege fișierul'}
          <input
            type="file"
            accept={accept}
            multiple
            className="sr-only"
            onChange={(e) => {
              void incarca(tip, e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        <Eroare text={eroareFisier[tip]} />
      </div>
    );

    return (
      <div id="fisiere">
        <PasCap nr={3} din={4} titlu="Încărcați factura și captura din aplicație" />
        <p className="-mt-2 mb-4 text-sm text-gray-600">
          Locul e rezervat. Din factură scoatem ce ați luat din rețea și ce ați dat în rețea; din aplicație,
          cât au produs panourile.
        </p>
        <div className="space-y-3">
          {cutie(
            'factura',
            'Ultima factură de curent',
            'PDF-ul primit pe email de la furnizor sau o poză clară cu toate paginile.',
            'application/pdf,image/*',
          )}
          {cutie(
            'invertor',
            'Captură din aplicația invertorului (opțional)',
            'Ecranul cu producția pe luna trecută (FusionSolar, SolisCloud, ShinePhone, SEMS, Solarman…). Dacă n-aveți aplicație, estimăm producția pentru zona și puterea dumneavoastră.',
            'image/*,application/pdf',
          )}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Folosim factura doar pentru raport și nu o trimitem firmelor de instalare. O ștergem la 30 de zile
          după ce vă trimitem raportul.
        </p>
        <button type="button" className={`${BTN} mt-5`} onClick={continuaFisiere} disabled={urc !== null}>
          Continuă
        </button>
        <button
          type="button"
          onClick={() => {
            trackEvent('raport_step_error', { step: 'fisiere', field: 'mai_tarziu', sursa: 'browser' });
            setPas('gata');
          }}
          className="mt-3 w-full text-sm text-gray-500 underline hover:text-gray-800"
        >
          N-am factura acum, o trimit mai târziu din linkul de pe email
        </button>
      </div>
    );
  }

  if (pas === 'contact') {
    return (
      <form onSubmit={trimiteContact} noValidate>
        <PasCap nr={2} din={4} titlu="Pe ce email vă trimitem raportul?" />
        <p className="-mt-2 mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-gray-700">
          ✉️ Raportul vine doar la dumneavoastră, pe email. Nu vă sună nicio firmă și nu dăm adresa nimănui.
        </p>
        <div
          onFocus={() => {
            if (contactStarted.current) return;
            contactStarted.current = true;
            trackEvent('raport_contact_started', { field: 'email' });
          }}
        >
          <label className="block text-sm font-medium text-gray-800" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            className={`${INPUT} mt-1.5`}
            placeholder="nume@exemplu.ro"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(erori.email)}
          />
          <Eroare text={erori.email || erori.server || erori.retea || erori.judet} />
        </div>
        <button type="submit" className={`${BTN} mt-5`} disabled={trimit}>
          {trimit ? 'Se trimite…' : plin ? 'Intru pe lista de așteptare' : 'Rezervă-mi raportul gratuit'}
        </button>
        <p className="mt-3 text-xs leading-relaxed text-gray-500">
          Folosim emailul și datele sistemului doar ca să vă facem și să vă trimitem raportul. Detalii în{' '}
          <a href="/politica-confidentialitate" target="_blank" rel="noopener noreferrer" className="underline">
            Politica de Confidențialitate
          </a>
          .
        </p>
        <button
          type="button"
          onClick={() => setPas('sistem')}
          className="mt-2 text-sm text-gray-500 underline hover:text-gray-800"
        >
          Înapoi
        </button>
      </form>
    );
  }

  // pas === 'sistem'
  return (
    <div onPointerDown={porneste} onFocus={porneste}>
      <PasCap nr={1} din={4} titlu="Ce sistem aveți?" />

      <p className="text-sm font-medium text-gray-800">Puterea sistemului</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {PUTERI_RAPIDE.map((kw) => {
          const on = !altaPutere && putere === String(kw);
          return (
            <button
              key={kw}
              type="button"
              onClick={() => {
                setAltaPutere(false);
                setPutere(String(kw));
                setErori((e) => ({ ...e, putere: '' }));
              }}
              className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}
              aria-pressed={on}
            >
              {kw} kW
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setAltaPutere(true);
            setPutere('');
            setErori((e) => ({ ...e, putere: '' }));
          }}
          className={`${CHIP} ${altaPutere ? CHIP_ON : CHIP_OFF}`}
          aria-pressed={altaPutere}
        >
          Altă putere
        </button>
        <button
          type="button"
          onClick={() => {
            setAltaPutere(false);
            setPutere('nu-stiu');
            setErori((e) => ({ ...e, putere: '' }));
          }}
          className={`${CHIP} ${putere === 'nu-stiu' ? CHIP_ON : CHIP_OFF}`}
          aria-pressed={putere === 'nu-stiu'}
        >
          Nu știu exact
        </button>
      </div>
      {altaPutere && (
        <div className="mt-3 flex items-center gap-2">
          <input
            inputMode="decimal"
            className={`${INPUT} max-w-[8rem]`}
            placeholder="ex. 7,5"
            value={putere}
            onChange={(e) => setPutere(e.target.value)}
            aria-label="Puterea în kW"
            autoFocus
          />
          <span className="text-sm text-gray-600">kW</span>
        </div>
      )}
      <Eroare text={erori.putere} />

      <div className="mt-5">
        <SearchableSelect
          label="Județul"
          name="judet"
          options={judete.map((j) => ({ value: j, label: j }))}
          value={judet}
          onValueChange={(v) => {
            setJudet(v);
            setErori((e) => ({ ...e, judet: '' }));
          }}
          placeholder="Alegeți județul"
          error={erori.judet}
        />
      </div>

      <label className="mt-4 block text-sm font-medium text-gray-800" htmlFor="localitate">
        Localitatea <span className="font-normal text-gray-500">(opțional)</span>
      </label>
      <input
        id="localitate"
        className={`${INPUT} mt-1.5`}
        placeholder="ex. Otopeni"
        value={localitate}
        onChange={(e) => setLocalitate(e.target.value)}
      />
      <p className="mt-1 text-xs text-gray-500">Ne ajută să comparăm producția cu cea normală pentru zona dumneavoastră.</p>

      <button type="button" className={`${BTN} mt-6`} onClick={continuaSistem}>
        Continuă
      </button>
    </div>
  );
}
