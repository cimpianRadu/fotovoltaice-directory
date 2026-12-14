/**
 * Linkul din reclamă. Implicit punem UTM-urile noastre peste `baseUrl`. Un
 * partener care își măsoară singur campania trimite linkul gata făcut
 * (`exactUrl`): pe acela nu-l atingem, altfel îi stricăm raportul, iar un al
 * doilea „?" ar strica și linkul.
 */
export function sponsorHref(
  sponsor: { baseUrl: string; exactUrl?: string },
  utm: Record<string, string>,
): string {
  if (sponsor.exactUrl) return sponsor.exactUrl;
  const url = new URL(sponsor.baseUrl);
  for (const [key, value] of Object.entries(utm)) url.searchParams.set(key, value);
  return url.toString();
}
