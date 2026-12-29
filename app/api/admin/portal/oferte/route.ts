import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { firmPaymentBlocked, setOfferFirm } from '@/lib/oferte';

/**
 * Pornește sau oprește ofertele prin platformă pentru o firmă, din /admin/portal.
 * Primește toate adresele contului, pe care cardul le știe deja.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const emails: string[] = Array.isArray(body?.emails)
      ? body.emails.map((e: unknown) => String(e || '').trim()).filter(Boolean)
      : [];
    if (!emails.length || typeof body?.on !== 'boolean') {
      return NextResponse.json({ error: 'Cerere invalidă.' }, { status: 400 });
    }
    if (body.on && (await firmPaymentBlocked(emails))) {
      return NextResponse.json({ error: 'Firma e oprită până plătește. Redă-i întâi accesul.' }, { status: 409 });
    }
    await setOfferFirm(emails, body.on);
    revalidatePath('/admin/portal');
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[admin] firme oferte:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Eroare internă' },
      { status: 500 },
    );
  }
}
