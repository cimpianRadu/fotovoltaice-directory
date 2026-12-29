import 'server-only';
import lista from '@/data/afm-baterii-instalatori.json';
import { normalizeFirmName } from './sheets-shared';

/**
 * Firmele cu cont în portal, dar fără fișă în director (deci fără slug): potrivire pe
 * denumirea întreagă din lista AFM. Strictă intenționat: „X PFA” nu e „X SRL”, iar un
 * nume scris pe jumătate nu primește eticheta. Mai bine lipsește decât să fie greșită.
 */
const cheie = (nume: string) =>
  normalizeFirmName(nume.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''));

const APROBATE = new Set(lista.aprobati.map((a) => cheie(a.nume)));

export function peListaCasaVerdeBaterii(numeFirma: string): boolean {
  const k = cheie(numeFirma);
  if (!k || /\bp\.?\s*f\.?\s*a\b|\bi\.?\s*i\.?(\s|$)/i.test(numeFirma)) return false;
  return APROBATE.has(k);
}
