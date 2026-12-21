import 'server-only';
import { isPubliclyClaimable, maxClaimsForLead, type NewLead } from './sheets';
import { claimOccupiesLeadSlot } from './sheets-shared';
import { calendarAgeDays } from './utils-shared';

/** Cât de proaspătă e o cerere care merită sunată azi. */
export const NEW_LEADS_DAYS = 7;

type Claim = Parameters<typeof claimOccupiesLeadSlot>[0] & { leadId: string };

/**
 * Cererile pe care firma le poate lua acum: din ultima săptămână, cu loc liber,
 * nerevendicate de ea. Aceeași regulă pe cardul contului și pe bara de jos.
 */
export function newLeadFilter(claims: Claim[], claimedByFirm: Set<string>): (l: NewLead) => boolean {
  const held = new Map<string, number>();
  for (const c of claims) {
    if (claimOccupiesLeadSlot(c)) held.set(c.leadId, (held.get(c.leadId) || 0) + 1);
  }
  return (l) =>
    isPubliclyClaimable(l) &&
    calendarAgeDays(l.reactivataLa || l.timestamp) <= NEW_LEADS_DAYS &&
    !claimedByFirm.has(l.timestamp) &&
    (held.get(l.timestamp) || 0) < maxClaimsForLead(l.timestamp);
}
