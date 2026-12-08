import { NextResponse } from 'next/server';
import { stergeFisiereVechi } from '@/lib/raport-prosumator';

// Promisiunea de pe /raport-prosumator: factura și capturile se șterg la 30 de
// zile după ce trimitem raportul (60 de zile, dacă raportul n-a mai plecat).
// Zilnic; `?dry=1` nu există, fiindcă ștergerea e chiar ce s-a promis.

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const result = await stergeFisiereVechi();
  return NextResponse.json({ ok: true, ...result });
}
