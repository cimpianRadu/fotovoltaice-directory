import slugs from '@/data/afm-baterii-firme-platforma.json';

/**
 * Firmele noastre de pe lista AFM a instalatorilor aprobați la Casa Verde Baterii (17 dec 2026).
 * Lista întreagă e în data/afm-baterii-instalatori.json; aici stau doar slug-urile, ca fișierul să
 * poată intra și în componentele de client (CompanyCard). Se regenerează cu
 * scripts/afm-baterii-instalatori.py la fiecare listă nouă AFM.
 */
const ON_LIST = new Set<string>(slugs);

export const CVB_INSTALATORI_DATA = '17 decembrie 2026';

export function isCasaVerdeBaterii(slug: string | undefined | null): boolean {
  return !!slug && ON_LIST.has(slug);
}
