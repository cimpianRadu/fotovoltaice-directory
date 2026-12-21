// Clientul spune că a vorbit cu o firmă → firma trece singură pe „În discuții”
// (15 dec 2026). Radu: „dacă beneficiarul marchează că a vorbit, ar trebui să
// mutăm automat în discuții, cu update de la beneficiar”.
//
// Doar de pe „De sunat” și „Nu răspunde”: acolo statusul firmei rămăsese în
// urmă. Restul statusurilor (ofertă, concretizat, neconcretizat) le lăsăm cum
// le-a pus firma. După mutare, firma poate trece cererea pe orice alt status.
// Ce a spus clientul apare deja pe card, la „Update de la client”
// (lib/portal-client-updates), deci aici schimbăm doar statusul.

import 'server-only';
import { revalidatePath } from 'next/cache';
import { setClaimFirmStatus, type LeadClaim } from './sheets';
import type { ClaimStatus } from './sheets-shared';

/**
 * Răspunsurile clientului care înseamnă „am vorbit cu firma”: din cont
 * (`sunat`, `oferta`, `refuzat`) și din emailul „Ați găsit o ofertă bună?”
 * (`fara-oferta`, `oferta`, `refuzata`).
 */
const CLIENT_SAYS_CONTACTED = new Set(['sunat', 'oferta', 'refuzat', 'fara-oferta', 'refuzata']);

const BEHIND: readonly ClaimStatus[] = ['de_sunat', 'nu_raspunde'];

export function clientMovesClaimToDiscutii(claim: Pick<LeadClaim, 'firmStatus' | 'releasedAt' | 'proba'>, says: string): boolean {
  return !claim.proba && !claim.releasedAt && BEHIND.includes(claim.firmStatus) && CLIENT_SAYS_CONTACTED.has(says);
}

/** Mută pe „În discuții” revendicările la care clientul spune că a vorbit cu firma. Nu aruncă: răspunsul clientului e deja salvat. */
export async function moveClaimsFromClient(items: { claim: LeadClaim; says: string }[]): Promise<void> {
  let moved = 0;
  for (const { claim, says } of items) {
    if (!clientMovesClaimToDiscutii(claim, says)) continue;
    try {
      await setClaimFirmStatus(claim.timestamp, claim.leadId, 'discutii', false, 'client');
      moved++;
    } catch (err) {
      console.error('[client] mutare pe discuții:', claim.timestamp, err);
    }
  }
  if (moved) {
    revalidatePath('/admin/crm');
    revalidatePath('/admin/firme');
  }
}
