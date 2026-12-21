import { emailClickTarget, isOpenToken, recordEmailClick } from '@/lib/lead-sends';
import { SITE_URL } from '@/lib/utils-shared';

// Linkul din emailurile cu cereri către firme (21 dec 2026): notează click-ul și
// duce firma pe /cereri sau în portal. Merge mai departe orice s-ar întâmpla: cod
// necunoscut, bază picată sau lentă, nimic nu are voie să oprească firma.

export const dynamic = 'force-dynamic';

/** Cât așteaptă firma după bază, cel mult. */
const DB_WAIT_MS = 1500;

function redirect(request: Request): Response {
  const target = emailClickTarget(new URL(request.url).searchParams.get('la'));
  return new Response(null, {
    status: 302,
    headers: {
      // Origine proprie, ca să meargă și local.
      Location: new URL(target, process.env.NODE_ENV === 'production' ? SITE_URL : request.url).toString(),
      'Cache-Control': 'no-store, private',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (isOpenToken(token)) {
    const leadId = new URL(emailClickTarget(new URL(request.url).searchParams.get('la')), SITE_URL).searchParams.get('cerere');
    const saved = recordEmailClick(token, leadId, request.headers.get('user-agent')).catch((err) =>
      console.error('[email-click]', err),
    );
    await Promise.race([saved, new Promise((r) => setTimeout(r, DB_WAIT_MS))]);
  }
  return redirect(request);
}

/** Programele care verifică linkurile cer doar antetul: nu e un click. */
export function HEAD(request: Request) {
  return redirect(request);
}
