import { spawn } from 'node:child_process';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import { UserFacingError } from '../util/errors.js';
import { requireCommand } from './capabilities.js';
import { failureHint, lines, stripAnsi, summarize } from './parse.js';
import type { BotRunSummary } from './schemas.js';
import { ensureWorkspace, writeRunConfig } from './workspace.js';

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
}

export interface BotRawResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** One bot run at a time per workspace: runs share the browser profile and the ad files. */
const queues = new Map<string, Promise<unknown>>();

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
  return serialize(config.workspace, async () => {
    opts.signal?.throwIfAborted();
    const args = [opts.command];
    // The workspace is the bot's working directory, also for runs without a config.
    await ensureWorkspace(config);
    if (!opts.noConfig) {
      const runConfig = await writeRunConfig(config, {
        headless: config.headless,
        ...(opts.adFiles ? { adFiles: opts.adFiles } : {}),
      });
      args.push('--workspace-mode=portable', `--config=${runConfig}`, '--lang=en');
    }
    args.push(...(opts.args ?? []));
    return spawnBot(config, args, opts);
  });
}

function spawnBot(config: Config, args: string[], opts: BotRunOptions): Promise<BotRawResult> {
  return new Promise((resolve, reject) => {
    logger.debug({ bin: config.botPath, args }, 'starting kleinanzeigen-bot');
    const child = spawn(config.botPath, args, {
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
        const l = stripAnsi(p).trim();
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
          resolve({ exitCode: code, stdout, stderr });
        }
      }),
    );
  });
}

/** Runs the bot and throws a BotFailedError (with a hint) unless it exits 0. */
export async function runBot(config: Config, opts: BotRunOptions): Promise<BotRunSummary & BotRawResult> {
  await requireCommand(config, opts.command);
  const raw = await runBotRaw(config, opts);
  const result = summarize(raw.exitCode, raw.stderr);
  if (raw.exitCode !== 0) {
    const hint = failureHint(`${raw.stderr}\n${raw.stdout}`);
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
