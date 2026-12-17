/**
 * The "Ask the desk" panel on the casebook page. It posts a question, reads
 * the server-sent events, and renders the validated OpenUI program with the
 * desk's own facts. Generated buttons only scroll this page.
 */
import './privateRenderer.ts';
import { StrictMode, createElement as h, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Renderer, type ActionEvent } from '@openuidev/react-lang';
import type { AskFacts } from '../../src/ask/spec.ts';
import { HostFactsContext, askLibrary, sectionAnchor } from './library.ts';

const DEMO_QUESTIONS = [
  'Is demurrage bill INV-7741 right?',
  'What gate evidence do we have?',
  'What is still missing?',
  'Prepare the dispute',
];

const FALLBACK_TEXT: Record<string, string> = {
  provider_unavailable: 'the model was unavailable',
  invalid_output: 'the model answer failed validation',
};

interface Done { mode: 'live' | 'replay'; program: string; fallback?: string }

interface View {
  facts: AskFacts | null;
  program: string;
  streaming: boolean;
  configured: 'live' | 'replay' | null;
  done: Done | null;
  error: string | null;
}

const EMPTY: View = { facts: null, program: '', streaming: false, configured: null, done: null, error: null };

async function errorText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? `request failed (${res.status})`;
  } catch {
    return `request failed (${res.status})`;
  }
}

/** Reads `event:`/`data:` blocks from a fetch body and hands each to `onEvent`. */
async function readEvents(res: Response, onEvent: (event: string, data: unknown) => void): Promise<void> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split('\n\n');
    buffer = done ? '' : (blocks.pop() ?? '');
    for (const block of blocks) {
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (event && data) onEvent(event, JSON.parse(data));
    }
    if (done) return;
  }
}

function openSection(action: ActionEvent) {
  const anchor = sectionAnchor({ type: action.type, params: action.params as Record<string, unknown> });
  const target = anchor ? document.getElementById(anchor) : null;
  if (!target) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  target.focus({ preventScroll: true });
}

function badges(view: View) {
  const items = [];
  if (view.done?.mode === 'live') {
    items.push(h('span', { key: 'm', className: 'chip st-live' }, 'Live · a model arranged this screen; the desk supplied every figure'));
  } else if (view.done?.fallback) {
    items.push(h('span', { key: 'm', className: 'chip st-replay' }, `Replay fallback · ${FALLBACK_TEXT[view.done.fallback] ?? view.done.fallback}; code-built screen`));
  } else if (view.configured === 'replay') {
    items.push(h('span', { key: 'm', className: 'chip st-replay' }, 'Replay · code-built screen, no model call'));
  } else if (view.configured === 'live') {
    items.push(h('span', { key: 'm', className: 'chip st-replay' }, 'Live · waiting for the model'));
  }
  if (view.facts && view.facts.sourceClass !== 'customer') {
    items.push(h('span', { key: 's', className: 'chip st-demo' }, `${view.facts.sourceClass.replaceAll('_', ' ')} data · synthetic, not a live terminal feed`));
  }
  return items;
}

function AskPanel({ caseId }: { caseId: string }) {
  const [question, setQuestion] = useState('');
  const [view, setView] = useState<View>(EMPTY);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || view.streaming) return;
    setQuestion(text);
    setView({ ...EMPTY, streaming: true });
    try {
      const res = await fetch(`/cases/${encodeURIComponent(caseId)}/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
        credentials: 'same-origin',
        body: JSON.stringify({ question: text }),
      });
      if (!res.ok || !res.body) {
        const message = await errorText(res);
        setView({ ...EMPTY, error: message });
        return;
      }
      let finished = false;
      await readEvents(res, (event, data) => {
        if (event === 'facts') {
          const d = data as { facts: AskFacts; mode: 'live' | 'replay' };
          setView((v) => ({ ...v, facts: d.facts, configured: d.mode }));
        } else if (event === 'delta') {
          // Code-built replay text renders as it streams; live text renders only after server validation.
          const piece = (data as { text: string }).text;
          setView((v) => (v.configured === 'replay' ? { ...v, program: v.program + piece } : v));
        } else if (event === 'done') {
          finished = true;
          const d = data as Done;
          setView((v) => ({ ...v, program: d.program, done: d, streaming: false }));
        }
      });
      if (!finished) setView((v) => ({ ...v, streaming: false, program: '', error: 'The answer stopped early. Ask again.' }));
    } catch {
      setView({ ...EMPTY, error: 'The desk could not be reached. The case page below is unchanged.' });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
  }

  const waitingForLive = view.streaming && view.configured === 'live';
  return h('div', { className: 'ask-panel' },
    h('form', { className: 'ask-form', onSubmit },
      h('label', { htmlFor: 'ask-q' }, 'Question about this case'),
      h('div', { className: 'ask-row' },
        h('input', {
          id: 'ask-q', name: 'question', maxLength: 500, value: question, autoComplete: 'off',
          placeholder: 'Is this bill right?', onChange: (e: { target: { value: string } }) => setQuestion(e.target.value),
        }),
        h('button', { type: 'submit', disabled: view.streaming }, view.streaming ? 'Answering…' : 'Ask'))),
    h('div', { className: 'ask-suggest', role: 'group', 'aria-label': 'Demo questions' },
      ...DEMO_QUESTIONS.map((q) => h('button', { key: q, type: 'button', disabled: view.streaming, onClick: () => void ask(q) }, q))),
    h('p', { className: 'ask-guard' },
      'Answers only point to sections of this page. They cannot approve or export a package, pay for evidence, fill a gap, pick between records or record a credit.'),
    h('div', { className: 'ask-status', role: 'status', 'aria-live': 'polite' },
      ...badges(view),
      waitingForLive ? h('span', { className: 'empty' }, ' Arranging the screen; it appears once the desk has checked it.') : null,
      view.error ? h('span', { className: 'notice err' }, view.error) : null),
    view.facts && view.program
      ? h('div', { className: 'ask-output', 'aria-busy': view.streaming },
        h(HostFactsContext.Provider, { value: view.facts },
          h(Renderer, { response: view.program, library: askLibrary, isStreaming: view.streaming, onAction: openSection })))
      : null);
}

const root = document.getElementById('ask-root');
const caseId = root?.dataset.caseId;
if (root && caseId) {
  createRoot(root).render(h(StrictMode, null, h(AskPanel, { caseId })));
}
