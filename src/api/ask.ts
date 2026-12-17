/**
 * POST /cases/:id/ask — "Ask the desk". Streams server-sent events:
 *   facts { facts, digest, mode }  every figure the answer may show, from caseDetail()
 *   delta { text }                 pieces of the OpenUI Lang program as they arrive
 *   done  { mode, intent, program, fallback?, errors? }  the validated program to render
 *
 * Replay mode (the default, no key) streams the code-built program. Live mode
 * asks the model to pick and order components; invalid output or a provider
 * failure falls back to the code-built program, labelled. The route is
 * read-only: it never writes to the database, the outbox or the audit log.
 */
import type { Db } from '../db.ts';
import type { AppConfig } from '../config.ts';
import type { RequestCtx } from '../http/router.ts';
import type { StreamOut } from '../http/app.ts';
import { ApiError, badRequest } from '../domain/errors.ts';
import type { Actor } from '../domain/audit.ts';
import { sha256Hex } from '../util/crypto.ts';
import { buildAskFacts } from '../ask/facts.ts';
import { streamCompletion } from '../ask/live.ts';
import {
  classifyIntent, extractProgram, modelInput, replayProgram, systemPrompt, validateProgram, type Intent,
} from '../ask/program.ts';
import type { AskFacts } from '../ask/spec.ts';

type Api = (method: string, path: string, fn: (ctx: RequestCtx, actor: Actor | null) => unknown, roles?: Actor['role'][]) => void;

export interface AskDeps {
  /** Provider fetch; tests pass a fake. */
  askFetch?: typeof fetch;
}

interface Done {
  mode: 'live' | 'replay';
  intent: Intent;
  program: string;
  fallback?: 'provider_unavailable' | 'invalid_output';
  errors?: string[];
}

const MAX_QUESTION = 500;
const MINUTE_MS = 60_000;

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rateLimiter(perMinute: number) {
  const hits = new Map<string, number[]>();
  return (key: string) => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < MINUTE_MS);
    if (recent.length >= perMinute) return false;
    hits.set(key, [...recent, now]);
    return true;
  };
}

let cachedPrompt: string | null = null;
const prompt = () => (cachedPrompt ??= systemPrompt());

export function registerAskApi(api: Api, db: Db, cfg: AppConfig, deps: AskDeps = {}): void {
  const allow = rateLimiter(cfg.askPerMinute);
  const live = cfg.askMode === 'live' && !!cfg.thesysApiKey && !!cfg.modelName;

  async function* liveRun(question: string, intent: Intent, facts: AskFacts, signal: AbortSignal): AsyncGenerator<string, Done> {
    const fallback = replayProgram(intent, facts);
    let text = '';
    try {
      const pieces = streamCompletion(
        {
          baseUrl: cfg.modelBaseUrl, model: cfg.modelName ?? '', apiKey: cfg.thesysApiKey ?? '',
          timeoutMs: cfg.modelTimeoutMs, fetch: deps.askFetch ?? fetch, signal,
        },
        prompt(),
        modelInput(question, intent, facts),
      );
      for await (const piece of pieces) {
        text += piece;
        // Unvalidated model text never leaves the server; the client only learns that work is happening.
        yield sse('progress', { chars: text.length });
      }
    } catch (e) {
      console.error('[ask] provider failed:', e instanceof Error ? e.message : 'unknown');
      return { mode: 'replay', intent, program: fallback, fallback: 'provider_unavailable' };
    }
    try {
      const program = extractProgram(text);
      const check = validateProgram(program, facts);
      return check.ok
        ? { mode: 'live', intent, program }
        : { mode: 'replay', intent, program: fallback, fallback: 'invalid_output', errors: check.errors };
    } catch (e) {
      // A parser crash is still invalid output: show the labelled code-built answer.
      console.error('[ask] validation crashed:', e instanceof Error ? e.message : 'unknown');
      return { mode: 'replay', intent, program: fallback, fallback: 'invalid_output', errors: ['validator failed'] };
    }
  }

  async function* replayRun(intent: Intent, facts: AskFacts, signal: AbortSignal): AsyncGenerator<string, Done> {
    const program = replayProgram(intent, facts);
    for (const line of program.split(/(?<=\n)/)) {
      if (signal.aborted) break;
      yield sse('delta', { text: line });
      if (cfg.askDelayMs > 0) await sleep(cfg.askDelayMs);
    }
    return { mode: 'replay', intent, program };
  }

  api('POST', '/cases/:id/ask', (ctx, actor) => {
    const contentType = String(ctx.headers['content-type'] ?? '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      throw new ApiError(415, 'unsupported_media_type', 'send {"question": "..."} as application/json');
    }
    const parsed: unknown = JSON.parse(ctx.rawBody || '{}');
    const body = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as { question?: unknown };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > MAX_QUESTION) {
      throw badRequest('bad_question', `question must be 1 to ${MAX_QUESTION} characters`);
    }
    // Tenant-scoped: another tenant's case id is a 404, exactly as on GET /cases/:id.
    const facts = buildAskFacts(db, ctx.params.id, actor!);
    if (!allow(actor!.userId)) throw new ApiError(429, 'rate_limited', 'too many questions; wait a minute');
    const intent = classifyIntent(question);
    const digest = sha256Hex(JSON.stringify(facts));
    const mode = live ? 'live' : 'replay';
    const out: StreamOut = {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'x-mode': mode,
        'x-facts-digest': digest,
      },
      async *__stream(signal) {
        yield sse('facts', { facts, digest, mode });
        const run = live ? liveRun(question, intent, facts, signal) : replayRun(intent, facts, signal);
        try {
          let step = await run.next();
          while (!step.done) {
            yield step.value;
            step = await run.next();
          }
          yield sse('done', step.value);
        } finally {
          // On a client disconnect the outer loop stops early; close the inner run too.
          await run.return(undefined as never);
        }
      },
    };
    return out;
  }, ['analyst', 'manager', 'accounts']);
}
