import path from 'node:path';

export interface AppConfig {
  dbPath: string;
  exportDir: string;
  port: number;
  /** Max request body bytes. Inbound CSV/JSON payloads are bounded. */
  maxBodyBytes: number;
  /** Max CSV data rows accepted in one import. */
  maxCsvRows: number;
  /** Hostname allowlist for outbound provider calls. Demo adapters never egress. */
  providerAllowlist: string[];
  workerPollMs: number;
  /**
   * "Ask the desk" (OpenUI). Replay is the default and needs no key. Live mode
   * needs PED_ASK_MODE=live plus THESYS_API_KEY and MODEL_NAME.
   */
  askMode: 'live' | 'replay';
  thesysApiKey: string | null;
  modelName: string | null;
  modelBaseUrl: string;
  modelTimeoutMs: number;
  /** Pause between streamed lines in replay mode, so the screen visibly streams in. */
  askDelayMs: number;
  /** Questions per signed-in user per minute. */
  askPerMinute: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const root = process.cwd();
  return {
    dbPath: env.PED_DB ?? path.join(root, 'var', 'ped.db'),
    exportDir: env.PED_EXPORT_DIR ?? path.join(root, 'exports'),
    port: Number(env.PORT ?? 4173),
    maxBodyBytes: Number(env.PED_MAX_BODY ?? 64 * 1024),
    maxCsvRows: Number(env.PED_MAX_CSV_ROWS ?? 200),
    providerAllowlist: (env.PED_PROVIDER_ALLOWLIST ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    workerPollMs: Number(env.PED_WORKER_POLL_MS ?? 200),
    askMode: env.PED_ASK_MODE === 'live' ? 'live' : 'replay',
    thesysApiKey: env.THESYS_API_KEY || null,
    modelName: env.MODEL_NAME || null,
    modelBaseUrl: env.MODEL_BASE_URL || 'https://api.thesys.dev/v1',
    modelTimeoutMs: Number(env.PED_ASK_TIMEOUT_MS ?? 30_000),
    askDelayMs: Number(env.PED_ASK_DELAY_MS ?? 120),
    askPerMinute: Number(env.PED_ASK_PER_MINUTE ?? 12),
  };
}
