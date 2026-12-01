/**
 * The interactive sign-in behind kleinanzeigen_login, for users without a terminal (or without
 * Node.js there, as with the Claude Desktop extension).
 *
 * kleinanzeigen-bot `login` opens a visible browser and fills in the credentials. When Kleinanzeigen
 * asks for a code or a CAPTCHA, the bot prints "Press ENTER when done..." and waits on stdin. The
 * user does that step in the browser window, which can take minutes, so one sign-in spans several
 * tool calls: the bot keeps running here between them, holds the workspace's run lock, and gets its
 * ENTER when the user confirms (dialog, or a second call with done: true).
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import path from 'node:path';
import type { Config } from '../config.js';
import { logger } from '../logger.js';
import { UserFacingError } from '../util/errors.js';
import { classifyFailure, redact, stripAnsi } from './parse.js';
import {
  acquireWorkspace,
  BotNotFoundError,
  beginOnlineRun,
  endOnlineRun,
  INSTALL_HINT,
  resolveBotPath,
  setSignInRunning,
} from './runner.js';
import {
  credentialValues,
  ensureWorkspace,
  markLogin,
  missingCredentials,
  readConfigDoc,
  writeRunConfig,
} from './workspace.js';

/** How long one sign-in may take in total, the user's steps in the browser included. */
export const LOGIN_TIMEOUT_MS = 15 * 60_000;
/** How long one tool call waits for the bot before it reports "running" (clients time out calls). */
export const LOGIN_CALL_WAIT_MS = 40_000;
/** What kleinanzeigen-bot prints when it waits for the user (Python input() prompts, no newline). */
const PROMPT = /Press ENTER|Press a key|press any key/i;
const BOT_LOG_FILE = 'kleinanzeigen-bot.log';
const MAX_LINES = 200;

export type LoginOutcome =
  | { status: 'signed_in'; log_tail: string[] }
  | { status: 'waiting_for_user'; prompt: number; log_tail: string[] }
  | { status: 'running'; log_tail: string[] }
  | { status: 'cancelled'; log_tail: string[] };

interface Session {
  child: ChildProcessWithoutNullStreams;
  secrets: string[];
  lines: string[];
  /** The current unfinished line, e.g. a prompt waiting for ENTER. */
  partial: string;
  /** Output since the last ENTER, to spot a prompt that has no newline yet. */
  tail: string;
  /** Counts the prompts; the number tells the answers to two prompts apart. */
  prompt: number;
  waiting: boolean;
  exit?: { code: number | null; reason?: 'timeout' | 'cancelled' };
  output: string;
  wake: Set<() => void>;
  timer: NodeJS.Timeout;
}

const sessions = new Map<string, Session>();
const starting = new Map<string, Promise<Session>>();
/** Closes the bots' browser windows when the server exits. */
let exitHook = false;

/** The prompt a running sign-in waits on, if any. */
export function pendingPrompt(config: Config): number | undefined {
  const s = sessions.get(config.workspace);
  return s?.waiting && !s.exit ? s.prompt : undefined;
}

export interface LoginOptions {
  /** The user finished the step in the browser window: send the bot its ENTER. */
  done?: boolean;
  /** Stop the sign-in and close the browser. */
  cancel?: boolean;
  signal?: AbortSignal;
}

/** Starts a sign-in, or continues the one that is running, and reports where it stands. */
export async function login(config: Config, opts: LoginOptions = {}): Promise<LoginOutcome> {
  let s = sessions.get(config.workspace);
  if (opts.cancel) {
    if (!s) return { status: 'cancelled', log_tail: [] };
    if (!s.exit) {
      s.exit = { code: null, reason: 'cancelled' };
      stop(s.child);
    }
    return report(config, s);
  }
  if (!s) {
    // Two calls at once start one bot, not two in a row.
    const pending = starting.get(config.workspace) ?? start(config, opts.signal);
    starting.set(config.workspace, pending);
    try {
      s = await pending;
    } finally {
      starting.delete(config.workspace);
    }
  } else if (opts.done && s.waiting && !s.exit) {
    s.child.stdin.write('\n');
    s.waiting = false;
    s.tail = '';
  }
  await settle(s, LOGIN_CALL_WAIT_MS, opts.signal);
  return report(config, s);
}

async function start(config: Config, signal?: AbortSignal): Promise<Session> {
  const ws = await ensureWorkspace(config);
  const missing = missingCredentials(await readConfigDoc(config));
  if (missing.length) {
    throw new UserFacingError(
      `${ws.configFile} reads the credentials from ${missing.map((m) => m.variable).join(' and ')}, which this server does not have. ` +
        'The user sets the Kleinanzeigen e-mail and password in the MCP server configuration (in Claude Desktop: the settings of the ' +
        'Kleinanzeigen extension) and restarts it. Never ask for the password in chat.',
    );
  }
  const release = await acquireWorkspace(config);
  try {
    // A sign-in after a CAPTCHA is what lifts the pause, but an IP block still stops it.
    await beginOnlineRun(config, signal, true);
    const runConfig = await writeRunConfig(config, { headless: false });
    const bin = await resolveBotPath(config.botPath);
    const secrets = await credentialValues(config);
    const child = spawn(bin, ['login', '--workspace-mode=portable', `--config=${runConfig}`, '--lang=en'], {
      cwd: ws.dir,
      env: { ...process.env, NO_COLOR: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', (err: NodeJS.ErrnoException) =>
        reject(
          err.code === 'ENOENT' || err.code === 'EACCES'
            ? new BotNotFoundError(`kleinanzeigen-bot was not found at "${config.botPath}". ${INSTALL_HINT}`)
            : err,
        ),
      );
    });
    logger.debug({ bin }, 'started kleinanzeigen-bot login');
    const s: Session = {
      child,
      secrets,
      lines: [],
      partial: '',
      tail: '',
      prompt: 0,
      waiting: false,
      output: '',
      wake: new Set(),
      timer: setTimeout(() => {
        if (s.exit) return;
        s.exit = { code: null, reason: 'timeout' };
        stop(child);
      }, LOGIN_TIMEOUT_MS),
    };
    s.timer.unref();
    if (!exitHook) {
      exitHook = true;
      process.once('exit', stopAllLogins);
    }
    sessions.set(config.workspace, s);
    setSignInRunning(config, true);

    const onData = (chunk: string) => {
      if (s.output.length < 1024 * 1024) s.output += chunk;
      const parts = (s.partial + chunk).split(/\r?\n/);
      s.partial = parts.pop() ?? '';
      for (const p of parts) {
        const l = redact(stripAnsi(p).trim(), secrets);
        if (l) s.lines.push(l);
      }
      if (s.lines.length > MAX_LINES) s.lines.splice(0, s.lines.length - MAX_LINES);
      s.tail = (s.tail + stripAnsi(chunk)).slice(-500);
      if (!s.waiting && PROMPT.test(s.tail)) {
        s.waiting = true;
        s.prompt += 1;
      }
      notify(s);
    };
    child.stdout.setEncoding('utf8').on('data', onData);
    child.stderr.setEncoding('utf8').on('data', onData);
    // The bot may exit while nobody writes; a closed stdin must not crash the server.
    child.stdin.on('error', () => undefined);
    child.on('close', (code) => {
      clearTimeout(s.timer);
      s.exit ??= { code };
      // Lifts a sign-in pause even if nobody asks for the result.
      if (s.exit.code === 0 && !s.exit.reason) void markLogin(config).catch(() => undefined);
      setSignInRunning(config, false);
      endOnlineRun(config, s.exit.reason ? 1 : code, s.output);
      release();
      notify(s);
    });
    return s;
  } catch (err) {
    setSignInRunning(config, false);
    release();
    throw err;
  }
}

function notify(s: Session): void {
  for (const fn of s.wake) fn();
}

/** Waits until the bot asks for the user, exits, or `ms` pass. */
function settle(s: Session, ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (!s.exit && !s.waiting && !signal?.aborted) return;
      finish();
    };
    const finish = () => {
      clearTimeout(timer);
      s.wake.delete(check);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    s.wake.add(check);
    signal?.addEventListener('abort', finish, { once: true });
    check();
  });
}

function stop(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 5_000).unref();
}

/** Turns the session into an outcome. A finished session is reported once and then forgotten. */
async function report(config: Config, s: Session): Promise<LoginOutcome> {
  const current = redact(stripAnsi(s.partial).trim(), s.secrets);
  const log_tail = [...s.lines, ...(current ? [current] : [])].slice(-15);
  if (!s.exit) {
    return s.waiting
      ? { status: 'waiting_for_user', prompt: s.prompt, log_tail }
      : { status: 'running', log_tail };
  }
  // 'close' fires after 'exit'; wait for it so the lock and the flag are released before reporting.
  if (s.child.exitCode === null && s.child.signalCode === null) {
    await new Promise((r) => s.child.once('close', r));
  }
  if (sessions.get(config.workspace) === s) sessions.delete(config.workspace);
  if (s.exit.reason === 'cancelled') return { status: 'cancelled', log_tail };
  if (s.exit.reason === 'timeout') {
    throw new UserFacingError(
      `The sign-in did not finish within ${LOGIN_TIMEOUT_MS / 60_000} minutes; kleinanzeigen-bot and its browser window were closed. ` +
        'Call kleinanzeigen_login again when the user is ready.',
    );
  }
  if (s.exit.code === 0) {
    await markLogin(config);
    return { status: 'signed_in', log_tail };
  }
  const failure = classifyFailure(s.output, '');
  const hint =
    failure && (failure.kind === 'ip_blocked' || failure.kind === 'credentials')
      ? failure.hint
      : `Details are in ${path.join(config.workspace, BOT_LOG_FILE)}. If the browser window was closed too early, call kleinanzeigen_login again.`;
  throw new UserFacingError(
    `kleinanzeigen-bot login failed (exit code ${s.exit.code}).\n${log_tail.slice(-5).join('\n')}\nHint: ${hint}`,
  );
}

/** Stops every running sign-in (tests, server shutdown). */
export function stopAllLogins(): void {
  for (const s of sessions.values()) {
    if (!s.exit) {
      s.exit = { code: null, reason: 'cancelled' };
      stop(s.child);
    }
  }
  sessions.clear();
}
