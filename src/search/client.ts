import { UserFacingError } from '../util/errors.js';

export interface SiteClientOptions {
  baseUrl: string;
  timeoutMs: number;
  minIntervalMs: number;
  userAgent: string;
  fetch?: typeof fetch;
}

export interface FetchedPage {
  /** Final URL after redirects (the search form redirects to a canonical result URL). */
  url: string;
  status: number;
  html: string;
}

/** Shared across server instances: the pause protects kleinanzeigen.de, not a single connection. */
let nextSlot = 0;

/**
 * A polite HTTP client for public kleinanzeigen.de pages: honest User-Agent, timeout, and a
 * minimum interval between requests. It never sends cookies or credentials.
 */
export class SiteClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: SiteClientOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
  }

  get baseUrl() {
    return this.opts.baseUrl;
  }

  private async throttle(signal?: AbortSignal) {
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + this.opts.minIntervalMs;
    if (wait > 0) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, wait);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            reject(signal.reason);
          },
          { once: true },
        );
      });
    }
  }

  async get(pathOrUrl: string, signal?: AbortSignal): Promise<FetchedPage> {
    const url = new URL(pathOrUrl, this.opts.baseUrl);
    if (url.origin !== new URL(this.opts.baseUrl).origin) {
      throw new UserFacingError(`Only ${this.opts.baseUrl} URLs are supported: ${pathOrUrl}`);
    }
    await this.throttle(signal);
    const timeout = AbortSignal.timeout(this.opts.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: {
          'user-agent': this.opts.userAgent,
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'de-DE,de;q=0.9',
        },
        redirect: 'follow',
        signal: combined,
      });
    } catch (err) {
      if (timeout.aborted) {
        throw new UserFacingError(`kleinanzeigen.de did not answer within ${this.opts.timeoutMs} ms.`);
      }
      throw err;
    }
    const html = await res.text();
    if (isBotWall(res.status, html)) {
      throw new UserFacingError(
        `kleinanzeigen.de's bot protection blocked the request (${res.status}). ` +
          'Wait a few minutes before searching again, and search less often.',
      );
    }
    return { url: res.url || url.href, status: res.status, html };
  }
}

/** Akamai/Cloudflare style challenge or rate-limit pages instead of real content. */
export function isBotWall(status: number, html: string): boolean {
  if (status === 429) return true;
  if (status === 403 || status === 503) {
    return /captcha|access denied|zugriff verweigert|bot|challenge/i.test(html.slice(0, 20_000));
  }
  return /<title>\s*(?:Access Denied|Just a moment\.\.\.|Zugriff verweigert)\s*<\/title>/i.test(html);
}
