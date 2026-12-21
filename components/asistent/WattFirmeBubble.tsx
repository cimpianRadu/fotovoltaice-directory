'use client';

// Watt AI pentru firmele logate (19 nov 2026): o bulă jos în stânga, pe tot
// site-ul public, doar cu sesiunea portalului. Gratuit până pe 10 decembrie, 5
// mesaje pe zi. Când Radu trimite un anunț din /admin/watt-firme, bula are un
// punct și un balon scurt cu începutul lui; firma îl poate închide și lucra
// mai departe. Dreapta e a caruselului de parteneri, iar popup-ul „Cere o
// ofertă” (pentru clienți) nu apare la firmele logate.
//
// Din 1 dec 2026, fără anunț, balonul arată cererile noi din județele firmei
// (de la ultima vizită, sau din ultimele 7 zile la prima): salutul generic a
// fost văzut de 22 de firme și deschis din balon de niciuna. La click, lista e
// deja scrisă în conversație. Salutul rămâne doar când nu e nimic nou.
// Tot din 1 dec (Radu, 30 nov: balonul arăta ca o notificare și nu se vedea că
// e Watt), pastila însăși se extinde într-un card: cine e Watt, ce e nou și două
// întrebări gata scrise.

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { trackEvent } from '@/lib/analytics';
import { PORTAL_HINT_COOKIE } from '@/lib/portal-auth';
import { ACORDURI_ACCEPTATE_EVENT } from '@/lib/acorduri-shared';
import {
  WATT_FIRME_CERERI_NOI_ZILE,
  WATT_FIRME_MAX_CARACTERE,
  cereriNoiText,
  type WattFirmeCerereNoua,
  type WattFirmeStare,
} from '@/lib/watt-firme-shared';

// Trei, nu mai multe (Radu, 19 nov 2026): restul le poate scrie firma.
const INTREBARI = [
  'Care sunt cele mai potrivite cereri pentru mine acum?',
  'Ce au confirmat clienții la cererile mele?',
  'Cum funcționează platforma pentru firme?',
];

/** Prima frază din bula extinsă, deasupra celor două întrebări gata scrise. */
const INTRO_EXTINS =
  'Bună ziua! Sunt Watt AI și vă ajut să vedeți care sunt cele mai promițătoare cereri pentru firma dumneavoastră. Mă puteți întreba orice.';

const cheieTeaser = (id: number) => `watt-firme-anunt-inchis-${id}`;
/** Salutul apare până când firma deschide bula sau îl închide, o singură dată. */
const CHEIE_SALUT = 'watt-firme-salut-inchis';
/** Cea mai nouă cerere arătată firmei în balon (id = timestamp ISO): „ultima vizită”. */
const CHEIE_CERERI = 'watt-firme-cereri-vazute';

const citeste = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const scrie = (k: string) => {
  try {
    localStorage.setItem(k, '1');
  } catch {}
};
const citesteText = (k: string) => {
  try {
    return localStorage.getItem(k) || '';
  } catch {
    return '';
  }
};
const scrieText = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};
const CHEIE_NOTE = 'watt-firme-note';

/** Id-ul celei mai noi cereri din listă (id-urile sunt timestamp-uri ISO). */
function celMaiNou(cereri: WattFirmeCerereNoua[]): string {
  return cereri.reduce((max, c) => (c.id > max ? c.id : max), '');
}

/** O măsurătoare pentru /admin/watt-firme. Pierderea uneia nu strică nimic. */
function eveniment(tip: string, detalii = '') {
  fetch('/api/watt-firme', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eveniment: tip, detalii }),
    keepalive: true,
  }).catch(() => {});
}

function Fulger({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor">
      <path d="M13.5 2 4.8 13.4c-.3.4 0 .9.5.9H11l-1.3 7.2c-.1.6.6.9 1 .4l8.7-11.4c.3-.4 0-.9-.5-.9H13l1.4-7.2c.1-.6-.6-.9-.9-.4Z" />
    </svg>
  );
}

function Avatar() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-white" aria-hidden>
      <Fulger className="h-4 w-4" />
    </span>
  );
}

/** Cum arată un link în replică: „vezi cererea” în loc de un id lung. */
function eticheta(url: string): string {
  if (/[?&]cerere=/.test(url)) return 'vezi cererea';
  const cale = url.replace(/^https?:\/\/(www\.)?instalatori-fotovoltaice\.ro/, '');
  if (cale.startsWith('/portal')) return 'portal';
  return cale || url;
}

/** Linkurile din replici devin clicabile; restul rămâne text. */
function TextCuLinkuri({ text }: { text: string }) {
  // Linkul spre o cerere, apăsat din Watt: e rezultatul pe care îl măsurăm.
  const parti = text.split(/((?:https?:\/\/[^\s)]+)|(?:\/(?:cereri|portal)[^\s),]*))/g);
  return (
    <>
      {parti.map((p, i) =>
        p && (/^https?:\/\//.test(p) || /^\/(cereri|portal)/.test(p)) ? (
          <a
            key={i}
            href={p}
            onClick={() => eveniment('link', p.replace(/^https?:\/\/(www\.)?instalatori-fotovoltaice\.ro/, ''))}
            className="break-all font-medium text-primary-dark underline hover:no-underline"
          >
            {eticheta(p)}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export default function WattFirmeBubble() {
  const [stare, setStare] = useState<WattFirmeStare | null>(null);
  const [deschis, setDeschis] = useState(false);
  const pathname = usePathname();
  // Crește la bifarea acordurilor din /portal (pagina nu se reîncarcă acolo).
  const [acorduriBifate, setAcorduriBifate] = useState(0);
  // Balonul de deasupra bulei: anunțul lui Radu; fără anunț, cererile noi; fără
  // cereri noi, salutul lui Watt (o singură dată).
  const [balon, setBalon] = useState<null | 'anunt' | 'cereri' | 'salut'>(null);
  // Cererile noi de după ultima vizită și „ultima vizită” însăși (gol la prima).
  const [noi, setNoi] = useState<WattFirmeCerereNoua[]>([]);
  const [deLa, setDeLa] = useState('');
  const [text, setText] = useState('');
  const [trimite, setTrimite] = useState(false);
  const [eroare, setEroare] = useState('');
  // Notele 👍/👎 date deja, pe momentul replicii: nu se mai arată butoanele.
  const [note, setNote] = useState<Record<string, 'util' | 'nu_prea'>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      return JSON.parse(localStorage.getItem(CHEIE_NOTE) || '{}');
    } catch {
      return {};
    }
  });
  const listaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const laBifa = () => setAcorduriBifate((n) => n + 1);
    window.addEventListener(ACORDURI_ACCEPTATE_EVENT, laBifa);
    return () => window.removeEventListener(ACORDURI_ACCEPTATE_EVENT, laBifa);
  }, []);

  // Bula stă în layout, deci nu se remontează la login (navigare fără reîncărcare):
  // reverificăm la fiecare schimbare de pagină și după bifarea acordurilor, până apare.
  const pornitRef = useRef(false);
  // În portal, pe telefon, bula rămâne mică, doar cu punctul roșu: cardul extins
  // acoperea jumătate din cererile la care firma tocmai lucrează.
  const stransRef = useRef(false);
  useEffect(() => {
    if (pornitRef.current) return;
    // Doar firmele logate: fără semnul din cookie nu cerem nimic de la server.
    if (!document.cookie.split('; ').some((c) => c.startsWith(`${PORTAL_HINT_COOKIE}=`))) return;
    let anulat = false;
    fetch('/api/watt-firme', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: WattFirmeStare | null) => {
        if (anulat || !s?.pornit) return;
        pornitRef.current = true;
        setStare(s);
        eveniment('afisat');
        const vazutePana = citesteText(CHEIE_CERERI);
        const cereri = (s.cereriNoi?.cereri || []).filter((c) => c.id > vazutePana);
        if (window.location.pathname.startsWith('/portal') && window.matchMedia('(max-width: 639px)').matches) {
          stransRef.current = true;
          if (!s.anunt && cereri.length) {
            setNoi(cereri);
            setDeLa(vazutePana);
          }
        } else if (s.anunt && !citeste(cheieTeaser(s.anunt.id))) {
          setBalon('anunt');
          eveniment('teaser_afisat', String(s.anunt.id));
        } else if (!s.anunt && cereri.length) {
          setNoi(cereri);
          setDeLa(vazutePana);
          setTimeout(() => {
            if (anulat) return;
            setBalon('cereri');
            eveniment('teaser_afisat', `cereri:${celMaiNou(cereri)}`);
          }, 1500);
        } else if (!s.anunt && !citeste(CHEIE_SALUT)) {
          // O clipă după încărcare, ca să nu sară în ochi odată cu pagina.
          setTimeout(() => {
            if (anulat) return;
            setBalon('salut');
            eveniment('teaser_afisat', 'salut');
          }, 1500);
        }
      })
      .catch(() => {});
    return () => {
      anulat = true;
    };
  }, [pathname, acorduriBifate]);

  useEffect(() => {
    if (!deschis) return;
    setTimeout(() => {
      const lista = listaRef.current;
      if (!lista) return;
      // Lista cererilor noi e lungă: se citește de sus, nu de la sfârșit.
      const ultim = stare?.mesaje?.[stare.mesaje.length - 1];
      const el = lista.lastElementChild as HTMLElement | null;
      lista.scrollTo({ top: !trimite && ultim?.cereriNoi && el ? el.offsetTop - 12 : lista.scrollHeight });
    }, 0);
  }, [deschis, stare?.mesaje, trimite]);

  if (!stare?.pornit) return null;

  const anunt = stare.anunt;
  const mesaje = stare.mesaje || [];
  const ramase = stare.ramase ?? 0;
  const aScris = mesaje.some((m) => m.rol === 'firma');

  const lot = celMaiNou(noi);
  const judete = stare.cereriNoi?.judete || [];
  const gataNoi = noi.filter((c) => c.gata).length;

  const extinsa =
    !!balon && !deschis && (balon === 'salut' || (balon === 'anunt' && !!anunt) || (balon === 'cereri' && noi.length > 0));
  // Cele două butoane din bula extinsă. Fără `intrebare` doar se deschide (lista
  // sau anunțul, fără model); cu `intrebare` se trimite și întrebarea (un mesaj).
  const optiuni: { text: string; intrebare?: string }[] =
    balon === 'cereri'
      ? [
          { text: noi.length === 1 ? 'Vedeți cererea nouă' : `Vedeți cele ${cereriNoiText(noi.length)}` },
          { text: 'Care e cea mai potrivită pentru mine?', intrebare: 'Care dintre cererile noi e cea mai potrivită pentru mine?' },
        ]
      : balon === 'anunt'
        ? [{ text: 'Citiți anunțul' }]
        : [
            { text: INTREBARI[0], intrebare: INTREBARI[0] },
            { text: INTREBARI[2], intrebare: INTREBARI[2] },
          ];

  function inchideBalon() {
    if (balon === 'cereri') {
      eveniment('teaser_inchis', `cereri:${lot}`);
      scrieText(CHEIE_CERERI, lot);
      scrie(CHEIE_SALUT);
    } else if (balon === 'anunt' && anunt) {
      eveniment('teaser_inchis', String(anunt.id));
      scrie(cheieTeaser(anunt.id));
    } else if (balon === 'salut') {
      eveniment('teaser_inchis', 'salut');
      scrie(CHEIE_SALUT);
    }
    setBalon(null);
  }

  async function deschide(din: 'bula' | 'balon' = 'bula', intrebare = '') {
    setDeschis(true);
    const cuCereri = (balon === 'cereri' || (!balon && stransRef.current)) && noi.length > 0;
    if (din === 'balon') {
      const cu = intrebare ? '|intrebare' : '';
      eveniment('teaser_deschis', cuCereri ? `cereri:${lot}${cu}` : balon === 'anunt' && anunt ? String(anunt.id) : `salut${cu}`);
    }
    setBalon(null);
    // Odată deschisă bula, salutul și-a făcut treaba.
    scrie(CHEIE_SALUT);
    trackEvent('watt_firme_deschis', { anunt: anunt ? 'da' : 'nu', cereri: cuCereri ? 'da' : 'nu' });
    eveniment('deschis', `${din}${anunt ? ':anunt' : cuCereri ? ':cereri' : ''}`);
    if (cuCereri) {
      // Lista intră în conversație abia acum, scrisă de server (fără model).
      scrieText(CHEIE_CERERI, lot);
      setNoi([]);
      const r = await fetch('/api/watt-firme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cereriNoi: true, deLa }),
      }).catch(() => null);
      const s = r?.ok ? ((await r.json()) as WattFirmeStare) : null;
      if (s?.pornit) setStare(s);
      // „Care e cea mai potrivită?”: întrebarea vine după listă, ca Watt s-o aibă în față.
      if (intrebare) await trimiteMesaj(intrebare, 'rapid');
      return;
    }
    if (!anunt) {
      if (intrebare) await trimiteMesaj(intrebare, 'rapid');
      return;
    }
    // Anunțul intră în conversație abia când firma deschide bula.
    const r = await fetch('/api/watt-firme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vazut: anunt.id }),
    }).catch(() => null);
    const s = r?.ok ? ((await r.json()) as WattFirmeStare) : null;
    if (s?.pornit) setStare(s);
  }

  function noteaza(la: string, nota: 'util' | 'nu_prea') {
    const next = { ...note, [la]: nota };
    setNote(next);
    try {
      localStorage.setItem(CHEIE_NOTE, JSON.stringify(next));
    } catch {}
    eveniment('nota', `${nota}:${la}`);
  }

  async function trimiteMesaj(mesaj: string, sursa: 'rapid' | 'scris' = 'scris') {
    const m = mesaj.trim();
    if (!m || trimite || ramase <= 0) return;
    setEroare('');
    setTrimite(true);
    setText('');
    // Mesajul apare imediat; răspunsul îl înlocuiește cu starea de pe server.
    setStare((s) => (s ? { ...s, mesaje: [...(s.mesaje || []), { rol: 'firma', text: m, la: new Date().toISOString() }] } : s));
    trackEvent('watt_firme_mesaj', { ramase: ramase - 1 });
    try {
      const r = await fetch('/api/watt-firme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mesaj: m, sursa }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setEroare(typeof j.error === 'string' ? j.error : 'Watt nu răspunde acum.');
        setStare((s) => (s ? { ...s, mesaje: (s.mesaje || []).slice(0, -1) } : s));
        setText(m);
      } else {
        setStare(j as WattFirmeStare);
      }
    } catch {
      setEroare('Nu s-a putut trimite. Verificați conexiunea.');
      setStare((s) => (s ? { ...s, mesaje: (s.mesaje || []).slice(0, -1) } : s));
      setText(m);
    } finally {
      setTrimite(false);
    }
  }

  return (
    <>
      {deschis && (
        <div
          role="dialog"
          aria-label="Watt AI pentru firme"
          className="fixed bottom-[calc(6rem+var(--bara-jos,0px))] left-4 z-50 flex h-[min(540px,calc(100dvh-8rem-var(--bara-jos,0px)))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl animate-[fadeInUp_200ms_ease-out]"
        >
          <div className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3">
            <Avatar />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900">Watt AI pentru firme</p>
              <p className="text-[11px] text-gray-500">
                Gratuit până pe 10 decembrie · {ramase} {ramase === 1 ? 'mesaj rămas' : 'mesaje rămase'} azi
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeschis(false)}
              aria-label="Închide"
              className="flex h-8 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-50 hover:text-gray-600"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div ref={listaRef} className="relative flex-1 space-y-3 overflow-y-auto bg-gray-50 px-4 py-4" aria-live="polite">
            {mesaje.map((m, i) =>
              m.rol === 'firma' ? (
                <div key={i} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-white">
                    {m.text}
                  </p>
                </div>
              ) : (
                <div key={i} className="flex items-end gap-2">
                  <Avatar />
                  <div className="max-w-[85%]">
                    {(m.anunt || m.cereriNoi) && (
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                        {m.anunt ? 'Anunț' : 'Cereri noi'}
                      </p>
                    )}
                    <p
                      className={`whitespace-pre-line rounded-2xl rounded-bl-sm border px-3.5 py-2 text-sm leading-relaxed text-gray-800 ${
                        m.anunt || m.cereriNoi ? 'border-amber-200 bg-amber-50' : 'border-gray-200 bg-white'
                      }`}
                    >
                      <TextCuLinkuri text={m.text} />
                    </p>
                    {/* 👍/👎 doar pe răspunsurile la o întrebare a firmei, nu pe salut sau anunț. */}
                    {!m.anunt && mesaje[i - 1]?.rol === 'firma' && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] text-gray-500">
                        {note[m.la] ? (
                          <span>{note[m.la] === 'util' ? 'Mulțumim! 👍' : 'Am notat. 👎'}</span>
                        ) : (
                          <>
                            <span>Util?</span>
                            <button
                              type="button"
                              onClick={() => noteaza(m.la, 'util')}
                              aria-label="Răspuns util"
                              className="rounded-full px-1.5 py-0.5 hover:bg-gray-100"
                            >
                              👍
                            </button>
                            <button
                              type="button"
                              onClick={() => noteaza(m.la, 'nu_prea')}
                              aria-label="Răspuns nu prea util"
                              className="rounded-full px-1.5 py-0.5 hover:bg-gray-100"
                            >
                              👎
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ),
            )}
            {trimite && (
              <div className="flex items-end gap-2">
                <Avatar />
                <p className="flex gap-1 rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-3.5 py-3" aria-label="Watt AI scrie">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" />
                </p>
              </div>
            )}
          </div>

          {eroare && <p className="bg-red-50 px-4 py-2 text-sm text-red-700">{eroare}</p>}

          {!aScris && !trimite && ramase > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-gray-100 px-4 pt-3">
              {INTREBARI.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void trimiteMesaj(q, 'rapid')}
                  className="rounded-full border border-primary/40 bg-white px-3 py-1.5 text-left text-xs text-secondary-dark hover:bg-primary/10"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {ramase > 0 ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void trimiteMesaj(text);
              }}
              className="flex items-end gap-2 px-4 py-3"
            >
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, WATT_FIRME_MAX_CARACTERE))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void trimiteMesaj(text);
                  }
                }}
                rows={1}
                placeholder="Scrieți o întrebare..."
                aria-label="Mesaj pentru Watt AI"
                className="max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border border-gray-300 px-3 py-2 text-[16px] sm:text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                type="submit"
                disabled={trimite || !text.trim()}
                className="h-10 shrink-0 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-dark disabled:opacity-50"
              >
                Trimite
              </button>
            </form>
          ) : (
            <p className="border-t border-gray-100 px-4 py-3 text-center text-xs text-gray-500">
              Ați folosit cele 5 mesaje de azi. Mâine puteți scrie din nou.
            </p>
          )}
        </div>
      )}

      {/* Bula extinsă: pastila „Watt AI” crește într-un card cu prezentarea lui
          Watt și două întrebări gata scrise (anunțul, cererile noi sau salutul).
          Cu × se strânge la loc în pastilă. */}
      {extinsa ? (
        <div
          role="dialog"
          aria-label="Watt AI pentru firme"
          className="fixed bottom-[calc(1rem+var(--bara-jos,0px))] left-4 z-40 w-[min(340px,calc(100vw-2rem))] origin-bottom-left overflow-hidden rounded-3xl bg-white shadow-2xl ring-4 ring-white animate-[wattGrow_280ms_cubic-bezier(0.2,0.9,0.3,1.15)]"
        >
          <div className="flex items-center gap-2.5 bg-primary py-2.5 pl-4 pr-2.5 text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20" aria-hidden>
              <Fulger className="h-5 w-5" />
            </span>
            <span className="flex-1 text-base font-semibold">Watt AI</span>
            <button
              type="button"
              onClick={inchideBalon}
              aria-label="Restrânge Watt AI"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div className="space-y-3 px-4 pb-4 pt-3.5 text-sm text-gray-800">
            {balon === 'anunt' && anunt ? (
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700">Anunț</p>
                <p className="line-clamp-5 leading-snug">{anunt.text}</p>
              </div>
            ) : (
              <p className="leading-snug text-gray-700">{INTRO_EXTINS}</p>
            )}

            {balon === 'cereri' && (
              <button
                type="button"
                onClick={() => void deschide('balon')}
                className="block w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left hover:bg-amber-100/70"
              >
                <span className="block font-semibold leading-snug text-gray-900">
                  {cereriNoiText(noi.length)}{' '}
                  {judete.length === 1 ? `în ${judete[0]}` : judete.length ? 'în județele dumneavoastră' : 'pe platformă'}{' '}
                  {deLa ? 'de la ultima vizită' : `din ultimele ${WATT_FIRME_CERERI_NOI_ZILE} zile`}
                  {gataNoi > 0 ? `, ${gataNoi} gata de ofertă` : ''}
                </span>
                <span className="mt-1 block text-xs leading-snug text-gray-600">{noi[0].rezumat}</span>
              </button>
            )}

            <div className="space-y-2">
              {optiuni.map((o, i) => (
                <button
                  key={o.text}
                  type="button"
                  onClick={() => void deschide('balon', o.intrebare)}
                  className={
                    i === 0
                      ? 'block w-full rounded-xl bg-primary px-3.5 py-2.5 text-left font-semibold text-white hover:bg-primary-dark'
                      : 'block w-full rounded-xl border border-primary/40 bg-white px-3.5 py-2.5 text-left text-secondary-dark hover:bg-primary/10'
                  }
                >
                  {o.text}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => (deschis ? setDeschis(false) : void deschide())}
          aria-label={deschis ? 'Închide Watt AI' : 'Deschide Watt AI pentru firme'}
          aria-expanded={deschis}
          title={deschis ? 'Închide' : 'Watt AI pentru firme'}
          className={
            // Deschis: pastila devine un buton rotund cu ×, pe același portocaliu, ca să se
            // vadă că fereastra de deasupra îi aparține și că de aici se închide (Radu, 1 dec).
            deschis
              ? 'fixed bottom-[calc(1rem+var(--bara-jos,0px))] left-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-xl ring-4 ring-white transition hover:bg-primary-dark'
              : 'fixed bottom-[calc(1rem+var(--bara-jos,0px))] left-4 z-40 flex h-14 items-center gap-2 rounded-full bg-primary pl-4 pr-5 text-base font-semibold text-white shadow-xl ring-4 ring-white transition hover:bg-primary-dark max-sm:h-12 max-sm:w-12 max-sm:justify-center max-sm:px-0'
          }
        >
          {deschis ? (
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          ) : (
            <>
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20" aria-hidden>
                <Fulger className="h-5 w-5" />
              </span>
              {/* Pe telefon doar fulgerul: pastila cu text acoperea cardurile. */}
              <span className="max-sm:sr-only">Watt AI</span>
              {(anunt || noi.length > 0) && (
                <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full bg-red-500 ring-2 ring-white" aria-hidden />
              )}
            </>
          )}
        </button>
      )}
    </>
  );
}
