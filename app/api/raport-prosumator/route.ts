// Cererea de raport de prosumator (8 dec 2026). Primește doar ce trebuie ca să
// rezervăm un loc: emailul, puterea sistemului și zona. Factura vine după, pe
// /api/raport-prosumator/upload, cu tokenul întors de aici.

import { after, NextResponse } from 'next/server';
import { alertError } from '@/lib/alert';
import counties from '@/data/counties.json';
import {
  createRaportToken,
  creeazaRaport,
  locuriRamase,
  validEmail,
} from '@/lib/raport-prosumator';
import { sendRaportAnuntAdmin, sendRaportConfirmare } from '@/lib/raport-prosumator-email';

const JUDETE = new Set<string>((counties as { counties: string[] }).counties);

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Cerere invalidă.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!validEmail(email) || email.length > 200) {
    return NextResponse.json({ error: 'Adresa de email nu pare corectă.', field: 'email' }, { status: 400 });
  }
  const putere = Number(body.putereKw);
  const putereKw = Number.isFinite(putere) && putere > 0 && putere <= 200 ? Math.round(putere * 10) / 10 : null;
  const judet = typeof body.judet === 'string' && JUDETE.has(body.judet) ? body.judet : '';
  if (!judet) {
    return NextResponse.json({ error: 'Alegeți județul.', field: 'judet' }, { status: 400 });
  }
  const localitate = typeof body.localitate === 'string' ? body.localitate.trim().slice(0, 80) : '';
  const sursa = typeof body.sursa === 'string' ? body.sursa.slice(0, 120) : '';

  try {
    const { raport, nou, retrimiteLinkul } = await creeazaRaport({ email, putereKw, judet, localitate, sursa });
    const token = createRaportToken(raport.id);
    const ramase = await locuriRamase();
    if (!nou) {
      // Emailul are deja o cerere. Tokenul NU se întoarce în browser: oricine ar
      // scrie adresa altcuiva i-ar vedea fișierele și le-ar putea schimba. Linkul
      // pleacă doar pe adresa aceea, cel mult o dată pe oră.
      if (retrimiteLinkul && raport.status !== 'renuntat') after(() => sendRaportConfirmare(raport, token));
      return NextResponse.json({ existent: true, locuriRamase: ramase });
    }
    after(async () => {
      await sendRaportConfirmare(raport, token);
      await sendRaportAnuntAdmin(raport, 'nou', ramase);
    });
    return NextResponse.json({ id: raport.id, token, status: raport.status, locuriRamase: ramase, nou });
  } catch (err) {
    // Fără date personale în alertă: doar ce s-a întâmplat.
    await alertError({
      area: 'raport-prosumator',
      kind: 'salvare',
      message: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: 'N-am putut salva cererea. Încercați din nou.' }, { status: 500 });
  }
}
