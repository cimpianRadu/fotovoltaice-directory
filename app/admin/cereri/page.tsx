import Link from 'next/link';
import {
  getClaims,
  getLeadsSince,
  isLeadInformez,
  isPriorityHeld,
  isPubliclyClaimable,
  isTestLead,
  leadFreshSince,
  type LeadClaim,
  type NewLead,
} from '@/lib/sheets';
import {
  LEAD_STATUS_LABELS,
  claimOccupiesLeadSlot,
  parseRequestedFirms,
} from '@/lib/sheets-shared';
import { maxClaimsForLead } from '@/lib/sheets';
import { CLICKS_SINCE, getLeadsActivity, type LeadActivity } from '@/lib/admin-cereri';
import { firmDisplayName } from '@/lib/client-account';
import { normalizePhone } from '@/lib/sheets-shared';
import {
  SITE_URL,
  TIMELINE_OPTIONS,
  getFinancingTone,
  getProjectTypeLabel,
  isRetrofit,
  type FinancingTone,
} from '@/lib/utils-shared';
import { mountingForRoof, parseConsumLunar, sizeKwp } from '@/lib/pv-estimate';
import { digestRow } from '@/lib/open-leads-digest';
import ShareLeadButton from '../crm/ShareLeadButton';
import CopyLinkButton from './CopyLinkButton';
import WhatsAppButton from './WhatsAppButton';
import {
  CAUTAT_LINISTE_ZILE,
  getLastWhatsappAt,
  getWhatsappOpened,
  whatsappCautatFor,
  whatsappCheckFor,
  type WhatsappKind,
} from '@/lib/whatsapp-verificare';
import { getFirmTries, type FirmTried } from '@/lib/firma-cautat';
import {
  ETAPE,
  EtapaBadge,
  FinancingBadge,
  FirmStatusChip,
  TimelineBadge,
  ago,
  cerereHref,
  fmtDateTime,
  fmtDay,
  hotScore,
  isEtapaOpen,
  isHot,
  leadEtapa,
  type Etapa,
} from './shared';
import ActivityTable from './ActivityTable';
import { SituatieCell } from './Situatie';
import { FLAG_META, FLAG_ORDER, computeSituatie, type Flag, type SituatieRow } from '@/lib/situatie-cereri';
import { getWhatsappThreads, type WhatsappThread } from '@/lib/whatsapp-tracking';

export const dynamic = 'force-dynamic';

// Toate cererile într-un tabel (24 oct 2026, cerut de Radu): când a intrat, în ce
// stare e, ce firme au preluat-o și unde e fiecare, dacă clientul își urmărește
// cererea din cont și de câte ori a fost apăsată pe /cereri. Fișa fiecărei
// cereri (/admin/cereri/[id]) are restul: detaliile, cronologia și acțiunile.
// Click pe un rând arată cronologia într-un modal, fără să pleci din listă.
//
// 26 oct 2026, tot Radu: cererea reconfirmată de client („încă vreau oferte”)
// sau reactivată („sunt gata”) se ordonează după data aceea, ca în /cereri, și
// scrie lângă dată că e reconfirmată. Linkurile publice se copiază de aici,
// pentru firmele care le cer pe WhatsApp (East Solar: „dă-mi link-urile”).
//
// 12 nov 2026: butonul „WhatsApp: ofertă bună?” pe cererile unde o firmă a
// trimis ofertă (lib/whatsapp-verificare), plus filtrul
// `wa=1` cu cele încă neîntrebate.
// 13 nov 2026: același buton, „WhatsApp: ce firmă?”, pe cererile închise pe
// altundeva pe care le-a revendicat o firmă. Intră în același filtru.
// 18 nov 2026: „WhatsApp: mai căutați?”, pe cererile deschise ținute de o firmă
// fără ofertă (sau „mă informez”) și fără nicio mișcare de 7+ zile. Tot în filtru.
// 8 dec 2026: „Situația cererilor” s-a mutat aici, cerut de Radu („să văd totul
// într-un singur loc”): coloana „Ce a zis clientul” (email, link, WhatsApp, firma
// numită, de unde vine fiecare semnal) și filtrul „Semnal”, care merge cu restul.
// Tot atunci, deasupra: „Încă vor oferte”, lista de trimis firmelor.

type EtapaFilter = '' | 'deschise' | Etapa;
type ContFilter = '' | 'da' | 'nu';
type Sort = 'intrare' | 'miscare' | 'hot';

const FINANCING_FILTERS: { key: FinancingTone; label: string }[] = [
  { key: 'ready', label: 'Fonduri proprii' },
  { key: 'credit', label: 'Caută finanțare' },
  { key: 'program', label: 'Așteaptă program' },
  { key: 'unknown', label: 'Nu știe / necompletat' },
];

interface Props {
  searchParams: Promise<{
    etapa?: string;
    cont?: string;
    judet?: string;
    q?: string;
    sort?: string;
    bani?: string;
    termen?: string;
    hot?: string;
    kw?: string;
    wa?: string;
    semnal?: string;
  }>;
}

const KW_FILTERS = [10, 30, 100];

/**
 * Puterea cererii, pentru filtrul „Putere”: cea declarată sau, fără ea,
 * estimarea din consum pe care o vede și firma pe /cereri. La extindere și
 * doar baterie puterea declarată e a sistemului pe care omul îl are deja, nu
 * lucrarea cerută, deci nu trece de niciun prag.
 */
function leadKw(lead: NewLead): { kw: number; estimated: boolean } {
  if (isRetrofit(lead.tipLucrare)) return { kw: 0, estimated: false };
  const declared = Number.parseFloat(lead.putere);
  if (declared > 0) return { kw: declared, estimated: false };
  const consum = parseConsumLunar(lead.consumLunar);
  if (!consum) return { kw: 0, estimated: false };
  return { kw: sizeKwp(consum.kwhLunar, lead.judet, mountingForRoof(lead.tipAcoperis)), estimated: true };
}

/** Linkul public al cererii cu cele două rânduri din rezumatul de luni, fără date de contact. */
function shareBlock(lead: NewLead): string {
  const row = digestRow(lead);
  return [`${row.judet} · ${row.titlu}`, row.detalii, `${SITE_URL}/cereri?cerere=${lead.timestamp}`]
    .filter(Boolean)
    .join('\n');
}

/** „reconfirmată” (emailul „mai căutați oferte?”) sau „reactivată” (după „mă informez”). */
function freshLabel(lead: NewLead, fresh: string): string | null {
  if (fresh === lead.timestamp) return null;
  return fresh === lead.confirmataLa ? 'reconfirmată' : 'reactivată';
}

/** Ultima mișcare reală pe cerere: oamenii, nu emailurile automate. */
function lastActivity(lead: NewLead, claims: LeadClaim[], activity: LeadActivity | undefined): string {
  const dates: string[] = [lead.timestamp, lead.reactivataLa, lead.confirmataLa];
  if (lead.raspunsClient) dates.push(lead.raspunsClient.split(' ')[1] || '');
  for (const n of lead.notes) dates.push(n.date);
  for (const c of claims) {
    dates.push(c.timestamp, c.approvedAt, c.offeredAt, c.releasedAt, c.contactedAt);
    for (const n of c.firmNotes) dates.push(n.date);
  }
  if (activity) dates.push(activity.lastChange || '', activity.clientLastView || '');
  return dates
    .filter((d) => d && Number.isFinite(Date.parse(d)))
    .reduce((max, d) => (Date.parse(d) > Date.parse(max) ? d : max), lead.timestamp);
}

/**
 * Când a ajuns firma în starea de acum, dacă se știe: din jurnal (din 24 oct),
 * din data ofertei sau a renunțării, ori preluarea pentru „De sunat”. Altfel
 * null: o dată pusă lângă „Concretizat” care e de fapt data ofertei ar minți.
 */
function claimStatusSince(c: LeadClaim, activity: LeadActivity | undefined): string | null {
  const logged = activity?.claimStatusChanges.get(c.timestamp);
  if (logged) return logged;
  if (c.firmStatus === 'ofertat' && c.offeredAt) return c.offeredAt;
  if (c.firmStatus === 'pierdut' && c.releasedAt) return c.releasedAt;
  if (c.firmStatus === 'de_sunat') return c.timestamp;
  return null;
}

function ClientCell({ activity, lead }: { activity: LeadActivity | undefined; lead: NewLead }) {
  if (!activity) return <span className="text-slate-300">—</span>;
  const { account, clientViews, clientLastView, followClicked } = activity;
  let label: string;
  let tone: string;
  if (account?.deletedAt) {
    label = 'Cont șters';
    tone = 'text-slate-400';
  } else if (account?.verifiedAt) {
    label = 'Intrat în cont';
    tone = 'text-emerald-700 font-medium';
  } else if (clientViews > 0) {
    label = 'Și-a deschis pagina';
    tone = 'text-emerald-700';
  } else if (followClicked) {
    label = 'A apăsat „Urmăriți”';
    tone = 'text-slate-600';
  } else {
    // Contul se creează singur la cerere din 23 oct; înainte nu exista.
    return (
      <span className="text-slate-300">
        {Date.parse(lead.timestamp) < Date.parse(CLICKS_SINCE) ? '—' : 'nu'}
      </span>
    );
  }
  return (
    <div>
      <div className={tone}>{label}</div>
      {clientViews > 0 && (
        <div className="text-[11px] text-slate-400">
          {clientViews} {clientViews === 1 ? 'vizită' : 'vizite'}
          {clientLastView && ` · ultima ${ago(clientLastView)}`}
        </div>
      )}
    </div>
  );
}

function ViewsCell({ activity, lead }: { activity: LeadActivity | undefined; lead: NewLead }) {
  if (!activity) return <span className="text-slate-300">—</span>;
  const { visitors } = activity.clicks;
  // Click-urile se numără de pe 23 oct seara: 0 pe o cerere mai veche nu înseamnă nimic.
  if (visitors === 0 && Date.parse(lead.timestamp) < Date.parse(CLICKS_SINCE)) {
    return <span className="text-slate-300">—</span>;
  }
  // Firmele logate care au apăsat, cu numele lor (altfel emailul din portal).
  const firms = activity.clickFirms.map(({ email, name }) => ({
    email,
    label: name ? firmDisplayName(name) : email,
  }));
  return (
    <div className="tabular-nums">
      <span className={visitors > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'}>{visitors}</span>
      {firms.length > 0 && (
        <ul className="mt-0.5 space-y-0.5 text-[11px] leading-tight text-slate-500">
          {firms.map((f) => (
            <li key={f.email} title={f.email} className="max-w-[10rem] truncate">
              {f.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Clientul a spus-o acum peste 30 de zile: întâi reconfirmi, apoi trimiți. */
function saidLongAgo(iso: string): boolean {
  return Date.now() - Date.parse(iso) > 30 * 86_400_000;
}

function Pill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
        active
          ? 'bg-slate-900 text-white'
          : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-900'
      }`}
    >
      {children}
    </Link>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-16 shrink-0 text-[11px] font-medium tracking-wide text-slate-400 uppercase">
        {label}
      </span>
      {children}
    </div>
  );
}

export default async function CereriPage({ searchParams }: Props) {
  const params = await searchParams;
  const etapa = (params.etapa ?? '') as EtapaFilter;
  const cont = (params.cont ?? '') as ContFilter;
  const judet = params.judet ?? '';
  const q = (params.q ?? '').trim();
  const sort: Sort = params.sort === 'miscare' || params.sort === 'hot' ? params.sort : 'intrare';
  const bani = (params.bani ?? '') as FinancingTone | '';
  const termen = params.termen ?? '';
  const hot = params.hot === '1';
  const kwMin = Number(params.kw) > 0 ? Number(params.kw) : 0;
  const wa = params.wa === '1';
  // „orice” = cu cel puțin un semnal; altfel un semnal anume.
  const semnal: '' | 'orice' | Flag =
    params.semnal === 'orice' || (FLAG_ORDER as string[]).includes(params.semnal ?? '')
      ? (params.semnal as 'orice' | Flag)
      : '';

  let leads: NewLead[];
  let claims: LeadClaim[];
  try {
    [leads, claims] = await Promise.all([getLeadsSince(new Date(0)), getClaims()]);
  } catch (err) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Nu am putut citi din Google Sheets: {err instanceof Error ? err.message : String(err)}
      </div>
    );
  }

  // Retrimiterile comasate nu sunt cereri, iar cele de test nu sunt ale nimănui.
  leads = leads.filter((l) => !l.duplicatAl && !isTestLead(l));

  let activityById: Map<string, LeadActivity> | null = null;
  let dbError = '';
  try {
    activityById = await getLeadsActivity(leads);
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }
  let waOpened = new Map<string, string>();
  let waFirmaOpened = new Map<string, string>();
  let waStatusOpened = new Map<string, string>();
  let waCautatOpened = new Map<string, string>();
  let waLast = new Map<string, string>();
  let tries = new Map<string, FirmTried>();
  let threads: WhatsappThread[] = [];
  try {
    const ids = leads.map((l) => l.timestamp);
    [waOpened, waFirmaOpened, waStatusOpened, waCautatOpened, waLast, tries, threads] = await Promise.all([
      getWhatsappOpened(ids),
      getWhatsappOpened(ids, 'firma'),
      getWhatsappOpened(ids, 'status'),
      getWhatsappOpened(ids, 'cautat'),
      getLastWhatsappAt(ids),
      getFirmTries(claims),
      getWhatsappThreads(),
    ]);
  } catch (err) {
    dbError ||= err instanceof Error ? err.message : String(err);
  }
  // Pe toate cererile, nu doar din septembrie: tabelul le arată pe toate.
  const situatie = new Map<string, SituatieRow>(
    computeSituatie(leads, claims, threads, { toate: true }).map((r) => [r.lead.timestamp, r]),
  );
  const waOpenedAt = (kind: WhatsappKind, id: string) =>
    (kind === 'firma' ? waFirmaOpened : kind === 'status' ? waStatusOpened : kind === 'cautat' ? waCautatOpened : waOpened).get(id) ?? null;
  // „Mai căutați?” cere ultima mișcare; fără activitatea din DB nu-l arătăm (ar ieși pe cereri mișcate de curând).
  // „V-a căutat o firmă” trece înaintea celorlalte, iar după el pauza ține și pentru ele.
  const renderedAt = new Date().getTime();
  const waCheck = (lead: NewLead, cl: LeadClaim[]) => {
    const sentAt = waCautatOpened.get(lead.timestamp) ?? null;
    const cautat = whatsappCautatFor(lead, cl, tries, waLast.get(lead.timestamp) ?? null, sentAt, renderedAt);
    if (cautat) return cautat;
    if (sentAt && renderedAt - Date.parse(sentAt) < CAUTAT_LINISTE_ZILE * 86_400_000) return null;
    return whatsappCheckFor(lead, cl, activityById ? lastActivity(lead, cl, activityById.get(lead.timestamp)) : null);
  };

  const claimsByLead = new Map<string, LeadClaim[]>();
  for (const c of claims) claimsByLead.set(c.leadId, [...(claimsByLead.get(c.leadId) ?? []), c]);

  const counties = [...new Set(leads.map((l) => l.judet).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ro'),
  );

  const needle = q.toLowerCase();
  const needlePhone = normalizePhone(q);
  const mapped = leads.map((lead) => {
      const all = claimsByLead.get(lead.timestamp) ?? [];
      const activity = activityById?.get(lead.timestamp);
      const held = all.filter(claimOccupiesLeadSlot).length;
      const e = leadEtapa(lead, all);
      return {
        lead,
        claims: all,
        held,
        etapa: e,
        activity,
        last: lastActivity(lead, all, activity),
        fresh: leadFreshSince(lead),
        power: leadKw(lead),
        whatsapp: waCheck(lead, all),
        sit: situatie.get(lead.timestamp),
        // Are rost de trimis doar ce o firmă poate revendica din link: vizibilă pe /cereri și cu loc liber.
        // Etapa deschisă pe deasupra: o firmă poate marca „Concretizat” fără ca cererea să fie
        // închisă în CRM, iar atunci ea stă încă pe /cereri (Constanța, 31 aug).
        shareable: isPubliclyClaimable(lead) && held < maxClaimsForLead(lead.timestamp) && isEtapaOpen(e),
      };
    });
  const unsignalled = mapped.filter(({ lead, claims: cl, activity, etapa: e, power, whatsapp }) => {
      if (kwMin && power.kw < kwMin) return false;
      if (wa && (!whatsapp || waOpenedAt(whatsapp.kind, lead.timestamp))) return false;
      if (etapa === 'deschise' && !isEtapaOpen(e)) return false;
      if (etapa && etapa !== 'deschise' && e !== etapa) return false;
      if (cont) {
        const has = Boolean(activity?.account?.verifiedAt || (activity?.clientViews ?? 0) > 0);
        if (cont === 'da' && !has) return false;
        if (cont === 'nu' && has) return false;
      }
      if (judet && lead.judet !== judet) return false;
      if (bani && getFinancingTone(lead.finantare) !== bani) return false;
      if (termen === 'nedeclarat' ? lead.termen !== '' : termen && lead.termen !== termen) return false;
      // Hot = bani proprii și cât mai repede, pe cererile încă deschise.
      if (hot && (!isHot(lead) || !isEtapaOpen(e))) return false;
      if (needle) {
        const hay = [
          lead.numeContact,
          lead.numeCompanie,
          lead.email,
          lead.judet,
          lead.localitate,
          lead.tipProiect,
          ...cl.map((c) => c.numeFirma),
        ]
          .join(' ')
          .toLowerCase();
        const phoneHit = needlePhone.length >= 6 && normalizePhone(lead.telefon).includes(needlePhone);
        if (!hay.includes(needle) && !phoneHit) return false;
      }
      return true;
    },
  );
  const rows = unsignalled
    .filter(({ sit }) => {
      if (semnal === 'orice') return Boolean(sit?.flags.length);
      if (semnal) return Boolean(sit?.flags.includes(semnal));
      return true;
    })
    .sort((a, b) => {
      if (sort === 'miscare') return Date.parse(b.last) - Date.parse(a.last);
      if (sort === 'hot') {
        // Deschise înainte de închise, apoi bani + grabă, apoi cele mai noi.
        const open = Number(!isEtapaOpen(a.etapa)) - Number(!isEtapaOpen(b.etapa));
        if (open) return open;
        const score = hotScore(b.lead) - hotScore(a.lead);
        if (score) return score;
      }
      return b.fresh.localeCompare(a.fresh);
    });

  // Câte cereri are fiecare semnal, în filtrele de acum (fără filtrul de semnal),
  // ca cifra de pe buton să fie ce rămâne după click.
  const semnalCount = (f: 'orice' | Flag) =>
    unsignalled.filter(({ sit }) => (f === 'orice' ? Boolean(sit?.flags.length) : Boolean(sit?.flags.includes(f)))).length;

  // „Încă vor oferte” (8 dec 2026, Radu: „pune-i deasupra, să-i procesez și să încerc să-i trimit”).
  // Independent de filtre: e lista de lucru. O cerere iese de aici singură când o firmă o
  // preia după răspunsul clientului; până atunci e de trimis.
  const wantAll = mapped
    .filter((r) => r.sit?.flags.includes('vrea_oferte') && r.sit.ultimaVorba)
    .map((r) => {
      const saidAt = r.sit!.ultimaVorba!.at;
      const takenAfter = r.claims.filter((c) => !c.releasedAt && c.timestamp > saidAt);
      return { ...r, saidAt, takenAfter };
    })
    .sort((a, b) => b.saidAt.localeCompare(a.saidAt));
  const wantTodo = wantAll.filter((r) => r.takenAfter.length === 0);
  const wantDone = wantAll.length - wantTodo.length;
  const wantRecent = wantTodo.filter((r) => !saidLongAgo(r.saidAt));
  const wantOld = wantTodo.filter((r) => saidLongAgo(r.saidAt));

  const shareRows = rows.filter((r) => r.shareable);
  const shareText = shareRows.map((r) => shareBlock(r.lead)).join('\n\n');

  const waCount = leads.filter((l) => {
    const check = waCheck(l, claimsByLead.get(l.timestamp) ?? []);
    return check && !waOpenedAt(check.kind, l.timestamp);
  }).length;

  const hotCount = leads.filter(
    (l) => isHot(l) && isEtapaOpen(leadEtapa(l, claimsByLead.get(l.timestamp) ?? [])),
  ).length;

  const open = rows.filter((r) => isEtapaOpen(r.etapa));
  const openWithoutFirm = open.filter((r) => r.etapa === 'fara_firma').length;
  const inAccount = rows.filter(
    (r) => r.activity?.account?.verifiedAt || (r.activity?.clientViews ?? 0) > 0,
  ).length;

  const qs = (
    next: Partial<
      Record<'etapa' | 'cont' | 'judet' | 'q' | 'sort' | 'bani' | 'termen' | 'hot' | 'kw' | 'wa' | 'semnal', string>
    >,
  ) => {
    const merged = {
      etapa,
      cont,
      judet,
      q,
      sort: sort === 'intrare' ? '' : sort,
      bani,
      termen,
      hot: hot ? '1' : '',
      kw: kwMin ? String(kwMin) : '',
      wa: wa ? '1' : '',
      semnal,
      ...next,
    };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin/cereri?${s}` : '/admin/cereri';
  };

  // Cu un filtru ales, lista „Încă vor oferte” stă strânsă, ca tabelul să rămână sus.
  const filtering = Boolean(etapa || cont || judet || q || bani || termen || hot || kwMin || wa || semnal);

  const wantList = (list: typeof wantTodo) =>
    list.map(({ lead, claims: cl, held, sit, saidAt, shareable, activity, power }) => {
      const active = cl.filter((c) => !c.releasedAt);
      const said = sit!.ultimaVorba!;
      return (
        <li key={lead.timestamp} className="grid gap-2 py-2 text-xs md:grid-cols-[15rem_minmax(0,1fr)_14rem]">
          <div>
            <Link href={cerereHref(lead.timestamp)} className="font-semibold text-slate-900 hover:underline">
              {isHot(lead) && '🔥 '}
              {lead.judet}
              {lead.localitate && `, ${lead.localitate}`}
              {(lead.putere || power.estimated) && (
                <span className="font-normal text-slate-500">
                  {' '}
                  · {lead.putere ? `${lead.putere} kW` : `≈${Math.round(power.kw)} kW`}
                </span>
              )}
            </Link>
            <div className="text-slate-500">
              {lead.numeContact || lead.numeCompanie || '—'} · cerere din {fmtDay(lead.timestamp)}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1">
              <FinancingBadge finantare={lead.finantare} />
              <TimelineBadge termen={lead.termen} />
            </div>
          </div>
          <blockquote className="border-l-2 border-teal-300 pl-2 leading-snug text-slate-800">
            <span className="line-clamp-3">{said.text}</span>
            <span className="text-slate-400">
              {' '}
              · {said.canal === 'whatsapp' ? 'WhatsApp' : said.canal === 'link' ? 'link' : 'email'}, {fmtDay(saidAt)} (
              {ago(saidAt)})
            </span>
          </blockquote>
          <div className="space-y-1">
            <div className="text-slate-600">
              {active.length === 0
                ? 'nicio firmă pe ea'
                : `pe ea: ${active.map((c) => firmDisplayName(c.numeFirma)).join(', ')}`}
              <span className="text-slate-400">
                {' '}
                · {held}/{maxClaimsForLead(lead.timestamp)} locuri
              </span>
              {activity && activity.sentTo > 0 && (
                <span className="block text-slate-400">trimisă la {activity.sentTo} pe email</span>
              )}
            </div>
            {shareable ? (
              <CopyLinkButton text={shareBlock(lead)} />
            ) : (
              <span className="text-[11px] text-amber-700">nu e pe /cereri sau e plină: deschide cererea</span>
            )}
          </div>
        </li>
      );
    });

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900">Cereri</h1>
        <p className="text-xs text-slate-500">
          {rows.length} {rows.length === 1 ? 'cerere' : 'cereri'} · {open.length} deschise ·{' '}
          <span className={openWithoutFirm > 0 ? 'font-medium text-amber-700' : ''}>
            {openWithoutFirm} deschise fără nicio firmă
          </span>{' '}
          · {inAccount} cu clientul în cont
        </p>
      </div>

      {dbError && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Baza Neon nu a răspuns, deci lipsesc contul clientului, vizualizările și istoricul de stări:{' '}
          {dbError}
        </p>
      )}

      {wantAll.length > 0 && (
        <details
          open={!filtering}
          className="group mt-4 rounded-xl border border-teal-200 bg-teal-50/40 px-4 py-3"
        >
          <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 select-none">
            <h2 className="text-sm font-bold text-teal-950">
              <span className="mr-1 inline-block text-teal-700 transition group-open:rotate-90">▸</span>
              Încă vor oferte · {wantTodo.length}
              <span className="ml-2 text-xs font-normal text-teal-800">
                ultimul lucru spus de client: încă caută. De trimis firmelor din județ.
              </span>
            </h2>
            <Link href={qs({ semnal: 'vrea_oferte' })} className="text-xs font-medium text-teal-800 hover:underline">
              {wantDone > 0
                ? `+ ${wantDone} preluate de o firmă după răspuns · toate în tabel →`
                : 'în tabel, cu filtrele →'}
            </Link>
          </summary>
          {wantTodo.length === 0 ? (
            <p className="mt-2 text-xs text-teal-800">Toate au fost preluate de o firmă după ce a răspuns clientul.</p>
          ) : (
            <>
              {wantRecent.length > 0 && <ul className="mt-2 divide-y divide-teal-100">{wantList(wantRecent)}</ul>}
              {wantOld.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium text-teal-800 select-none hover:underline">
                    Încă {wantOld.length} au spus-o acum peste 30 de zile: întâi întreabă-i dacă mai caută
                  </summary>
                  <ul className="mt-1 divide-y divide-teal-100">{wantList(wantOld)}</ul>
                </details>
              )}
            </>
          )}
        </details>
      )}

      <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <form action="/admin/cereri" className="flex flex-wrap items-center gap-2">
          {Object.entries({
            etapa,
            cont,
            judet,
            sort: sort === 'intrare' ? '' : sort,
            bani,
            termen,
            hot: hot ? '1' : '',
            kw: kwMin ? String(kwMin) : '',
            wa: wa ? '1' : '',
            semnal,
          })
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Caută: nume, telefon, email, localitate, firmă"
            className="w-full max-w-md rounded-lg border border-slate-200 px-3 py-1.5 text-sm placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
          >
            Caută
          </button>
          {q && (
            <Link href={qs({ q: '' })} className="text-xs text-slate-500 hover:text-slate-900">
              șterge căutarea
            </Link>
          )}
        </form>

        <FilterRow label="Etapă">
          <Pill href={qs({ etapa: '' })} active={!etapa}>
            Toate
          </Pill>
          <Pill href={qs({ etapa: 'deschise' })} active={etapa === 'deschise'}>
            Deschise
          </Pill>
          <span className="mx-1 h-4 w-px bg-slate-200" />
          {ETAPE.map((e) => (
            <Pill key={e.key} href={qs({ etapa: e.key })} active={etapa === e.key}>
              {e.label}
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label="Semnal">
          <Pill href={qs({ semnal: '' })} active={!semnal}>
            Toate
          </Pill>
          <Pill href={qs({ semnal: 'orice' })} active={semnal === 'orice'}>
            <span title="Cererile unde răspunsurile clientului (email, link, WhatsApp) sau tăcerea lui cer ceva de la noi">
              Cu semnal · {semnalCount('orice')}
            </span>
          </Pill>
          <span className="mx-1 h-4 w-px bg-slate-200" />
          {FLAG_ORDER.map((f) => (
            <Pill key={f} href={qs({ semnal: f })} active={semnal === f}>
              <span title={FLAG_META[f].hint}>
                {FLAG_META[f].label} · {semnalCount(f)}
              </span>
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label="Ordine">
          <Pill href={qs({ hot: hot ? '' : '1' })} active={hot}>
            🔥 Hot · {hotCount}
          </Pill>
          <Pill href={qs({ wa: wa ? '' : '1' })} active={wa}>
            <span title="Cereri unde o firmă a sunat și clientul nu a răspuns, cele deschise unde o firmă a trimis ofertă, cele ținute de o firmă fără nicio mișcare de 7+ zile („mai căutați?”), plus cele închise pe altundeva pe care le-a revendicat o firmă, cărora încă nu le-ai scris pe WhatsApp">
              💬 De întrebat pe WhatsApp · {waCount}
            </span>
          </Pill>
          <span className="mx-1 h-4 w-px bg-slate-200" />
          <Pill href={qs({ sort: '' })} active={sort === 'intrare'}>
            Cele mai noi
          </Pill>
          <Pill href={qs({ sort: 'hot' })} active={sort === 'hot'}>
            🔥 întâi
          </Pill>
          <Pill href={qs({ sort: 'miscare' })} active={sort === 'miscare'}>
            Ultima mișcare
          </Pill>
        </FilterRow>

        <FilterRow label="Bani">
          <Pill href={qs({ bani: '' })} active={!bani}>
            Toți
          </Pill>
          {FINANCING_FILTERS.map((f) => (
            <Pill key={f.key} href={qs({ bani: f.key })} active={bani === f.key}>
              {f.label}
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label="Termen">
          <Pill href={qs({ termen: '' })} active={!termen}>
            Toate
          </Pill>
          {TIMELINE_OPTIONS.map((t) => (
            <Pill key={t.value} href={qs({ termen: t.value })} active={termen === t.value}>
              {t.label}
            </Pill>
          ))}
          <Pill href={qs({ termen: 'nedeclarat' })} active={termen === 'nedeclarat'}>
            Nedeclarat
          </Pill>
        </FilterRow>

        <FilterRow label="Putere">
          <Pill href={qs({ kw: '' })} active={!kwMin}>
            Toate
          </Pill>
          {KW_FILTERS.map((k) => (
            <Pill key={k} href={qs({ kw: String(k) })} active={kwMin === k}>
              {k}+ kW
            </Pill>
          ))}
        </FilterRow>

        <FilterRow label="Client">
          <Pill href={qs({ cont: '' })} active={!cont}>
            Toți
          </Pill>
          <Pill href={qs({ cont: 'da' })} active={cont === 'da'}>
            Își urmărește cererea
          </Pill>
          <Pill href={qs({ cont: 'nu' })} active={cont === 'nu'}>
            Nu a intrat
          </Pill>
        </FilterRow>

        <FilterRow label="Județ">
          <Pill href={qs({ judet: '' })} active={!judet}>
            Toate
          </Pill>
          {counties.map((c) => (
            <Pill key={c} href={qs({ judet: c })} active={judet === c}>
              {c}
            </Pill>
          ))}
        </FilterRow>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {shareRows.length > 0
            ? `${shareRows.length} din ${rows.length} se pot trimite unei firme: sunt pe /cereri și au loc liber`
            : 'Nicio cerere din filtru nu se poate trimite: nu sunt pe /cereri sau sunt pline'}
        </span>
        {shareRows.length > 0 && (
          <ShareLeadButton
            text={shareText}
            label={`Copiază linkurile (${shareRows.length})`}
            title="Linkurile publice spre cererile din filtru, cu județul, puterea, banii și termenul. Fără nume sau telefon: firma le revendică de pe site."
          />
        )}
      </div>

      <ActivityTable>
      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[11px] tracking-wide text-slate-500 uppercase">
            <tr>
              <th className="px-3 py-2 font-medium">
                <Link href={qs({ sort: '' })} className={sort === 'intrare' ? 'text-slate-900' : 'hover:text-slate-900'}>
                  Intrată {sort === 'intrare' && '↓'}
                </Link>
              </th>
              <th className="px-3 py-2 font-medium">Cerere</th>
              <th className="px-3 py-2 font-medium">Bani · termen</th>
              <th className="px-3 py-2 font-medium">Etapă</th>
              <th className="px-3 py-2 font-medium">Firme</th>
              <th
                className="px-3 py-2 font-medium"
                title="Ce a răspuns clientul pe email, pe link și pe WhatsApp, firma pe care a numit-o și de unde vine fiecare semnal. Semnalele sunt citite din text: verifică înainte să închizi ceva."
              >
                Ce a zis clientul
              </th>
              <th className="px-3 py-2 font-medium" title="Contul clientului: și-a deschis pagina cererii sau a intrat din email">
                Client în cont
              </th>
              <th className="px-3 py-2 font-medium" title="Vizitatori care au apăsat pe cerere în /cereri, câte unul pe zi. Se numără din 23 oct.">
                Apăsată pe /cereri
              </th>
              <th className="px-3 py-2 font-medium">
                <Link href={qs({ sort: 'miscare' })} className={sort === 'miscare' ? 'text-slate-900' : 'hover:text-slate-900'}>
                  Ultima mișcare {sort === 'miscare' && '↓'}
                </Link>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ lead, claims: cl, held, activity, last, etapa: e, fresh, power, shareable, whatsapp, sit }) => {
              const closed = !isEtapaOpen(e);
              const freshAs = freshLabel(lead, fresh);
              const wonBy = cl.filter((c) => c.firmStatus === 'castigat' && !c.releasedAt);
              const requested = parseRequestedFirms(lead.preselectedCompany);
              const href = cerereHref(lead.timestamp);
              return (
                <tr
                  key={lead.timestamp}
                  id={lead.timestamp}
                  data-cerere={lead.timestamp}
                  className={`cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50 ${closed ? 'text-slate-500' : ''}`}
                >
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                    <div className="text-slate-700">{fmtDateTime(lead.timestamp)}</div>
                    <div className="text-slate-400">{ago(lead.timestamp)}</div>
                    {freshAs && (
                      <div
                        className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700"
                        title={
                          freshAs === 'reconfirmată'
                            ? 'Clientul a răspuns „încă vreau oferte” la emailul de verificare. Lista o ordonează după data asta, ca /cereri.'
                            : 'Clientul se informa și a spus „sunt gata”. Lista o ordonează după data asta, ca /cereri.'
                        }
                      >
                        ✓ {freshAs} {fmtDay(fresh)}
                        <span className="font-normal text-emerald-600"> · {ago(fresh)}</span>
                      </div>
                    )}
                  </td>
                  <td className="max-w-64 px-3 py-2.5">
                    <Link href={href} className="font-medium text-slate-900 hover:underline">
                      {isHot(lead) && <span title="Fonduri proprii și cât mai repede">🔥 </span>}
                      {lead.tipProiect ? getProjectTypeLabel(lead.tipProiect) : '(fără tip)'}
                      {lead.putere && ` · ${lead.putere} kW`}
                      {power.estimated && (
                        <span className="font-normal text-slate-400" title="Estimată din consum, cum o vede și firma pe /cereri">
                          {' '}
                          · ≈{Math.round(power.kw)} kW
                        </span>
                      )}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {lead.judet}
                      {lead.localitate && `, ${lead.localitate}`}
                      {' · '}
                      {lead.numeContact || lead.numeCompanie || '—'}
                    </div>
                    {requested.length > 0 && (
                      <div
                        className="mt-1 max-w-60 truncate rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700"
                        title={requested.join(' · ')}
                      >
                        a cerut: {requested.join(', ')}
                      </div>
                    )}
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {lead.segment === 'comercial' && (
                        <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-700">comercial</span>
                      )}
                      {isLeadInformez(lead) && (
                        <span className="rounded bg-violet-50 px-1 text-[10px] font-semibold text-violet-700">se informează</span>
                      )}
                      {isPriorityHeld(lead) && (
                        <span className="rounded bg-indigo-50 px-1 text-[10px] font-semibold text-indigo-700">rezervată</span>
                      )}
                      {lead.status === 'Ascuns' && (
                        <span className="rounded bg-slate-100 px-1 text-[10px] font-semibold text-slate-500">ascunsă</span>
                      )}
                      {shareable && <CopyLinkButton text={shareBlock(lead)} />}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <FinancingBadge finantare={lead.finantare} />
                      <TimelineBadge termen={lead.termen} />
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <EtapaBadge etapa={e} />
                    {e === 'concretizata' && wonBy.length > 0 && (
                      <div className="mt-0.5 max-w-32 truncate text-[11px] text-slate-500">
                        de {wonBy.map((c) => firmDisplayName(c.numeFirma)).join(', ')}
                      </div>
                    )}
                    {/* Pusă de mână pe câștigată, dar nicio firmă n-a marcat: de verificat. */}
                    {e === 'concretizata' && wonBy.length === 0 && (
                      <div className="mt-0.5 max-w-32 text-[11px] font-medium text-amber-700">
                        pusă de mână, nicio firmă n-a marcat
                      </div>
                    )}
                    {e === 'inchisa' && (
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {LEAD_STATUS_LABELS[lead.crmStatus].toLowerCase()}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {cl.length === 0 ? (
                      <span className={closed ? 'text-slate-400' : 'font-medium text-amber-700'}>
                        nicio firmă
                        {activity && activity.sentTo > 0 && (
                          <span className="block font-normal text-slate-400">
                            trimisă la {activity.sentTo} pe email
                          </span>
                        )}
                        {activity && activity.sentTracked > 0 && (
                          <span
                            className={`block font-normal ${activity.openedBy ? 'text-slate-600' : 'text-slate-400'}`}
                            title={`Din emailurile cu pixel (de la 27 oct): ${activity.sentTracked} ${
                              activity.sentTracked === 1 ? 'firmă' : 'firme'
                            }. Apple Mail încarcă imaginea singur, Outlook o blochează de obicei: cifra e orientativă.`}
                          >
                            {activity.openedBy ? `deschisă de ${activity.openedBy}` : 'nedeschisă încă'}
                            {activity.openedMaybeAuto > 0 && ` (${activity.openedMaybeAuto} Apple Mail, poate automat)`}
                          </span>
                        )}
                      </span>
                    ) : (
                      <ul className="space-y-1">
                        {cl.map((c) => (
                          <li key={c.timestamp} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span
                              className={`max-w-40 truncate ${c.releasedAt ? 'text-slate-400 line-through' : 'text-slate-800'}`}
                              title={c.numeFirma}
                            >
                              {firmDisplayName(c.numeFirma)}
                            </span>
                            <FirmStatusChip status={c.firmStatus} />
                            {(() => {
                              const since = claimStatusSince(c, activity);
                              return since ? (
                                <span className="text-[11px] text-slate-400">{fmtDay(since)}</span>
                              ) : (
                                <span
                                  className="text-[11px] text-slate-300"
                                  title="Mutată înainte de 24 oct, când a pornit jurnalul: data nu se știe"
                                >
                                  ?
                                </span>
                              );
                            })()}
                            {c.firmNotes.length > 0 && (
                              <span
                                className="text-[11px] text-slate-500"
                                title={c.firmNotes[0].text}
                              >
                                💬 {c.firmNotes.length}
                              </span>
                            )}
                          </li>
                        ))}
                        <li className="text-[11px] text-slate-400">
                          {held}/{maxClaimsForLead(lead.timestamp)} locuri ocupate
                        </li>
                        {whatsapp && (
                          <li>
                            <WhatsAppButton
                              leadId={lead.timestamp}
                              kind={whatsapp.kind}
                              href={whatsapp.href}
                              text={whatsapp.text}
                              openedAt={waOpenedAt(whatsapp.kind, lead.timestamp)}
                            />
                          </li>
                        )}
                      </ul>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <SituatieCell r={sit} />
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <ClientCell activity={activity} lead={lead} />
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    <ViewsCell activity={activity} lead={lead} />
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap text-slate-500">
                    <div>{ago(last)}</div>
                    <div className="text-[11px] text-slate-400">{fmtDay(last)}</div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-slate-500">Nicio cerere pentru filtrele alese.</p>
        )}
      </div>
      </ActivityTable>
    </div>
  );
}
