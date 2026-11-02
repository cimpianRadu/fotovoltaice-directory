import { NextResponse, after } from 'next/server';
import { getClaimsForLeadView } from '@/lib/sheets';
import { deliveredClaims, describeLead, leadForViewer } from '@/lib/client-account';
import { NOTE_MAX } from '@/lib/client-account-shared';
import { recordClientEvent } from '@/lib/client-events';
import { sendOfferNoteToFirm } from '@/lib/email-cont';
import { addOfferNote, deleteOfferNote, getOffer } from '@/lib/oferte';

// Mesajul clientului despre o ofertă (2 nov 2026): POST îl trimite firmei care a
// făcut oferta, în portal și pe email, DELETE îl scoate din cont și din portal.

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const leadId = typeof body?.leadId === 'string' ? body.leadId : '';
  const offerId = typeof body?.offerId === 'number' && Number.isInteger(body.offerId) ? body.offerId : 0;
  const nota = typeof body?.nota === 'string' ? body.nota.trim().slice(0, NOTE_MAX) : '';
  if (!leadId || !offerId || !nota) return NextResponse.json({ error: 'Scrieți mesajul întâi.' }, { status: 400 });
  const access = await leadForViewer(leadId);
  if (!access) return NextResponse.json({ error: 'Intrați în cont ca să continuați.' }, { status: 401 });
  try {
    const offer = await getOffer(offerId);
    if (!offer || offer.leadId !== leadId) return NextResponse.json({ error: 'Oferta nu există.' }, { status: 404 });
    // Firma care a renunțat nu mai lucrează la cerere, deci n-are de ce să primească mesaje.
    const active = deliveredClaims(await getClaimsForLeadView(access.lead), leadId).some((c) => c.timestamp === offer.claimTs);
    if (!active) return NextResponse.json({ error: 'Firma nu mai lucrează la cererea dumneavoastră.' }, { status: 409 });

    const result = await addOfferNote(offerId, leadId, nota);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });

    after(async () => {
      try {
        await recordClientEvent(leadId, 'nota_oferta', { firma: offer.firmName, nota });
        await sendOfferNoteToFirm(leadId, result.note.id, offer.firmEmail, {
          firmName: offer.firmName,
          judet: access.lead.judet,
          descriere: describeLead(access.lead),
          nota,
        });
      } catch (err) {
        console.error('[cont] mesaj ofertă, anunț:', err);
      }
    });
    return NextResponse.json({ ok: true, note: result.note });
  } catch (err) {
    console.error('[cont] mesaj ofertă:', err);
    return NextResponse.json({ error: 'A apărut o eroare. Încercați din nou.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const leadId = typeof body?.leadId === 'string' ? body.leadId : '';
  const id = typeof body?.id === 'number' && Number.isInteger(body.id) ? body.id : 0;
  if (!leadId || !id) return NextResponse.json({ error: 'Mesajul nu există.' }, { status: 400 });
  const access = await leadForViewer(leadId);
  if (!access) return NextResponse.json({ error: 'Intrați în cont ca să continuați.' }, { status: 401 });
  try {
    if (!(await deleteOfferNote(leadId, id))) return NextResponse.json({ error: 'Mesajul nu există.' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[cont] ștergere mesaj ofertă:', err);
    return NextResponse.json({ error: 'A apărut o eroare. Încercați din nou.' }, { status: 500 });
  }
}
