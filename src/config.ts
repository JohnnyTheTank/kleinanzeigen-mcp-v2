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
  /** Set by manifest.json: the server runs as a Claude Desktop extension (.mcpb). */
  KLEINANZEIGEN_MCPB: booleanish(false),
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
  /** Runs as a Claude Desktop extension (.mcpb), whose Node.js the user's terminal does not have. */
  bundled: boolean;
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

const DEFAULT_WORKSPACE = '~/Kleinanzeigen';
const DEFAULT_BOT = 'kleinanzeigen-bot';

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
  const botPath = e.KLEINANZEIGEN_BOT_PATH ? expandHome(e.KLEINANZEIGEN_BOT_PATH) : DEFAULT_BOT;
  return {
    workspace: path.resolve(expandHome(e.KLEINANZEIGEN_WORKSPACE ?? DEFAULT_WORKSPACE)),
    botPath: botPath.includes(path.sep) ? path.resolve(botPath) : botPath,
    bundled: e.KLEINANZEIGEN_MCPB,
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

/**
 * The one-time sign-in in a terminal (`kleinanzeigen-mcp-v2 login`). The terminal does not see this
 * server's environment, so a bot path or workspace that differs from the default goes on the
 * command line.
 */
export function loginCommand(config?: Pick<Config, 'botPath' | 'workspace'>): string {
  let command = 'npx -y kleinanzeigen-mcp-v2 login';
  if (config && config.botPath !== DEFAULT_BOT) command += ` --bot-path "${config.botPath}"`;
  if (config && config.workspace !== path.resolve(expandHome(DEFAULT_WORKSPACE))) {
    command += ` --workspace "${config.workspace}"`;
  }
  return command;
}

/**
 * How the user signs in again after a CAPTCHA or a verification code, as one or two sentences for
 * hints. kleinanzeigen_login does it from the chat (not registered in read-only mode); the terminal
 * command is the fallback. A Claude Desktop extension brings its own Node.js, which the terminal
 * does not have, so the fallback says that npx needs one.
 */
export function signInHint(config?: Pick<Config, 'botPath' | 'workspace' | 'bundled' | 'readOnly'>): string {
  const node = config?.bundled
    ? ' (this needs Node.js 22 or newer on the computer, from https://nodejs.org; the Claude Desktop extension does not install it)'
    : '';
  const terminal = `the user runs \`${loginCommand(config)}\` in a terminal${node} and finishes the sign-in in the browser window.`;
  if (config?.readOnly) return `To sign in again, ${terminal}`;
  return (
    "Sign in with kleinanzeigen_login: it opens a browser window on the user's computer, where the user enters the " +
    `code or solves the CAPTCHA. Alternatively ${terminal}`
  );
}
