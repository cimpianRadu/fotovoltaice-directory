// Pentru /admin/rapoarte-prosumator: citirea unui fișier (factura, captura) și schimbarea
// statusului. Sesiunea de admin e verificată de middleware pe tot /api/admin.

import { NextResponse, type NextRequest } from 'next/server';
import { getRaport, readRaportFisier, seteazaStatus, type RaportStatus } from '@/lib/raport-prosumator';

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') || '';
  const pathname = request.nextUrl.searchParams.get('p') || '';
  const raport = id ? await getRaport(id) : null;
  if (!raport || raport.fisiereSterseLa || !raport.fisiere.some((f) => f.pathname === pathname)) {
    return new NextResponse('Nu există', { status: 404 });
  }
  const result = await readRaportFisier(pathname);
  if (!result) return new NextResponse('Nu există', { status: 404 });
  return new NextResponse(result.stream, {
    headers: {
      'Content-Type': result.blob.contentType || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-cache',
    },
  });
}

const STATUSURI: RaportStatus[] = ['loc', 'asteptare', 'trimis', 'renuntat'];

export async function POST(request: Request) {
  const { id, status } = (await request.json().catch(() => ({}))) as { id?: string; status?: RaportStatus };
  if (!id || !status || !STATUSURI.includes(status)) {
    return NextResponse.json({ error: 'date lipsă' }, { status: 400 });
  }
  await seteazaStatus(id, status);
  return NextResponse.json({ ok: true });
}
