import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { type Config, loadConfig } from '../../src/config.js';
import { createServer } from '../../src/server.js';

export const FAKE_BOT = fileURLToPath(new URL('./fake-bot.mjs', import.meta.url));
export const FIXTURES = fileURLToPath(new URL('../fixtures/', import.meta.url));

export const fixture = (name: string) => readFile(path.join(FIXTURES, name), 'utf8');

export interface TestEnv {
  dir: string;
  workspace: string;
  uploads: string;
  botLog: string;
  config: Config;
  calls(): Promise<{ args: string[]; cwd: string; username: string | null; config: string | null }[]>;
  cleanup(): Promise<void>;
}

/** A temp workspace, an upload folder and the fake bot. */
export async function testEnv(overrides: Record<string, string> = {}): Promise<TestEnv> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kmcp-'));
  const workspace = path.join(dir, 'ws');
  const uploads = path.join(dir, 'uploads');
  await mkdir(uploads);
  const botLog = path.join(dir, 'bot.log');
  process.env.FAKE_BOT_LOG = botLog;
  const config = loadConfig({
    KLEINANZEIGEN_WORKSPACE: workspace,
    KLEINANZEIGEN_BOT_PATH: FAKE_BOT,
    KLEINANZEIGEN_UPLOAD_DIRS: uploads,
    KLEINANZEIGEN_MIN_INTERVAL_MS: '0',
    KLEINANZEIGEN_BOT_MIN_INTERVAL_MS: '0',
    LOG_LEVEL: 'silent',
    ...overrides,
  });
  return {
    dir,
    workspace,
    uploads,
    botLog,
    config,
    async calls() {
      const text = await readFile(botLog, 'utf8').catch(() => '');
      return text
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    },
    async cleanup() {
      delete process.env.FAKE_BOT_MODE;
      delete process.env.FAKE_BOT_OLD;
      delete process.env.KLEINANZEIGEN_BOT_USERNAME;
      delete process.env.KLEINANZEIGEN_BOT_PASSWORD;
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** A fetch that answers kleinanzeigen.de requests from a handler and records the URLs. */
export function fakeSite(handler: (url: URL) => { status?: number; html: string; finalUrl?: string }) {
  const urls: string[] = [];
  const fn: typeof fetch = async (input) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    urls.push(url.href);
    const r = handler(url);
    const res = new Response(r.html, { status: r.status ?? 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(res, 'url', { value: r.finalUrl ?? url.href });
    return res;
  };
  return { fetch: fn, urls };
}

export interface HarnessOptions {
  config: Config;
  fetch?: typeof fetch;
  era?: 'modern' | 'legacy';
  elicitation?: (params: { message: string }) => {
    action: 'accept' | 'decline' | 'cancel';
    content?: unknown;
  };
}

/** Tests never reach kleinanzeigen.de: without a fakeSite every page request fails. */
const offline: typeof fetch = async () => {
  throw new Error('network access is disabled in tests');
};

/** Connects a real MCP client to the server over an in-memory stdio pipe. */
export async function connect(opts: HarnessOptions) {
  const factory = () => createServer({ config: opts.config, fetch: opts.fetch ?? offline });
  const client = new Client(
    { name: 'test-client', version: '0.0.0' },
    {
      capabilities: opts.elicitation ? { elicitation: { form: {} } } : {},
      ...(opts.era === 'legacy' ? {} : { versionNegotiation: { mode: { pin: '2026-07-28' } } }),
    },
  );
  if (opts.elicitation) {
    const answer = opts.elicitation;
    client.setRequestHandler(
      'elicitation/create',
      async (req) => answer(req.params as { message: string }) as never,
    );
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const handle = serveStdio(factory, { transport: serverSide as never });
  await client.connect(clientSide);
  // Like real clients, cache the tool list so every structuredContent is checked against its outputSchema.
  await client.listTools();
  return {
    client,
    async close() {
      await client.close();
      await handle.close();
    },
  };
}

export type Connected = Awaited<ReturnType<typeof connect>>;

export function text(result: { content?: unknown }): string {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
}

export interface FakeCard {
  id: string;
  title?: string;
  /** Price text as shown on the card, e.g. "250 € VB" or "Zu verschenken". */
  price: string;
  wanted?: boolean;
  posted?: string;
}

/** A synthetic search result page in the layout of fixtures/search-results.html. */
export function resultsPage(
  cards: FakeCard[],
  opts: { total: number; page?: number; next?: boolean },
): string {
  const page = opts.page ?? 1;
  const li = cards
    .map((c) => {
      const href = `/s-anzeige/test-${c.id}/${c.id}-217-1`;
      const tags = c.wanted ? '<div><p><span>Gesuch</span></p></div>' : '<div><p>Versand möglich</p></div>';
      return (
        `<li><article class="flex" data-adid="${c.id}" data-href="${href}"><div class="relative"></div>` +
        `<div class="z-raised"><div class="mb-xsmall"><div class="flex"><span>10115 Mitte</span><span>(2 km)</span></div>` +
        `<div><span>${c.posted ?? 'Heute, 10:00'}</span></div></div>` +
        `<div><h3><a href="${href}">${c.title ?? `Artikel ${c.id}`}</a></h3><p>Text</p><div><p>${c.price}</p></div></div>` +
        `${tags}</div></article></li>`
      );
    })
    .join('\n');
  const next = opts.next ? `<a href="/s-10115/seite:${page + 1}/x/k0">${page + 1}</a>` : '';
  return (
    `<!DOCTYPE html><html lang="de"><body><span>1 - 25 von ${opts.total} Ergebnissen</span>` +
    `<div id="srchrslt-adtable"><ul>${li}</ul></div><div>${next}</div></body></html>`
  );
}
