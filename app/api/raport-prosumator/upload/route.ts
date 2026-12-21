// Autorizează urcarea facturii și a capturii invertorului direct din browser în
// Blob privat. Ca la pozele cererilor (/api/leads/poze): tokenul semnat leagă
// urcarea de cererea omului, iar calea trebuie să fie în folderul ei.

import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import {
  RAPORT_FISIERE_MAX,
  RAPORT_FISIER_MAX_BYTES,
  RAPORT_FISIER_TYPES,
  TIPURI_FISIER,
  getRaport,
  isRaportPath,
  verifyRaportToken,
  type TipFisier,
} from '@/lib/raport-prosumator';

function readPayload(raw: string | null): { id: string; token: string; tip: TipFisier } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; token?: unknown; tip?: unknown };
    if (typeof v.id !== 'string' || typeof v.token !== 'string') return null;
    if (!TIPURI_FISIER.includes(v.tip as TipFisier)) return null;
    return { id: v.id, token: v.token, tip: v.tip as TipFisier };
  } catch {
    return null;
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const payload = readPayload(clientPayload);
        if (!payload || !verifyRaportToken(payload.token, payload.id)) {
          throw new Error('Legătura de încărcare a expirat. Scrieți-ne și v-o trimitem din nou.');
        }
        if (!isRaportPath(pathname, payload.id, payload.tip)) {
          throw new Error('Cale de fișier nepermisă.');
        }
        const raport = await getRaport(payload.id);
        if (!raport) throw new Error('Cererea nu mai există.');
        if (raport.fisiere.filter((f) => f.tip === payload.tip).length >= RAPORT_FISIERE_MAX) {
          throw new Error(`Sunt deja ${RAPORT_FISIERE_MAX} fișiere de acest tip.`);
        }
        return {
          allowedContentTypes: RAPORT_FISIER_TYPES,
          maximumSizeInBytes: RAPORT_FISIER_MAX_BYTES,
          addRandomSuffix: true,
        };
      },
      // Evidența o scrie /api/raport-prosumator/fisier, la confirmarea din
      // browser: webhookul nu ajunge pe localhost (vezi /api/leads/poze).
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error('[raport-prosumator] upload token:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Eroare la încărcare' },
      { status: 400 },
    );
  }
}
