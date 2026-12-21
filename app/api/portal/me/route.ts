import { NextResponse } from 'next/server';
import { peekPortalEmail } from '@/lib/portal-session';
import {
  getClaimsForAccount,
  getCountyAlertPrefs,
  getFirmEmailGroup,
  getFirmIdentity,
  getLeadsSince,
  resolveGroupAlertPref,
} from '@/lib/sheets';
import { newLeadFilter } from '@/lib/cereri-noi';
import { MAX_ACTIVE_CLAIMS_PER_FIRM, countActiveClaimsForFirm } from '@/lib/sheets-shared';

// Cine e firma logată, pentru /cereri: cu cont, revendicarea și urmărirea se
// trimit dintr-un click, cu datele declarate ultima dată. Pagina /cereri e
// cache-uită (ISR), deci cookie-ul nu se poate citi acolo — se cere de aici,
// din client, la încărcare. Fără sesiune răspunde { me: null } și nu atinge
// Sheets, ca vizitatorul anonim să nu coste nimic.

export const dynamic = 'force-dynamic';

/** Județele bifate și câte cereri noi are firma în ele, pentru bara de jos de pe telefon. */
async function noiInJudete(email: string, claims: Awaited<ReturnType<typeof getClaimsForAccount>>) {
  try {
    const [emails, prefs, leads] = await Promise.all([
      getFirmEmailGroup(email),
      getCountyAlertPrefs(),
      getLeadsSince(new Date(0)),
    ]);
    const judete = resolveGroupAlertPref(prefs, emails)?.counties ?? [];
    const mine = new Set(emails);
    const isNew = newLeadFilter(claims, new Set(claims.filter((c) => mine.has(c.email)).map((c) => c.leadId)));
    return { judete, cereriNoi: leads.filter((l) => judete.includes(l.judet) && isNew(l)).length };
  } catch (err) {
    // Bara merge și fără cifră.
    console.error('[portal] /me, cereri noi:', err);
    return {};
  }
}

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const email = await peekPortalEmail();
    if (!email) return NextResponse.json({ me: null }, { headers });

    const [claims, identity] = await Promise.all([getClaimsForAccount(email), getFirmIdentity(email)]);
    return NextResponse.json(
      {
        me: {
          email,
          numeFirma: identity?.numeFirma ?? '',
          numeContact: identity?.numeContact ?? '',
          telefon: identity?.telefon ?? '',
          // Pentru bara „Conectat ca" de pe /cereri: câte locuri mai are firma
          // înainte ca revendicarea să fie refuzată de plafon.
          activeClaims: identity ? countActiveClaimsForFirm(claims, identity) : 0,
          maxActiveClaims: MAX_ACTIVE_CLAIMS_PER_FIRM,
          ...(await noiInJudete(email, claims)),
        },
      },
      { headers },
    );
  } catch (err) {
    console.error('[portal] /me:', err);
    // Fail-open spre formularul complet: firma poate revendica oricum.
    return NextResponse.json({ me: null }, { headers });
  }
}
