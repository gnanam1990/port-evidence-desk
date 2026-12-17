/**
 * React renderers for the "Ask the desk" vocabulary. The zod props come from
 * src/ask/spec.ts, so the browser renders exactly what the server validated.
 * Components receive references only and look every figure up in the facts
 * the server computed (HostFactsContext). Buttons only scroll this page.
 *
 * Written with createElement (no JSX) so node:test can import and render it.
 */
import { createContext, createElement as h, useContext, type ReactNode } from 'react';
import { createLibrary, defineComponent, useTriggerAction } from '@openuidev/react-lang';
import {
  ASK_ACTIONS, DESCRIPTIONS, OPEN_SECTIONS, answerProps, claimDraftProps, dayLedgerProps,
  gateEvidenceProps, invoiceVsTariffProps, noteProps, openGapsProps, recoveredVsDisputedProps,
  type AskFacts, type OpenItemFact,
} from '../../src/ask/spec.ts';
import { money } from '../../src/ui/html.ts';

export const HostFactsContext = createContext<AskFacts | null>(null);

/** Maps a renderer action to a section anchor on this page, or null for anything else. */
export function sectionAnchor(event: { type: string; params?: Record<string, unknown> }): string | null {
  if (event.type !== 'OpenSection') return null;
  const section = event.params?.section;
  return (OPEN_SECTIONS as readonly unknown[]).includes(section) ? `sec-${String(section)}` : null;
}

const KIND_LABELS: Record<string, string> = {
  free: 'free', chargeable: 'chargeable', weekend_exempt: 'weekend exempt', closure_exempt: 'closure exempt',
  end_excluded: 'gate-out day excluded', pre_trigger: 'before the clock',
};

const chip = (kind: string, label: string) => h('span', { className: `chip st-${kind}` }, label);
const pair = (label: string, value: ReactNode) => h('div', { key: label }, h('dt', null, label), h('dd', null, value));
const range = (lo: number | null, hi: number | null, ccy: string) =>
  lo === hi ? money(lo, ccy) : `${money(lo, ccy)} to ${money(hi, ccy)}`;

function block(name: string, title: string, ...children: ReactNode[]) {
  return h('section', { className: 'ask-block', 'data-block': name }, h('h4', null, title), ...children);
}

function navButton(onClick: () => void, label: string) {
  return h('button', { type: 'button', className: 'ask-nav', 'data-nav': 'section', onClick }, label);
}

const Answer = defineComponent({
  name: 'Answer',
  description: DESCRIPTIONS.Answer,
  props: answerProps,
  component: function AnswerView({ props, renderNode }) {
    return h('div', { className: 'ask-answer' }, h('h3', null, props.title), renderNode(props.blocks));
  },
});

const Note = defineComponent({
  name: 'Note',
  description: DESCRIPTIONS.Note,
  props: noteProps,
  component: function NoteView({ props }) {
    return h('p', { className: `ask-note tone-${props.tone ?? 'info'}`, 'data-block': 'Note' }, props.text);
  },
});

const InvoiceVsTariff = defineComponent({
  name: 'InvoiceVsTariff',
  description: DESCRIPTIONS.InvoiceVsTariff,
  props: invoiceVsTariffProps,
  component: function InvoiceVsTariffView() {
    const f = useContext(HostFactsContext);
    if (!f) return null;
    const v = f.verdict;
    const ccy = f.currency;
    if (!v.priced) {
      return block('InvoiceVsTariff', 'Bill against tariff',
        h('p', null, chip('unpriced', 'unpriced'), ' No expected charge or variance is shown until the missing input is added.'),
        h('dl', { className: 'kv' },
          pair('Carrier billed', money(v.billedMinor, ccy)),
          pair('Missing', v.missing.length ? v.missing.join(', ') : 'calculation'),
          pair('Status', v.status.replaceAll('_', ' '))));
    }
    const single = v.expectedMinMinor === v.expectedMaxMinor;
    return block('InvoiceVsTariff', 'Bill against tariff',
      h('dl', { className: 'kv' },
        pair('Carrier billed', money(v.billedMinor, ccy)),
        pair(single ? 'Tariff supports' : 'Tariff supports (range)', range(v.expectedMinMinor, v.expectedMaxMinor, ccy)),
        pair(single ? 'Potential dispute' : 'Potential dispute (range)', range(v.varianceMinMinor, v.varianceMaxMinor, ccy)),
        pair('Status', chip(v.status, v.status.replaceAll('_', ' '))),
        pair('Tariff', `${v.tariffVersion ?? 'unknown'} · calculation rev ${v.revision ?? '—'}`)));
  },
});

const DayLedger = defineComponent({
  name: 'DayLedger',
  description: DESCRIPTIONS.DayLedger,
  props: dayLedgerProps,
  component: function DayLedgerView({ props }) {
    const f = useContext(HostFactsContext);
    const trigger = useTriggerAction();
    if (!f) return null;
    const scenarios = props.scenarioIds.map((id) => f.scenarios.find((s) => s.id === id)).filter((s) => s !== undefined);
    return block('DayLedger', 'Day ledger',
      ...scenarios.map((s) => h('div', { key: s.id, className: 'table-wrap' },
        h('table', null,
          h('caption', null, `Gate-out ${s.gateOutDate} (${s.basis}): expected ${money(s.expectedMinor, f.currency)}`),
          h('thead', null, h('tr', null, ...['Date', 'Kind', 'Day #', 'Charge', 'Reason'].map((c) => h('th', { key: c, scope: 'col' }, c)))),
          h('tbody', null, ...s.days.map((d) => h('tr', { key: d.date },
            h('td', null, d.date), h('td', null, chip(d.kind, KIND_LABELS[d.kind] ?? d.kind)),
            h('td', null, d.chargeableDay ?? '—'), h('td', null, money(d.chargeMinor, f.currency)), h('td', null, d.note))))))),
      props.onOpen ? navButton(() => trigger('OpenSection', undefined, props.onOpen), 'Open the full ledger') : null);
  },
});

const GateEvidence = defineComponent({
  name: 'GateEvidence',
  description: DESCRIPTIONS.GateEvidence,
  props: gateEvidenceProps,
  component: function GateEvidenceView({ props }) {
    const f = useContext(HostFactsContext);
    const trigger = useTriggerAction();
    if (!f) return null;
    const events = props.eventIds.map((id) => f.events.find((e) => e.id === id)).filter((e) => e !== undefined);
    return block('GateEvidence', 'Trip records on file',
      h('div', { className: 'table-wrap' }, h('table', null,
        h('caption', null, 'Records with provenance and original offsets'),
        h('thead', null, h('tr', null, ...['Type', 'Local date', 'Offset', 'Provenance', 'Rev', 'Status'].map((c) => h('th', { key: c, scope: 'col' }, c)))),
        h('tbody', null, ...events.map((e) => h('tr', { key: e.id },
          h('td', null, e.type.replaceAll('_', ' ')), h('td', null, e.localDate), h('td', null, e.utcOffset),
          h('td', null, e.provenance.replaceAll('_', ' ')), h('td', null, e.revision), h('td', null, chip(e.status, e.status))))))),
      props.onOpen ? navButton(() => trigger('OpenSection', undefined, props.onOpen), 'Open evidence on the case page') : null);
  },
});

function openItem(item: OpenItemFact, ccy: string) {
  const stake = item.atStakeMaxMinor === null ? null : `At stake: ${range(item.atStakeMinMinor, item.atStakeMaxMinor, ccy)}`;
  return h('li', { key: item.id }, chip(item.kind, item.kind), ' ', h('strong', null, item.label), h('br'), item.detail,
    stake ? h('span', { className: 'ask-stake' }, ` ${stake}`) : null);
}

const OpenGaps = defineComponent({
  name: 'OpenGaps',
  description: DESCRIPTIONS.OpenGaps,
  props: openGapsProps,
  component: function OpenGapsView({ props }) {
    const f = useContext(HostFactsContext);
    const trigger = useTriggerAction();
    if (!f) return null;
    const items = props.itemIds.map((id) => f.openItems.find((i) => i.id === id)).filter((i) => i !== undefined);
    return block('OpenGaps', 'Still open',
      h('ul', { className: 'ask-list' }, ...items.map((i) => openItem(i, f.currency))),
      h('p', { className: 'empty' }, 'This screen never fills a gap or picks between records. People do that on the case page.'),
      props.onOpen ? navButton(() => trigger('OpenSection', undefined, props.onOpen), 'Open gaps and quotes') : null);
  },
});

const ClaimDraft = defineComponent({
  name: 'ClaimDraft',
  description: DESCRIPTIONS.ClaimDraft,
  props: claimDraftProps,
  component: function ClaimDraftView({ props }) {
    const f = useContext(HostFactsContext);
    const trigger = useTriggerAction();
    if (!f) return null;
    const c = f.claim;
    return block('ClaimDraft', 'Dispute draft (draft only, not a claim package)',
      h('p', null, chip(c.ready ? 'ready' : 'not_ready', c.ready ? 'amount fixed' : 'not ready'), ' ', c.reason),
      h('blockquote', { className: 'ask-draft' }, ...c.lines.map((line, i) => h('p', { key: i }, line))),
      h('p', { className: 'empty' }, `Package on file: ${c.packageStatus.replaceAll('_', ' ')}.`),
      props.onOpen ? navButton(() => trigger('OpenSection', undefined, props.onOpen), 'Go to the claim package') : null);
  },
});

const RecoveredVsDisputed = defineComponent({
  name: 'RecoveredVsDisputed',
  description: DESCRIPTIONS.RecoveredVsDisputed,
  props: recoveredVsDisputedProps,
  component: function RecoveredVsDisputedView() {
    const f = useContext(HostFactsContext);
    if (!f) return null;
    const t = f.totals;
    return block('RecoveredVsDisputed', 'Disputed is not recovered',
      h('div', { className: 'totals' },
        h('div', null, h('b', null, 'Quoted dispute'), t.quotedDisputeMinor === null ? '—' : money(t.quotedDisputeMinor, f.currency)),
        h('div', null, h('b', null, 'Approved package'), t.approvedPackageMinor === null ? '—' : money(t.approvedPackageMinor, f.currency)),
        h('div', null, h('b', null, 'Confirmed credit'), money(t.confirmedCreditMinor, f.currency))),
      h('p', { className: 'empty' }, 'Only a credit the carrier issues counts as recovered money.'));
  },
});

export const askLibrary = createLibrary({
  root: 'Answer',
  components: [Answer, Note, InvoiceVsTariff, DayLedger, GateEvidence, OpenGaps, ClaimDraft, RecoveredVsDisputed],
  actions: ASK_ACTIONS,
});
