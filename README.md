# Port Evidence Desk

Reconstructs a terminal's import **demurrage** invoice against a versioned,
terminal-local tariff and authorized gate evidence, then packages a governed
dispute claim. Built for freight forwarders reviewing carrier
detention/demurrage bills. Detention after gate-out is out of scope — that
needs a separate equipment clock model.

Stack: Node.js 22+ (native TypeScript strip-types, no transpiler), `node:http`,
`node:sqlite` (migrations + outbox), `node:test`. Two runtime dependencies,
both pinned: `@openuidev/lang-core` and `zod`, used only by the "Ask the desk"
panel ([decision 0002](docs/decisions/0002-openui-dependencies.md)). The
server-rendered casebook still works with no client JavaScript.

## Run

```sh
npm ci            # install scripts are off (.npmrc ignore-scripts=true)
npm run seed:scene # optional: the synthetic INV-7741 demo case for "Ask the desk"
npm run dev       # builds the Ask panel, then serves http://localhost:4173 (env: PORT, PED_DB, PED_EXPORT_DIR)
npm run worker    # optional separate outbox worker (server embeds one already)
```

Demo sign-ins (seeded): `aisha`/analyst, `mohan`/manager, `priya`/accounts,
`ops`/operator — pins are `<role>-demo-pin`. Browser UI at `/`; the same URLs
serve JSON to API clients via content negotiation
(`Accept: text/html` → HTML, otherwise JSON; `Authorization: Bearer <token>`).

## Verify

```sh
npm test          # 38 tests: M01–M08 (T-001..T-016 acceptance cases) + M09 Ask the desk
npm run typecheck # tsc --noEmit for the server and the web-ask panel
npm run build:ask # bundles web-ask/ into src/ui/static/ask.js
npm run pack:check# validates the build pack is intact
```

## Ask the desk (OpenUI)

Each case page has an **Ask the desk** panel. Ask a question in plain words and
get an answer screen built from the case's own facts:

| Question | Screen |
|---|---|
| "Is demurrage bill INV-7741 right?" | `InvoiceVsTariff` + `DayLedger` |
| "What gate evidence do we have?" | `GateEvidence` + `OpenGaps` |
| "What is still missing?" | `OpenGaps` + `InvoiceVsTariff` |
| "Prepare the dispute" | `ClaimDraft` (a draft only) + `RecoveredVsDisputed` |

**What OpenUI does here.** The answer is an [OpenUI Lang](https://www.openui.com)
program. A model (live mode) or the desk's own code (replay mode) picks which
of eight components to show and in what order. Every component prop is a
*reference* (`ev-1`, `gap-1`, `verdict`, `claim`), never a number. The
browser looks up each figure in facts that existing code computed:
`caseDetail()`, `recomputeCase()` and the day ledger. So the model chooses the
screen, and the desk computes days, rates, ranges and variance.

How a question flows (`POST /cases/:id/ask`, roles analyst, manager and accounts, tenant-scoped):

1. The query tools (`case_summary`, `day_ledger`, `evidence_events`, `variance`,
   `claim_status` in `src/ask/facts.ts`) read the case projection.
2. Live mode only: the model gets references and kinds, never amounts, dates,
   container or invoice numbers. The question is fenced as untrusted text.
3. The program is checked with OpenUI's `createParser` and a validator that
   fails closed. It allows only known components, only ids present in the
   facts, only `@OpenSection` navigation to that component's own section, and
   size caps. Lists must name every record in the order given, so a screen
   cannot hide one side of a conflict. Model text may not hold digits (in any
   script), numbers in words, links, or outcome words such as approved, paid or
   recovered, and the "ok" tone needs a fully priced bill.
4. Invalid output or a provider failure falls back to the code-built screen,
   labelled "Replay fallback".

**Modes.**

- **Replay (default, no key).** Code-built programs stream in line by line.
  `fixtures/replay/*.oui` are the recorded programs for the demo scene, and a
  test keeps them in sync.
- **Live.** Set `PED_ASK_MODE=live`, `THESYS_API_KEY` and `MODEL_NAME`.
  `MODEL_BASE_URL` defaults to `https://api.thesys.dev/v1`. Raw model text
  never reaches the browser: the stream sends only a progress count, then the
  validated program.

**Guardrails.** The panel cannot approve or export a package, authorize a
paid evidence quote, fill a gap, pick between conflicting records, or record a
credit. Its only buttons scroll to a section of the case page. An unpriced bill
stays "unpriced". Recovered money is only a carrier-issued credit. Synthetic
cases show a "synthetic, not a live terminal feed" badge. Asking never writes
to the database (a test checks this).

**Limits.**

- Live mode was tested only against a fake provider in `test/m09-ask.test.ts`,
  not against a real Thesys key.
- Intent is guessed by keywords in replay mode. Unusual wording gets the
  "Case at a glance" screen.
- The wording checks on model text are word lists. A model could still
  phrase a claim in words the lists miss; the figures it shows always come
  from code, and invalid output falls back to the code-built screen.
- English only. The model may reorder screens but cannot add a component the
  validator does not know.
- The "Quoted dispute" total mirrors the casebook, so for a bounded range it
  shows the top of the range. The `InvoiceVsTariff` block shows the full range.
- The "Approved package" total also mirrors the casebook: it shows the latest
  calculation, so after an event changes an exported case it can differ from
  the exported manifest. This exists in the casebook already and is left for a
  separate fix.
- No licensed terminal-data provider: all demo data is synthetic.

## Operator flow

1. **Import** a JSON or bounded-CSV invoice (`POST /cases/import`,
   `POST /cases/import-fixture` for labeled pilot fixtures).
2. **Pin** a versioned tariff (`PUT /cases/:id/tariff`); post events
   (`POST /cases/:id/events`) and bounded gaps (`POST /cases/:id/gaps`) —
   the day ledger and min/max scenarios recompute automatically.
3. **Budget** (`POST /cases/:id/budget`, manager) then capture a quote
   (`POST /gaps/:id/quotes`) and authorize (`POST /quotes/:id/authorize`,
   manager). Cross-asset quotes need a pinned conversion inside its validity
   window or authorization fails closed.
4. Partner records arrive as **HMAC-signed callbacks**
   (`POST /partners/:id/events`); duplicates converge, contradictory dates
   open a review conflict, unknown orders park for reconciliation.
5. **Package → approve → export** (`POST /cases/:id/packages`,
   `POST /packages/:id/approve`, `POST /packages/:id/export`) writes
   `manifest.json`, `manifest.sha256`, `day-ledger.csv`, `claim.md`. Any input
   change marks the package `stale` and blocks re-export.
6. **Credits** (`POST /cases/:id/credits`, accounts) dedupe by carrier
   reference and reject currency/tenant mismatches. `GET /portfolio` reports
   disputed / submitted / credited separately per currency.

Operations ledger at `/ops` (HTML) or `GET /ops/status` (JSON): pending/failed
outbox rows, orders needing attention, parked callbacks, provider capability.

## Evidence rails and external gates

- `local_demo` — team-controlled fake merchant; `settlement_scope:
  local_demo`. Never a live payment.
- `kite_session` — paid route, deliberately **fail-closed**: without owner
  authority no live dispatch exists, so orders end `blocked_external` with
  `paid = 0`. Nothing claims Kite L1 settlement.
- Real terminal-data provider: none licensed in this run; pilot fixtures are
  labeled `pilot_fixture` and kept distinct from `customer`/`demo` sources.

Decisions live in `docs/decisions/`; module/test status and the missing-proof
ledger live in `build-progress/port-evidence-desk/`.
