/**
 * Query tools for "Ask the desk". Each one is a thin, read-only projection of
 * `caseDetail()` — the same projection the casebook renders — so every figure
 * an answer shows is one the desk already computed. Nothing here writes.
 *
 * Rows get short positional references (ev-1, gap-1, scenario-1) instead of
 * database ids, so recorded replay programs stay valid for the same scene.
 */
import type { Db } from '../db.ts';
import type { Actor } from '../domain/audit.ts';
import { caseDetail } from '../domain/caseview.ts';
import { money } from '../ui/html.ts';
import type {
  AskFacts, ClaimFact, EventFact, OpenItemFact, ScenarioFact, TotalsFact, VerdictFact,
} from './spec.ts';

type Row = Record<string, unknown>;
type Detail = Row & {
  charge_lines: Row[]; events: Row[]; gaps: Row[]; open_conflicts: Row[];
  credits: Row[]; packages: Row[]; latest_calculation: Row | null;
};

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string => String(v ?? '');

function detailOf(db: Db, caseId: string, actor: Actor): Detail {
  return caseDetail(db, caseId, actor) as unknown as Detail;
}

function parseList(v: unknown): string[] {
  if (typeof v !== 'string' || !v) return [];
  try {
    const parsed = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// ------------------------------------------------------------ projections

export function caseSummaryOf(d: Detail) {
  return {
    caseRef: str(d.invoice_ref),
    currency: str(d.currency),
    sourceClass: str(d.source_class),
    state: str(d.state),
    tariffVersion: d.tariff_version ? str(d.tariff_version) : null,
  };
}

/** Unpriced stays unpriced: without a priced range every figure is null. */
export function varianceOf(d: Detail): VerdictFact {
  const calc = d.latest_calculation;
  const billedFromLines = d.charge_lines.reduce((s, l) => s + Number(l.billed_minor ?? 0), 0);
  if (!calc) {
    return {
      id: 'verdict', status: 'no_calculation', priced: false, billedMinor: billedFromLines,
      expectedMinor: null, expectedMinMinor: null, expectedMaxMinor: null,
      varianceMinMinor: null, varianceMaxMinor: null,
      missing: d.tariff_id ? [] : ['tariff'], tariffVersion: null, revision: null,
    };
  }
  const priced = calc.expected_min_minor != null && calc.expected_max_minor != null;
  return {
    id: 'verdict',
    status: str(calc.status),
    priced,
    billedMinor: Number(calc.billed_minor ?? billedFromLines),
    expectedMinor: priced ? num(calc.expected_minor) : null,
    expectedMinMinor: priced ? num(calc.expected_min_minor) : null,
    expectedMaxMinor: priced ? num(calc.expected_max_minor) : null,
    varianceMinMinor: priced ? num(calc.variance_min_minor) : null,
    varianceMaxMinor: priced ? num(calc.variance_max_minor) : null,
    missing: parseList(calc.missing),
    tariffVersion: calc.tariff_version ? str(calc.tariff_version) : null,
    revision: num(calc.revision),
  };
}

export function dayLedgerOf(d: Detail): ScenarioFact[] {
  const raw = d.latest_calculation?.day_breakdown;
  if (typeof raw !== 'string') return [];
  const breakdown = JSON.parse(raw) as { scenarios?: Row[] } | null;
  return (breakdown?.scenarios ?? []).map((s, i) => ({
    id: `scenario-${i + 1}`,
    gateOutDate: str(s.gate_out_date),
    basis: str(s.label).startsWith('bounded-gap') ? 'plausible gate-out date, no record yet' : 'gate-out record on file',
    expectedMinor: Number(s.expected_minor),
    days: ((s.days as Row[]) ?? []).map((day) => ({
      date: str(day.date),
      kind: str(day.kind),
      chargeableDay: num(day.chargeable_day),
      chargeMinor: Number(day.charge_minor ?? 0),
      note: str(day.note),
    })),
  }));
}

export function eventsOf(d: Detail): EventFact[] {
  return d.events.map((e, i) => ({
    id: `ev-${i + 1}`,
    type: str(e.type),
    localDate: str(e.local_date),
    utcOffset: str(e.utc_offset),
    supplier: str(e.supplier),
    provenance: str(e.provenance),
    status: str(e.status),
    revision: Number(e.revision ?? 1),
  }));
}

/** Everything still open: an unpinned tariff, a missing trigger, unresolved gaps, open conflicts. */
export function openItemsOf(d: Detail, verdict: VerdictFact): OpenItemFact[] {
  const items: OpenItemFact[] = [];
  for (const m of verdict.missing) {
    if (m === 'tariff') {
      items.push({
        id: 'missing-tariff', kind: 'missing', label: 'Governing tariff not pinned',
        detail: 'Nothing is priced until a person pins the tariff on the case page.',
        atStakeMinMinor: null, atStakeMaxMinor: null,
      });
    } else if (m === 'discharge') {
      items.push({
        id: 'missing-discharge', kind: 'missing', label: 'Discharge record missing',
        detail: 'The demurrage clock cannot start without the discharge record.',
        atStakeMinMinor: null, atStakeMaxMinor: null,
      });
    } else if (m.startsWith('tariff coverage')) {
      items.push({
        id: 'missing-coverage', kind: 'missing', label: 'Pinned tariff does not cover the discharge date',
        detail: m, atStakeMinMinor: null, atStakeMaxMinor: null,
      });
    } else if (m === 'gate_out before trigger date') {
      items.push({
        id: 'missing-clock', kind: 'missing', label: 'Every gate-out is dated before the clock starts',
        detail: 'A person must check the gate-out and trigger records on the case page.',
        atStakeMinMinor: null, atStakeMaxMinor: null,
      });
    } else if (!d.gaps.some((g) => g.status !== 'resolved' && str(g.required_event) === m)) {
      // Any other missing input still counts as open, so no screen can say "nothing is missing".
      // A missing record that already has an open gap row is listed once, as that gap.
      items.push({
        id: `missing-${items.length + 1}`, kind: 'missing',
        label: `${m.replaceAll('_', '-')} record missing`,
        detail: 'The charge stays open until this record is added on the case page.',
        atStakeMinMinor: null, atStakeMaxMinor: null,
      });
    }
  }
  d.gaps.filter((g) => g.status !== 'resolved').forEach((g, i) => {
    items.push({
      id: `gap-${i + 1}`, kind: 'gap',
      label: `${str(g.required_event).replaceAll('_', '-')} record missing`,
      detail: g.plausible_from
        ? `Plausible ${str(g.plausible_from)} to ${str(g.plausible_to)} (${str(g.bound_reason) || 'no reason given'}). Status: ${str(g.status)}.`
        : `No plausible range set. Status: ${str(g.status)}.`,
      atStakeMinMinor: num(g.uncertainty_min_minor),
      atStakeMaxMinor: num(g.uncertainty_max_minor),
    });
  });
  d.open_conflicts.forEach((c, i) => {
    let reason = '';
    try {
      reason = str((JSON.parse(str(c.detail)) as Row).reason);
    } catch {
      reason = '';
    }
    items.push({
      id: `conflict-${i + 1}`, kind: 'conflict',
      label: `${str(c.kind).replaceAll('_', ' ')} conflict`,
      detail: `${reason || 'Records disagree.'} A person must choose on the case page.`,
      atStakeMinMinor: null, atStakeMaxMinor: null,
    });
  });
  return items;
}

/** Mirrors the casebook's "Claim package and accounting" totals exactly. */
export function totalsOf(d: Detail): TotalsFact {
  const calc = d.latest_calculation;
  const quoted = calc ? num(calc.variance_max_minor) : null;
  const approved = d.packages.some((p) => p.status === 'approved' || p.status === 'exported');
  return {
    id: 'totals',
    quotedDisputeMinor: quoted,
    approvedPackageMinor: approved ? (quoted ?? 0) : null,
    confirmedCreditMinor: d.credits.reduce((s, c) => s + Number(c.amount_minor ?? 0), 0),
  };
}

/** A read-only text preview of the dispute. It never creates a package. */
export function claimOf(d: Detail, verdict: VerdictFact, events: EventFact[]): ClaimFact {
  const ccy = str(d.currency);
  const conflicts = d.open_conflicts.length > 0;
  const ready = verdict.status === 'priced' && !conflicts && (verdict.varianceMaxMinor ?? 0) > 0;
  const reason = ready
    ? 'The variance is fixed by records on file.'
    : !verdict.priced
      ? 'The bill is unpriced, so there is no amount to dispute yet.'
      : conflicts || verdict.status !== 'priced'
        ? 'The amount depends on a missing or disputed gate-out record.'
        : 'The bill does not exceed what the pinned tariff supports.';
  const lines = [
    `Demurrage dispute draft for ${str(d.invoice_ref)}`,
    `Container ${str(d.container_ref)} / voyage ${str(d.voyage_ref)} at terminal ${str(d.terminal_id)}.`,
  ];
  if (!verdict.priced) {
    lines.push(`Carrier billed ${money(verdict.billedMinor, ccy)}. The pinned tariff cannot price this bill yet.`);
  } else if (verdict.expectedMinor !== null && verdict.status === 'priced') {
    lines.push(`Carrier billed ${money(verdict.billedMinor, ccy)}; tariff ${verdict.tariffVersion ?? 'unknown'} supports ${money(verdict.expectedMinor, ccy)}.`);
    if (ready) lines.push(`Disputed amount: ${money(verdict.varianceMaxMinor, ccy)}.`);
  } else {
    lines.push(`Carrier billed ${money(verdict.billedMinor, ccy)}; tariff ${verdict.tariffVersion ?? 'unknown'} supports ${money(verdict.expectedMinMinor, ccy)} to ${money(verdict.expectedMaxMinor, ccy)}.`);
    lines.push(`Potential dispute: ${money(verdict.varianceMinMinor, ccy)} to ${money(verdict.varianceMaxMinor, ccy)}, until the gate-out record is fixed.`);
  }
  const proven = events.filter((e) => e.status === 'proven').length;
  lines.push(`Basis: ${proven} proven trip record${proven === 1 ? '' : 's'}; see the day ledger on the case page.`);
  lines.push('Draft only. This is not a claim package: drafting, approval and export happen on the case page.');
  const latest = d.packages.at(-1);
  return { id: 'claim', ready, packageStatus: latest ? str(latest.status) : 'none', reason, lines };
}

// ------------------------------------------------------------ query tools

/** The named query tools from the integration card. Each is read-only and tenant-scoped. */
export const QUERY_TOOLS = {
  case_summary: (db: Db, caseId: string, actor: Actor) => caseSummaryOf(detailOf(db, caseId, actor)),
  day_ledger: (db: Db, caseId: string, actor: Actor) => dayLedgerOf(detailOf(db, caseId, actor)),
  evidence_events: (db: Db, caseId: string, actor: Actor) => {
    const d = detailOf(db, caseId, actor);
    return { events: eventsOf(d), openItems: openItemsOf(d, varianceOf(d)) };
  },
  variance: (db: Db, caseId: string, actor: Actor) => varianceOf(detailOf(db, caseId, actor)),
  claim_status: (db: Db, caseId: string, actor: Actor) => {
    const d = detailOf(db, caseId, actor);
    return { claim: claimOf(d, varianceOf(d), eventsOf(d)), totals: totalsOf(d) };
  },
} as const;

/** All facts for one answer, from a single projection read. Throws 404 across tenants. */
export function buildAskFacts(db: Db, caseId: string, actor: Actor): AskFacts {
  const d = detailOf(db, caseId, actor);
  const verdict = varianceOf(d);
  const events = eventsOf(d);
  return {
    ...caseSummaryOf(d),
    verdict,
    scenarios: dayLedgerOf(d),
    events,
    openItems: openItemsOf(d, verdict),
    claim: claimOf(d, verdict, events),
    totals: totalsOf(d),
  };
}
