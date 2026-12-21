import { NextResponse } from 'next/server';
import { getFullLeadById, isLeadClosed } from '@/lib/sheets';
import { verifyClientToken } from '@/lib/lead-client-token';
import { confirmaLuna, mutaLuna } from '@/lib/programate';
import { isLunaAleasaValida, isLuna } from '@/lib/programare-shared';

// Răspunsurile de pe /cerere/programare (16 dec 2026, lib/programate):
// „ramane” (luna rămâne, doar se notează) și „luna” (luna nouă, cererea rămâne
// sau revine în „Programate”). „Vreau oferte de acum” merge pe /cerere/actualizare.
// Tokenul din email dovedește că e clientul, ca la celelalte linkuri.

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const token = typeof body.token === 'string' ? body.token : '';
    const action = typeof body.action === 'string' ? body.action : '';
    const luna = typeof body.luna === 'string' ? body.luna.trim() : '';

    if (!id || !token || !verifyClientToken(token, id, 'programare')) {
      return NextResponse.json(
        { error: 'Legătura a expirat sau nu este validă. Scrieți-ne și o refacem.' },
        { status: 403 },
      );
    }
    if (action !== 'ramane' && action !== 'luna') {
      return NextResponse.json({ error: 'Acțiune necunoscută.' }, { status: 400 });
    }
    if (action === 'luna' && !isLunaAleasaValida(luna)) {
      return NextResponse.json({ error: 'Alegeți luna montajului.' }, { status: 400 });
    }

    const lead = await getFullLeadById(id);
    if (!lead) return NextResponse.json({ error: 'Cererea nu mai există.' }, { status: 404 });
    if (isLeadClosed(lead.crmStatus)) {
      return NextResponse.json(
        { error: 'Cererea a fost închisă. Dacă vreți oferte, trimiteți una nouă.' },
        { status: 409 },
      );
    }
    // Doar cererile cu montajul peste 3 luni au lună; celelalte se schimbă din /cerere/actualizare.
    if (lead.termen !== 'peste-3-luni' || !isLuna(lead.lunaMontaj)) {
      return NextResponse.json({ error: 'Cererea nu mai are o lună de montaj de schimbat.' }, { status: 409 });
    }

    if (action === 'ramane') {
      await confirmaLuna(lead);
      return NextResponse.json({ success: true });
    }
    const { intrataAcum } = await mutaLuna(lead, luna);
    return NextResponse.json({ success: true, intrataAcum });
  } catch (err) {
    console.error('Programare API error:', err);
    return NextResponse.json({ error: 'Eroare internă. Vă rugăm încercați din nou.' }, { status: 500 });
  }
}
