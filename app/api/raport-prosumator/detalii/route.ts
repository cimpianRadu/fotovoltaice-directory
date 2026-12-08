// Detaliile opționale, după ce locul e rezervat: când s-a montat sistemul, cât
// a costat (pentru recuperarea investiției) și firma. Un abandon aici nu mai
// costă cererea.

import { NextResponse } from 'next/server';
import { salveazaDetalii, verifyRaportToken } from '@/lib/raport-prosumator';

export async function POST(request: Request) {
  try {
    const { id, token, montat, costLei, firma } = (await request.json()) as Record<string, unknown>;
    if (typeof id !== 'string' || typeof token !== 'string' || !verifyRaportToken(token, id)) {
      return NextResponse.json({ error: 'neautorizat' }, { status: 403 });
    }
    const cost = Number(String(costLei ?? '').replace(/[^\d]/g, ''));
    await salveazaDetalii(id, {
      montat: typeof montat === 'string' ? montat.trim().slice(0, 40) : '',
      costLei: Number.isFinite(cost) && cost > 0 && cost < 10_000_000 ? cost : null,
      firma: typeof firma === 'string' ? firma.trim().slice(0, 120) : '',
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[raport-prosumator] detalii:', err);
    return NextResponse.json({ error: 'Eroare internă' }, { status: 500 });
  }
}
