import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

const booleanish = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : v === 'true' || v === '1' || v === 'yes'));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const csv = z
  .string()
  .optional()
  .transform((v) =>
    v
      ? v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
  );

const EnvSchema = z.object({
  KLEINANZEIGEN_WORKSPACE: optionalString,
  KLEINANZEIGEN_BOT_PATH: optionalString,
  KLEINANZEIGEN_READ_ONLY: booleanish(false),
  KLEINANZEIGEN_HEADLESS: booleanish(true),
  /**
   * How public and destructive actions are confirmed. "elicitation": a dialog from the server
   * (when the client supports it). "tool": no dialog; the model must pass confirm: true after the
   * user approved, and the client's own tool approval is the checkpoint. For clients that answer
   * the dialog with an automatic decline.
   */
  KLEINANZEIGEN_CONFIRMATION: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.enum(['elicitation', 'tool']).default('elicitation'),
  ),
  KLEINANZEIGEN_UPLOAD_DIRS: csv,
  KLEINANZEIGEN_BOT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 60_000),
  /** Minimum pause between two bot runs that sign in to the account. */
  KLEINANZEIGEN_BOT_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(5_000),
  KLEINANZEIGEN_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
  KLEINANZEIGEN_BASE_URL: z.url().default('https://www.kleinanzeigen.de'),
  /** Minimum pause between two requests to kleinanzeigen.de (search and listing pages). */
  KLEINANZEIGEN_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(1_000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof EnvSchema>;

export interface Config {
  /** Folder with config.yaml, ads/ and the bot's browser profile. */
  workspace: string;
  /** kleinanzeigen-bot executable (absolute path or a name looked up on PATH). */
  botPath: string;
  readOnly: boolean;
  headless: boolean;
  confirmation: 'elicitation' | 'tool';
  /** Folders whose images create_ad / update_ad may copy into the workspace. */
  uploadDirs: string[];
  botTimeoutMs: number;
  /** Minimum pause between two bot runs that sign in to the account. */
  botMinIntervalMs: number;
  http: { baseUrl: string; timeoutMs: number; minIntervalMs: number };
  logLevel: Env['LOG_LEVEL'];
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new ConfigError(`Ungültige Konfiguration in den Umgebungsvariablen:\n${issues}`);
  }
  const e = parsed.data;
  const botPath = e.KLEINANZEIGEN_BOT_PATH ? expandHome(e.KLEINANZEIGEN_BOT_PATH) : 'kleinanzeigen-bot';
  return {
    workspace: path.resolve(expandHome(e.KLEINANZEIGEN_WORKSPACE ?? '~/Kleinanzeigen')),
    botPath: botPath.includes(path.sep) ? path.resolve(botPath) : botPath,
    readOnly: e.KLEINANZEIGEN_READ_ONLY,
    headless: e.KLEINANZEIGEN_HEADLESS,
    confirmation: e.KLEINANZEIGEN_CONFIRMATION,
    uploadDirs: e.KLEINANZEIGEN_UPLOAD_DIRS.map((d) => path.resolve(expandHome(d))),
    botTimeoutMs: e.KLEINANZEIGEN_BOT_TIMEOUT_MS,
    botMinIntervalMs: e.KLEINANZEIGEN_BOT_MIN_INTERVAL_MS,
    http: {
      baseUrl: e.KLEINANZEIGEN_BASE_URL.replace(/\/+$/, ''),
      timeoutMs: e.KLEINANZEIGEN_TIMEOUT_MS,
      minIntervalMs: e.KLEINANZEIGEN_MIN_INTERVAL_MS,
    },
    logLevel: e.LOG_LEVEL,
  };
}
