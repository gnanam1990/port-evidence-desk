/**
 * The "Ask the desk" OpenUI vocabulary without renderers. The server (prompt,
 * parser, validator) and the browser bundle (web-ask/) import this one file,
 * so the model, the validator and the page share one set of components.
 *
 * Every prop is a reference into facts the desk already computed. No prop can
 * carry an amount, a date or a day count, so the model cannot compute one.
 */
import { action, createLibrary, defineAction, defineComponent } from '@openuidev/lang-core';
import { z } from 'zod/v4';

/** The only action: scroll the case page to one fixed section. It never writes. */
export const OPEN_SECTIONS = ['ledger', 'evidence', 'gaps', 'claim'] as const;
export type OpenSection = (typeof OPEN_SECTIONS)[number];

export const openSectionAction = defineAction({
  name: 'OpenSection',
  description: 'Scroll the case page to one fixed section. It never approves, exports, pays or changes anything.',
  params: z.object({ section: z.string().describe('ledger, evidence, gaps or claim') }),
});

export const NOTE_TONES = ['info', 'warn', 'ok'] as const;
export type NoteTone = (typeof NOTE_TONES)[number];
export const MAX_BLOCKS = 5;
export const MAX_NOTE_CHARS = 180;
export const MAX_TITLE_CHARS = 80;

export const noteProps = z.object({
  text: z.string().describe('One plain sentence, at most 180 characters, with no digits, amounts, dates, names or links'),
  tone: z.enum(NOTE_TONES).optional().describe('info, warn or ok'),
});

export const invoiceVsTariffProps = z.object({
  verdictId: z.string().describe('The verdict reference from the request'),
});

export const dayLedgerProps = z.object({
  scenarioIds: z.array(z.string()).describe('Scenario references from the request, in the order given'),
  onOpen: action().optional().describe('@OpenSection("ledger")'),
});

export const gateEvidenceProps = z.object({
  eventIds: z.array(z.string()).describe('Event references from the request'),
  onOpen: action().optional().describe('@OpenSection("evidence")'),
});

export const openGapsProps = z.object({
  itemIds: z.array(z.string()).describe('Open item references from the request'),
  onOpen: action().optional().describe('@OpenSection("gaps")'),
});

export const claimDraftProps = z.object({
  claimId: z.string().describe('The claim reference from the request'),
  onOpen: action().optional().describe('@OpenSection("claim")'),
});

export const recoveredVsDisputedProps = z.object({
  totalsId: z.string().describe('The totals reference from the request'),
});

export const DESCRIPTIONS = {
  Answer: 'The single root of an answer screen. Holds one to five blocks, the most useful first.',
  Note: 'One short sentence that says what matters now. Never repeats or computes figures.',
  InvoiceVsTariff: 'The carrier bill against what the pinned tariff supports, with the variance or the word unpriced. The desk supplies every figure.',
  DayLedger: 'The terminal-local day ledger for each gate-out scenario: free, chargeable, weekend-exempt or closure-exempt days.',
  GateEvidence: 'The trip events on file, with their provenance and status.',
  OpenGaps: 'What is still missing or disputed: absent records, bounded gaps, unresolved conflicts, an unpinned tariff.',
  ClaimDraft: 'A read-only draft of the dispute text. It is not a claim package and cannot be approved or exported here.',
  RecoveredVsDisputed: 'Quoted dispute, approved package and confirmed carrier credit, kept as separate totals.',
} as const;

const NoteSpec = defineComponent({ name: 'Note', description: DESCRIPTIONS.Note, props: noteProps, component: null });
const InvoiceVsTariffSpec = defineComponent({ name: 'InvoiceVsTariff', description: DESCRIPTIONS.InvoiceVsTariff, props: invoiceVsTariffProps, component: null });
const DayLedgerSpec = defineComponent({ name: 'DayLedger', description: DESCRIPTIONS.DayLedger, props: dayLedgerProps, component: null });
const GateEvidenceSpec = defineComponent({ name: 'GateEvidence', description: DESCRIPTIONS.GateEvidence, props: gateEvidenceProps, component: null });
const OpenGapsSpec = defineComponent({ name: 'OpenGaps', description: DESCRIPTIONS.OpenGaps, props: openGapsProps, component: null });
const ClaimDraftSpec = defineComponent({ name: 'ClaimDraft', description: DESCRIPTIONS.ClaimDraft, props: claimDraftProps, component: null });
const RecoveredVsDisputedSpec = defineComponent({ name: 'RecoveredVsDisputed', description: DESCRIPTIONS.RecoveredVsDisputed, props: recoveredVsDisputedProps, component: null });

export const answerProps = z.object({
  title: z.string().describe('A short heading with no digits, amounts, dates or names'),
  blocks: z
    .array(z.union([
      NoteSpec.ref, InvoiceVsTariffSpec.ref, DayLedgerSpec.ref, GateEvidenceSpec.ref,
      OpenGapsSpec.ref, ClaimDraftSpec.ref, RecoveredVsDisputedSpec.ref,
    ]))
    .describe('One to five blocks in reading order, at most one of each component'),
});

const AnswerSpec = defineComponent({ name: 'Answer', description: DESCRIPTIONS.Answer, props: answerProps, component: null });

export const COMPONENT_NAMES = [
  'Answer', 'Note', 'InvoiceVsTariff', 'DayLedger', 'GateEvidence', 'OpenGaps', 'ClaimDraft', 'RecoveredVsDisputed',
] as const;
export type ComponentName = (typeof COMPONENT_NAMES)[number];

/** Which component may carry an action, in which prop, and the one section it may open. */
export const ACTION_PROPS: Readonly<Partial<Record<ComponentName, { prop: string; section: OpenSection }>>> = {
  DayLedger: { prop: 'onOpen', section: 'ledger' },
  GateEvidence: { prop: 'onOpen', section: 'evidence' },
  OpenGaps: { prop: 'onOpen', section: 'gaps' },
  ClaimDraft: { prop: 'onOpen', section: 'claim' },
};

export const ASK_ACTIONS = [openSectionAction];

/** Renderer-free library: system prompt and JSON schema for the parser. */
export const askSpec = createLibrary({
  root: 'Answer',
  components: [
    AnswerSpec, NoteSpec, InvoiceVsTariffSpec, DayLedgerSpec, GateEvidenceSpec,
    OpenGapsSpec, ClaimDraftSpec, RecoveredVsDisputedSpec,
  ],
  actions: ASK_ACTIONS,
});

// ------------------------------------------------------------------ facts

/** What the variance tool returns. When `priced` is false every figure is null. */
export interface VerdictFact {
  id: 'verdict';
  status: string;
  priced: boolean;
  billedMinor: number;
  expectedMinor: number | null;
  expectedMinMinor: number | null;
  expectedMaxMinor: number | null;
  varianceMinMinor: number | null;
  varianceMaxMinor: number | null;
  missing: string[];
  tariffVersion: string | null;
  revision: number | null;
}

export interface DayFact {
  date: string;
  kind: string;
  chargeableDay: number | null;
  chargeMinor: number;
  note: string;
}

export interface ScenarioFact {
  id: string;
  gateOutDate: string;
  basis: string;
  expectedMinor: number;
  days: DayFact[];
}

export interface EventFact {
  id: string;
  type: string;
  localDate: string;
  utcOffset: string;
  supplier: string;
  provenance: string;
  status: string;
  revision: number;
}

export interface OpenItemFact {
  id: string;
  kind: 'gap' | 'conflict' | 'missing';
  label: string;
  detail: string;
  atStakeMinMinor: number | null;
  atStakeMaxMinor: number | null;
}

export interface ClaimFact {
  id: 'claim';
  ready: boolean;
  packageStatus: string;
  reason: string;
  lines: string[];
}

export interface TotalsFact {
  id: 'totals';
  quotedDisputeMinor: number | null;
  approvedPackageMinor: number | null;
  confirmedCreditMinor: number;
}

/** Everything an answer screen may show. Built by code from the case projection. */
export interface AskFacts {
  caseRef: string;
  currency: string;
  sourceClass: string;
  state: string;
  tariffVersion: string | null;
  verdict: VerdictFact;
  scenarios: ScenarioFact[];
  events: EventFact[];
  openItems: OpenItemFact[];
  claim: ClaimFact;
  totals: TotalsFact;
}
