import { NextResponse, type NextRequest } from 'next/server';
import { getOffer, readOfferFile, recordOfferView } from '@/lib/oferte';

// Fișierul unei oferte, deschis din „Vezi ce vede clientul”. Păzit de middleware, ca
// tot /api/admin. Se notează ca vizualizare de admin: nu apare „clientul a deschis-o”
// și nu pleacă email către firmă.

export async function GET(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get('id'));
  const f = Number(request.nextUrl.searchParams.get('f') ?? 0);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(f) || f < 0) {
    return new NextResponse('Cerere invalidă', { status: 400 });
  }
  const offer = await getOffer(id);
  const file = offer?.filesFull[f];
  if (!offer || !file) return new NextResponse('Nu există', { status: 404 });
  const result = await readOfferFile(file.pathname);
  if (!result) return new NextResponse('Nu există', { status: 404 });
  await recordOfferView(offer.id, f, 'admin');
  return new NextResponse(result.stream, {
    headers: {
      'Content-Type': file.contentType || result.blob.contentType || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${file.name.replace(/"/g, '')}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-cache',
    },
  });
}
