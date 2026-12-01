import { loginStep } from '../config.js';
import type { BotRunSummary, OnlineAd } from './schemas.js';

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences start with ESC
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(s: string): string {
  return s.replace(ANSI, '');
}

export function lines(s: string): string[] {
  return stripAnsi(s)
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== '');
}

/**
 * `list` prints blocks like
 *   ID: 123
 *     title: Sofa
 *     status: active
 *     expires: 2026-12-31
 * separated by blank lines, or "No online ads found.".
 */
export function parseListOutput(stdout: string, baseUrl: string): OnlineAd[] {
  const ads: OnlineAd[] = [];
  let current: Partial<OnlineAd> | undefined;
  const flush = () => {
    if (current?.id) {
      ads.push({
        id: current.id,
        title: current.title ?? '',
        status: current.status ?? '-',
        ...(current.expires && current.expires !== '-' ? { expires: current.expires } : {}),
        url: `${baseUrl}/s-anzeige/${current.id}`,
      });
    }
    current = undefined;
  };
  for (const line of lines(stdout)) {
    const id = line.match(/^ID:\s*(\d+)\s*$/);
    if (id) {
      flush();
      current = { id: id[1] };
      continue;
    }
    const kv = line.match(/^\s+(title|status|expires):\s*(.*)$/);
    if (kv && current) {
      const key = kv[1] as 'title' | 'status' | 'expires';
      current[key] = (kv[2] ?? '').trim();
    }
  }
  flush();
  return ads;
}

/**
 * `status` prints one block per ad file:
 *   ads/sofa/ad_sofa.yaml
 *     title: Sofa
 *     id: -
 *     status: draft
 * and a "Summary: …" line.
 */
export function parseStatusOutput(stdout: string): Map<string, string> {
  const byFile = new Map<string, string>();
  let file: string | undefined;
  for (const line of lines(stdout)) {
    if (/^\S/.test(line) && /\.(ya?ml|json)$/.test(line.trim())) {
      file = line.trim();
      continue;
    }
    const st = line.match(/^\s+status:\s*(.+)$/);
    if (st?.[1] && file) byFile.set(file, st[1].trim());
  }
  return byFile;
}

/** Ids from " -> SUCCESS: ad published with ID 123" (and the "updated" variant). */
export function publishedIds(stderr: string): string[] {
  return [...stripAnsi(stderr).matchAll(/SUCCESS: ad (?:published|updated) with ID (\d+)/g)].map(
    (m) => m[1] as string,
  );
}

const LEVEL = /^\[(DEBUG|INFO|WARNING|ERROR|CRITICAL)\]\s?/;

/**
 * The bot logs to stderr; stdout carries only the ASCII banner and command output (list, status,
 * fields), so the summary is built from stderr alone.
 */
export function summarize(exitCode: number | null, stderr: string): BotRunSummary {
  const all = lines(stderr);
  const summary = [...all].reverse().find((l) => /DONE:/.test(l));
  const errors = all
    .filter((l) => /^\[(WARNING|ERROR|CRITICAL)\]/.test(l) || /Traceback|Error:/.test(l))
    .map((l) => l.replace(LEVEL, '').trim())
    .slice(-20);
  return {
    ok: exitCode === 0,
    exit_code: exitCode,
    ...(summary ? { summary: summary.replace(LEVEL, '').trim() } : {}),
    errors,
    log_tail: all.filter((l) => !/^#+$/.test(l.replace(LEVEL, '').trim())).slice(-25),
  };
}

/**
 * What went wrong in a failed run. `ip_blocked` and `signin` make the server pause account runs
 * (see runner.ts), because retrying right away makes Kleinanzeigen's blocks worse.
 */
export type FailureKind = 'ip_blocked' | 'signin' | 'credentials' | 'category' | 'form';

/**
 * Turns known failure patterns into a kind and a next step for the user. `login` is how the user
 * signs in once (see loginStep), with this server's bot path and workspace.
 */
export function classifyFailure(
  output: string,
  login: string = loginStep(),
): { kind: FailureKind; hint: string } | undefined {
  const o = stripAnsi(output);
  if (/IP_RANGE_BLOCKED|IP-Bereich vorübergehend gesperrt/i.test(o)) {
    return {
      kind: 'ip_blocked',
      hint: 'Kleinanzeigen temporarily blocked sign-ins from this IP range. Wait several hours before trying again; retrying right away makes it worse.',
    };
  }
  if (/captcha/i.test(o)) {
    return {
      kind: 'signin',
      hint: `Kleinanzeigen showed a CAPTCHA. Ask the user to sign in once: the user ${login} and solves the CAPTCHA in the browser window. Then retry.`,
    };
  }
  if (/Press ENTER|Press a key|EOFError|interactive terminal|SMS|verification/i.test(o)) {
    return {
      kind: 'signin',
      hint: `Kleinanzeigen needs a manual step (SMS or e-mail code, or a challenge). Ask the user to sign in once: the user ${login} and finishes the sign-in in the browser window. Then retry.`,
    };
  }
  if (/\$\{KLEINANZEIGEN_BOT_(USERNAME|PASSWORD)\}|login\.(username|password)/.test(o)) {
    return {
      kind: 'credentials',
      hint: 'The bot has no Kleinanzeigen credentials. Set KLEINANZEIGEN_BOT_USERNAME and KLEINANZEIGEN_BOT_PASSWORD in the MCP server configuration (or in config.yaml), then retry.',
    };
  }
  if (/Login could not be confirmed|Auth0|password step|Logging in\.\.\.[\s\S]*Error/i.test(o)) {
    return {
      kind: 'signin',
      hint: `Signing in to Kleinanzeigen failed. Check the credentials, or ask the user to sign in once: the user ${login}. Then retry.`,
    };
  }
  const more = o.match(/asks for one more selection under '([^']+)'[^:]*:\s*([^\n]+)/);
  if (more) {
    return {
      kind: 'category',
      hint: `The category "${more[1]}" is not specific enough. Use one of these sub-paths: ${(more[2] ?? '')
        .split(',')
        .map((v) => `${more[1]}/${v.trim()}`)
        .join(', ')} (kleinanzeigen_update_ad, then retry).`,
    };
  }
  if (/Form rejected|Category resolution failed|CategoryResolutionError/i.test(o)) {
    return {
      kind: 'form',
      hint: 'Kleinanzeigen rejected the ad data. Fix the fields named in the errors (often category or special_attributes; see kleinanzeigen_get_category_fields) and retry.',
    };
  }
  return undefined;
}

/** Turns known failure patterns into a next step for the user. */
export function failureHint(output: string, login?: string): string | undefined {
  return classifyFailure(output, login)?.hint;
}

/** Replaces every occurrence of the given secrets (and the lowercase form) with [redacted]. */
export function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    for (const v of new Set([s, s.toLowerCase()])) out = out.split(v).join('[redacted]');
  }
  return out;
}
