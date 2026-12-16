'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ChoiceField from '@/components/forms/ChoiceField';
import { dataIntrareLabel, lunaLabel } from '@/lib/programare-shared';

// Cele trei lucruri pe care le poate face clientul cu o cerere programată:
// confirmă luna, o schimbă, sau cere oferte de acum (pagina /cerere/actualizare).

interface ProgramareFormProps {
  id: string;
  token: string;
  luna: string;
  lunaScurta: string;
  /** Cererea a intrat deja la firme: o lună nouă o scoate din feed până la noua dată. */
  inFeed: boolean;
  /** A venit din butonul „Da, rămâne …” din email: întrebarea stă prima. */
  intreaba: boolean;
  options: { value: string; label: string }[];
  acumUrl: string;
  renuntUrl: string;
  judet: string;
}

type Done = { kind: 'ramane' } | { kind: 'luna'; luna: string; intrataAcum: boolean };

export default function ProgramareForm({
  id,
  token,
  luna,
  lunaScurta,
  inFeed,
  intreaba,
  options,
  acumUrl,
  renuntUrl,
  judet,
}: ProgramareFormProps) {
  const [nouaLuna, setNouaLuna] = useState('');
  const [busy, setBusy] = useState<'ramane' | 'luna' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  async function send(action: 'ramane' | 'luna') {
    setError(null);
    if (action === 'luna' && !nouaLuna) {
      setError('Alegeți luna nouă.');
      return;
    }
    setBusy(action);
    try {
      const res = await fetch('/api/leads/programare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, token, action, luna: nouaLuna }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof json.error === 'string' ? json.error : 'A apărut o eroare. Încercați din nou.');
        return;
      }
      setDone(action === 'ramane' ? { kind: 'ramane' } : { kind: 'luna', luna: nouaLuna, intrataAcum: Boolean(json.intrataAcum) });
    } catch {
      setError('A apărut o eroare. Încercați din nou.');
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <h2 className="font-bold text-emerald-900">Am notat ✓</h2>
        <p className="mt-2 text-sm leading-relaxed text-emerald-800">
          {done.kind === 'ramane'
            ? `Mulțumim! Pe ${dataIntrareLabel(luna)}, cererea intră la firmele de instalare din județul ${judet}.`
            : done.intrataAcum
              ? `Am mutat montajul în ${lunaLabel(done.luna)}. Cererea a intrat chiar acum la firmele din județul ${judet}, iar cele care o preiau vă sună direct.`
              : `Am mutat montajul în ${lunaLabel(done.luna)}. Pe ${dataIntrareLabel(done.luna)}, cererea intră la firmele de instalare din județul ${judet}.`}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-5">
      {intreaba && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-bold text-gray-900">Rămâne montajul în {lunaScurta}?</h2>
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="mt-3 w-full"
            disabled={busy !== null}
            onClick={() => send('ramane')}
          >
            {busy === 'ramane' ? 'Se salvează...' : `Da, rămâne ${lunaScurta}`}
          </Button>
        </div>
      )}

      <div className="rounded-xl border border-border bg-white p-5">
        <h2 className="font-bold text-gray-900">S-a mutat montajul?</h2>
        <p className="mt-1 text-sm text-gray-600">
          {inFeed
            ? 'Alegeți luna nouă. Firmele primesc cererea din nou cu o lună înainte.'
            : 'Alegeți luna nouă. Cererea intră la firme cu o lună înainte de ea.'}
        </p>
        <div className="mt-4">
          <ChoiceField
            name="lunaMontaj"
            label="Luna montajului"
            options={options.filter((o) => o.value !== luna)}
            value={nouaLuna}
            onChange={(_, v) => setNouaLuna(v)}
          />
        </div>
        <Button
          type="button"
          variant={intreaba ? 'outline' : 'primary'}
          className="mt-4 w-full"
          disabled={busy !== null}
          onClick={() => send('luna')}
        >
          {busy === 'luna' ? 'Se salvează...' : 'Salvez luna nouă'}
        </Button>
      </div>

      {!inFeed && (
        <div className="rounded-xl border border-border bg-white p-5">
          <h2 className="font-bold text-gray-900">V-ați hotărât mai devreme?</h2>
          <p className="mt-1 text-sm text-gray-600">
            Cererea intră la firmele din județ chiar azi, iar cele care o preiau vă sună direct.
          </p>
          <Button href={acumUrl} variant="outline" className="mt-4 w-full">
            Vreau oferte de acum
          </Button>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <p className="text-sm text-gray-500">
        Nu mai doriți oferte?{' '}
        <a href={renuntUrl} className="underline hover:no-underline">
          Închideți cererea
        </a>
        .
      </p>
    </div>
  );
}
