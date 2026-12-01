import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Config, signInHint } from '../config.js';
import { logger } from '../logger.js';
import { UserFacingError } from '../util/errors.js';
import { requireCommand } from './capabilities.js';
import { classifyFailure, failureHint, lines, redact, stripAnsi, summarize } from './parse.js';
import type { BotRunSummary } from './schemas.js';
import { credentialValues, ensureWorkspace, lastLogin, writeRunConfig } from './workspace.js';

const MAX_OUTPUT = 2 * 1024 * 1024;
const KILL_GRACE_MS = 5_000;

export const INSTALL_HINT =
  'Install kleinanzeigen-bot (https://github.com/Second-Hand-Friends/kleinanzeigen-bot#installation), ' +
  'for example the release binary for your system, and put it on PATH or set KLEINANZEIGEN_BOT_PATH to it.';

export class BotNotFoundError extends UserFacingError {
  override name = 'BotNotFoundError';
}

export class BotFailedError extends UserFacingError {
  override name = 'BotFailedError';
  constructor(
    message: string,
    readonly result: BotRunSummary,
  ) {
    super(message);
  }
}

export interface BotRunOptions {
  /** Bot command, e.g. "publish". */
  command: string;
  /** Extra arguments, e.g. ["--ads=new"]. */
  args?: string[];
  /** Restrict the run to these ad files. */
  adFiles?: string[];
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called with every log line (ANSI stripped). */
  onLine?: (line: string) => void;
  /** Run without the derived config (for `version`). */
  noConfig?: boolean;
  /**
   * The run signs in to the account. Such runs keep a minimum pause between each other and are
   * refused while a sign-in block is active (see Brake).
   */
  online?: boolean;
}

/** Commands that never contact Kleinanzeigen. */
const OFFLINE_COMMANDS = new Set(['verify', 'status', 'help', 'version']);

export const IP_BLOCK_PAUSE_MS = 2 * 60 * 60_000;
export const SIGNIN_PAUSE_MS = 30 * 60_000;

/**
 * After Kleinanzeigen blocked this IP range or asked for a CAPTCHA or code, more sign-in attempts
 * make it worse and can get the account restricted. Account runs then pause: an IP block for
 * IP_BLOCK_PAUSE_MS, a sign-in challenge until `kleinanzeigen-mcp-v2 login` succeeded (or
 * SIGNIN_PAUSE_MS passed). Kept per workspace for the lifetime of the server process.
 */
interface Brake {
  kind: 'ip_blocked' | 'signin';
  since: number;
  until: number;
}
const brakes = new Map<string, Brake>();
const lastOnlineRun = new Map<string, number>();

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** `signIn`: the run is the interactive sign-in, which is what lifts a sign-in brake. */
async function checkBrake(config: Config, signIn = false): Promise<void> {
  const brake = brakes.get(config.workspace);
  if (!brake) return;
  if (Date.now() >= brake.until || (brake.kind === 'signin' && (await lastLogin(config)) > brake.since)) {
    brakes.delete(config.workspace);
    return;
  }
  if (brake.kind === 'signin' && signIn) return;
  throw new UserFacingError(
    brake.kind === 'ip_blocked'
      ? `Kleinanzeigen blocked sign-ins from this IP range at ${clock(brake.since)}. To keep the block from getting longer, ` +
          `this server makes no account requests until ${clock(brake.until)}. Tell the user; do not retry before then.`
      : `Kleinanzeigen asked for a CAPTCHA or a verification code at ${clock(brake.since)}. Account requests are paused ` +
          `until the user signs in again (or until ${clock(brake.until)}). ${signInHint(config)} Do not retry before that.`,
  );
}

function updateBrake(config: Config, output: string): void {
  const kind = classifyFailure(output)?.kind;
  if (kind !== 'ip_blocked' && kind !== 'signin') return;
  const now = Date.now();
  brakes.set(config.workspace, {
    kind,
    since: now,
    until: now + (kind === 'ip_blocked' ? IP_BLOCK_PAUSE_MS : SIGNIN_PAUSE_MS),
  });
}

/**
 * Before a run that signs in: refuses it during a block and keeps the minimum pause after the last
 * such run. `signIn` is the interactive sign-in (kleinanzeigen_login), allowed during a sign-in brake.
 */
export async function beginOnlineRun(config: Config, signal?: AbortSignal, signIn = false): Promise<void> {
  await checkBrake(config, signIn);
  const wait = (lastOnlineRun.get(config.workspace) ?? 0) + config.botMinIntervalMs - Date.now();
  if (wait > 0) await sleep(wait, undefined, signal ? { signal } : {});
}

/** After a run that signed in: a failure may start a brake; the next run keeps its distance. */
export function endOnlineRun(config: Config, exitCode: number | null, output: string): void {
  if (exitCode !== 0) updateBrake(config, output);
  lastOnlineRun.set(config.workspace, Date.now());
}

/** Clears the sign-in brakes (tests). */
export function resetBrakes(): void {
  brakes.clear();
  lastOnlineRun.clear();
}

const resolvedBots = new Map<string, string>();

/**
 * The bot executable as an absolute path, looked up on PATH once. spawn() with a bare name would
 * search the working directory (the workspace) first on Windows.
 */
export async function resolveBotPath(botPath: string): Promise<string> {
  if (path.isAbsolute(botPath)) return botPath;
  const known = resolvedBots.get(botPath);
  if (known) return known;
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    for (const ext of exts) {
      const file = path.join(dir, botPath + ext);
      try {
        if (!(await stat(file)).isFile()) continue;
        if (process.platform !== 'win32') await access(file, constants.X_OK);
        resolvedBots.set(botPath, file);
        return file;
      } catch {
        // not here
      }
    }
  }
  // Not found: spawn reports ENOENT, which becomes BotNotFoundError. Not cached, so a later install works.
  return botPath;
}

export interface BotRawResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** One bot run at a time per workspace: runs share the browser profile and the ad files. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Workspaces held by an interactive sign-in (kleinanzeigen_login), which waits for the user across
 * tool calls. Other runs are refused instead of queueing behind the user.
 */
const signInRunning = new Set<string>();

export function setSignInRunning(config: Config, running: boolean): void {
  if (running) signInRunning.add(config.workspace);
  else signInRunning.delete(config.workspace);
}

/** Waits for the workspace's run lock and holds it until the returned release is called. */
export function acquireWorkspace(config: Config): Promise<() => void> {
  return new Promise((acquired) => {
    void serialize(config.workspace, () => new Promise<void>((release) => acquired(release)));
  });
}

function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const settled = next.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  return next;
}

export function runBotRaw(config: Config, opts: BotRunOptions): Promise<BotRawResult> {
  if (signInRunning.has(config.workspace)) {
    return Promise.reject(
      new UserFacingError(
        'A sign-in with kleinanzeigen_login is in progress and holds the browser. Finish it first: once the user ' +
          'completed the sign-in in the browser window, call kleinanzeigen_login with done: true (or cancel: true to stop it).',
      ),
    );
  }
  return serialize(config.workspace, async () => {
    opts.signal?.throwIfAborted();
    const args = [opts.command];
    // The workspace is the bot's working directory, also for runs without a config.
    await ensureWorkspace(config);
    if (opts.online) await beginOnlineRun(config, opts.signal);
    if (!opts.noConfig) {
      const runConfig = await writeRunConfig(config, {
        headless: config.headless,
        ...(opts.adFiles ? { adFiles: opts.adFiles } : {}),
      });
      args.push('--workspace-mode=portable', `--config=${runConfig}`, '--lang=en');
    }
    args.push(...(opts.args ?? []));
    const secrets = await credentialValues(config);
    const bin = await resolveBotPath(config.botPath);
    let result: BotRawResult | undefined;
    try {
      result = await spawnBot(config, bin, args, opts, secrets);
      return result;
    } finally {
      if (opts.online)
        endOnlineRun(config, result?.exitCode ?? null, result ? `${result.stderr}\n${result.stdout}` : '');
    }
  });
}

function spawnBot(
  config: Config,
  bin: string,
  args: string[],
  opts: BotRunOptions,
  secrets: string[],
): Promise<BotRawResult> {
  return new Promise((resolve, reject) => {
    logger.debug({ bin, args }, 'starting kleinanzeigen-bot');
    const child = spawn(bin, args, {
      cwd: config.workspace,
      env: { ...process.env, NO_COLOR: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
      // No stdin: the bot must never wait for a key press inside the MCP server.
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let pending = '';
    let finished = false;
    const timeoutMs = opts.timeoutMs ?? config.botTimeoutMs;

    const kill = () => {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), KILL_GRACE_MS).unref();
    };
    let reason: 'timeout' | 'abort' | undefined;
    const timer = setTimeout(() => {
      reason = 'timeout';
      kill();
    }, timeoutMs);
    const onAbort = () => {
      reason = 'abort';
      kill();
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk;
      if (!opts.onLine) return;
      pending += chunk;
      const parts = pending.split(/\r?\n/);
      pending = parts.pop() ?? '';
      for (const p of parts) {
        const l = redact(stripAnsi(p).trim(), secrets);
        if (l) opts.onLine(l);
      }
    });

    const done = (fn: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    child.on('error', (err: NodeJS.ErrnoException) =>
      done(() => {
        if (err.code === 'ENOENT' || err.code === 'EACCES') {
          reject(
            new BotNotFoundError(`kleinanzeigen-bot was not found at "${config.botPath}". ${INSTALL_HINT}`),
          );
        } else reject(err);
      }),
    );
    child.on('close', (code) =>
      done(() => {
        if (reason === 'timeout') {
          reject(
            new UserFacingError(
              `kleinanzeigen-bot did not finish within ${Math.round(timeoutMs / 1000)} s and was stopped. ` +
                'Kleinanzeigen may be slow or waiting for a manual step; check the ads with kleinanzeigen_list_my_ads before retrying.',
            ),
          );
        } else if (reason === 'abort') {
          reject(new UserFacingError('The request was cancelled; kleinanzeigen-bot was stopped.'));
        } else {
          // Bot output reaches the model and the client; it must never carry the credentials.
          resolve({ exitCode: code, stdout: redact(stdout, secrets), stderr: redact(stderr, secrets) });
        }
      }),
    );
  });
}

/** Runs the bot and throws a BotFailedError (with a hint) unless it exits 0. */
export async function runBot(config: Config, opts: BotRunOptions): Promise<BotRunSummary & BotRawResult> {
  await requireCommand(config, opts.command);
  const raw = await runBotRaw(config, { ...opts, online: !OFFLINE_COMMANDS.has(opts.command) });
  const result = summarize(raw.exitCode, raw.stderr);
  if (raw.exitCode !== 0) {
    const hint = failureHint(`${raw.stderr}\n${raw.stdout}`, signInHint(config));
    const detail = result.errors.length
      ? result.errors.slice(-5).join('\n')
      : lines(raw.stderr).slice(-5).join('\n');
    throw new BotFailedError(
      `kleinanzeigen-bot ${opts.command} failed (exit code ${raw.exitCode}).\n${detail}${hint ? `\nHint: ${hint}` : ''}`,
      result,
    );
  }
  return { ...result, ...raw };
}
