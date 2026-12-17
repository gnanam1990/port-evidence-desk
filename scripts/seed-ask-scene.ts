/**
 * Seeds the synthetic "Ask the desk" demo scene into the local database
 * (PED_DB, default var/ped.db) through the desk's own HTTP API, so every row
 * is made by the existing code paths:
 *   INV-7741 (fixtures/demo), INR 3,000 billed, tariff INMAA1 2026-05 pinned,
 *   discharge on 2026-05-01, gate-out unknown but bounded to 2026-05-04..05.
 * Safe to run twice: an existing INV-7741 in the demo tenant is left alone.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.ts';
import { openDb, one } from '../src/db.ts';
import { buildHandler } from '../src/http/app.ts';
import { DEMO, isSeeded, seedDemo } from '../src/seed.ts';

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
if (!isSeeded(db)) seedDemo(db);

const existing = one<{ id: string }>(
  db, 'SELECT id FROM cases WHERE tenant_id = ? AND invoice_ref = ?', DEMO.tenants.fwd, 'INV-7741',
);
if (existing) {
  console.log(`demo scene already present: /cases/${existing.id}`);
  db.close();
  process.exit(0);
}

const server = createServer(buildHandler(db, { ...cfg, askMode: 'replay' }));
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

async function call(method: string, p: string, body: unknown, token?: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new Error(`${method} ${p} failed: ${JSON.stringify(json)}`);
  return json;
}

try {
  const { analyst } = DEMO.users;
  const token = String((await call('POST', '/sessions', { name: analyst.name, pin: analyst.pin })).token);
  const invoice = readFileSync(path.join(process.cwd(), 'fixtures', 'demo', 'invoice-inv-7741.json'), 'utf8');
  const imported = await call('POST', '/cases/import', {
    format: 'json', filename: 'invoice-inv-7741.json', content: invoice, provenance: 'demo',
  }, token);
  const caseId = String(imported.case_id);
  await call('PUT', `/cases/${caseId}/tariff`, { tariff_id: DEMO.tariffs.inmaa1May }, token);
  await call('POST', `/cases/${caseId}/events`, {
    type: 'discharge', local_date: '2026-05-01', utc_offset: '+05:30', record_id: 'DEMO-DISCHARGE-1',
  }, token);
  await call('POST', `/cases/${caseId}/gaps`, {
    required_event: 'gate_out', plausible_from: '2026-05-04', plausible_to: '2026-05-05', bound_reason: 'yard availability',
  }, token);
  console.log(`demo scene ready: open http://localhost:${cfg.port}/cases/${caseId} and sign in as aisha`);
} finally {
  server.close();
  db.close();
}
