# Decision record 0002: first runtime dependencies, for OpenUI "Ask the desk"

- Date: 2026-12-17
- Owner: gnanam1990 (Claude Code session, branch `burn/demurrage-ask`)
- Affected module: M09 "Ask the desk" (new). It touches `src/http/app.ts` (route and streaming), `src/ui/routes.ts` (mount point and section anchors), `src/config.ts` and `package.json`.

## Context

Until now the README promised "zero runtime dependencies", with `typescript` as the only dev dependency. For the OpenUI "Burn The Chat" buildathon, the case page gains an "Ask the desk" panel. A question gets an answer screen whose layout an OpenUI program describes. Existing code still computes every fact. To validate those programs and write the model prompt, the server needs the OpenUI Lang parser and library. The browser needs a React renderer for OpenUI Lang.

## Alternatives

1. **Keep zero dependencies, hand-write an OpenUI Lang parser and renderer.** Rejected. A home-made parser can drift from the real grammar. The buildathon asks for real OpenUI interaction. The validator must use the same `createParser` the SDK uses, or a program that passes our check could render differently.
2. **Put OpenUI in a sub-folder with its own `package.json` (`web-ask/`) and keep the root at zero dependencies.** Rejected for the server half. The route validates every program with `createParser(library.toJSONSchema(), root)` and builds the system prompt with `library.prompt()`. Both need `@openuidev/lang-core` and `zod` in the server process. A sidecar process would add more moving parts than it saves. A second lockfile would also mean two installs for one demo.
3. **Validate only in the browser and serve raw model text from the server.** Rejected. A broken or hostile program must never reach the page. The fallback has to be chosen on the server, before anything streams as final.
4. **Chosen: two exact-pinned runtime dependencies on the server, and the browser panel bundled at build time.**

## Chosen behavior

- Runtime `dependencies` (loaded by `node src/server.ts`), pinned exactly:
  - `@openuidev/lang-core@1.3.0`: the parser, the library and the prompt. It is the same version as TowerRelay and Layover.
  - `zod@4.6.7`: the component prop schemas. They are imported as `zod/v4`.
- Build-time `devDependencies`, bundled into one file (`src/ui/static/ask.js`) by `npm run build:ask`. Nothing loads from a CDN:
  - `@openuidev/react-lang@1.3.0`, `react@19.2.3`, `react-dom@19.2.3`, `vite@7.3.8`, `@types/react`, `@types/react-dom`.
- `.npmrc` now sets `ignore-scripts=true`. `@openuidev/lang-core` runs an install-time telemetry script, and this stops it. Runtime telemetry is opt-in in that package and stays off.
- The built bundle is git-ignored. `npm run dev` builds it first. Without it, the case page shows a short note, and the server-rendered casebook still works with no JavaScript.
- The panel is progressive: every figure it shows is also on the server-rendered page below it.

## Dependency proof

- `npm ls --omit=dev` lists only `@openuidev/lang-core` and `zod`.
- `npm audit` (run with `--audit=true`, because `.npmrc` turns audit off by default): see PR evidence.
- `grep` of the built `ask.js` finds no `import(`, no telemetry host and no CDN URL. A browser check on the case page saw zero requests to any other origin.

## Consequences

- The README line "zero runtime dependencies" is replaced by "two runtime dependencies (OpenUI Lang core and zod), both pinned".
- `npm ci` now installs about 30 packages instead of 2. Vite needs its optional native binaries (esbuild, rollup), which still install with `ignore-scripts`.
- Upgrades are deliberate. The OpenUI version should move in step with the other buildathon entries.
- The model never computes anything. It only picks references, so a provider outage or a bad answer degrades to the code-built screen (replay mode). The desk itself does not depend on the model.

## Affected tests

- `test/m09-ask.test.ts` (13 tests): the spec schemas, the facts that match the casebook, the validator, replay fixtures, the route (roles, tenant, body, content type, no writes), live mode with a fake provider, the prompt, and an SSR render of recorded programs.
- Tests M01 to M08 are unchanged and still pass.

## Reopen conditions

- OpenUI publishes a zero-dependency parser. Then `zod` could go.
- The buildathon ends and the Ask panel is not kept. Then remove `src/ask/`, `src/api/ask.ts`, `web-ask/` and both dependencies, and restore the README line.
- A security advisory on either runtime dependency with no fixed version.
