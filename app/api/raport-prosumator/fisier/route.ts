// Confirmarea din browser că un fișier a ajuns în Blob. Verificăm tokenul,
// calea și existența fișierului (`head`), apoi îl trecem în evidența cererii.
// La prima factură, Radu primește anunțul că raportul se poate face.

import { BlobNotFoundError } from '@vercel/blob';
import { after, NextResponse } from 'next/server';
import {
  TIPURI_FISIER,
  adaugaFisier,
  getRaport,
  headRaportFisier,
  isRaportPath,
  locuriRamase,
  verifyRaportToken,
  type TipFisier,
} from '@/lib/raport-prosumator';
import { sendRaportAnuntAdmin } from '@/lib/raport-prosumator-email';

export async function POST(request: Request) {
  try {
    const { id, token, tip, pathname, nume } = (await request.json()) as {
      id?: string;
      token?: string;
      tip?: TipFisier;
      pathname?: string;
      nume?: string;
    };
    if (!id || !token || !pathname || !tip || !TIPURI_FISIER.includes(tip)) {
      return NextResponse.json({ error: 'date lipsă' }, { status: 400 });
    }
    if (!verifyRaportToken(token, id) || !isRaportPath(pathname, id, tip)) {
      return NextResponse.json({ error: 'neautorizat' }, { status: 403 });
    }

    const inainte = await getRaport(id);
    if (!inainte) return NextResponse.json({ error: 'cererea nu există' }, { status: 404 });
    if (inainte.fisiere.some((f) => f.pathname === pathname)) {
      return NextResponse.json({ ok: true });
    }

    let blob;
    try {
      blob = await headRaportFisier(pathname);
    } catch (err) {
      if (err instanceof BlobNotFoundError) {
        return NextResponse.json({ error: 'fișierul nu există' }, { status: 404 });
      }
      throw err;
    }

    const dupa = await adaugaFisier(id, {
      tip,
      pathname,
      nume: typeof nume === 'string' ? nume.slice(0, 80) : pathname.split('/').pop() || '',
      size: blob.size,
      contentType: blob.contentType || '',
      la: new Date().toISOString(),
    });

    const primaFactura =
      tip === 'factura' && !inainte.fisiere.some((f) => f.tip === 'factura');
    if (dupa && primaFactura && dupa.status !== 'asteptare') {
      const ramase = await locuriRamase();
      after(() => sendRaportAnuntAdmin(dupa, 'gata', ramase));
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[raport-prosumator] fișier:', err);
    return NextResponse.json({ error: 'Eroare internă' }, { status: 500 });
  }
}
