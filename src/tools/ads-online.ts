import path from 'node:path';
import { z } from 'zod';
import { parseListOutput, publishedIds } from '../bot/parse.js';
import { runBot } from '../bot/runner.js';
import { BotRunSummary, type LocalAd, OnlineAd, Slug } from '../bot/schemas.js';
import { findAdFile, listLocalAds, publishSettings, readAdYaml, readLocalAd } from '../bot/workspace.js';
import type { ListingDetail } from '../search/schemas.js';
import {
  ConfirmInput,
  DESTRUCTIVE,
  fail,
  guard,
  ok,
  PUBLIC_WRITE,
  progressReporter,
  READ_ONLY,
  requireConfirmation,
  type ToolDeps,
  UserFacingError,
  WRITE,
  WRITE_IDEMPOTENT,
} from './common.js';
import { fetchListing } from './search.js';

const AdNames = z
  .array(Slug)
  .min(1)
  .max(20)
  .describe('Names of local ads (see kleinanzeigen_list_local_ads).');
const OnlineIds = z
  .array(z.string().regex(/^\d{5,12}$/, 'Numeric Kleinanzeigen ad id.'))
  .min(1)
  .max(50)
  .describe('Ids of your online ads (see kleinanzeigen_list_my_ads).');

const RunResult = BotRunSummary.extend({
  ads: z
    .array(
      z.object({
        name: z.string(),
        title: z.string(),
        id: z.number().int().nullable(),
        url: z.string().optional(),
      }),
    )
    .optional(),
});

function priceText(ad: { price: number | null; price_type?: string | undefined }): string {
  if (ad.price_type === 'GIVE_AWAY') return 'zu verschenken';
  if (ad.price === null) return 'no price';
  return `${ad.price} €${ad.price_type === 'NEGOTIABLE' ? ' VB' : ''}`;
}

const squash = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function excerpt(text: string | undefined, max = 300): string {
  const t = squash(text);
  if (!t) return '(empty)';
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

interface PreparedAd {
  ad: LocalAd;
  yaml: Record<string, unknown>;
}

type Settings = Awaited<ReturnType<typeof publishSettings>>;

/**
 * What becomes public with an ad: price, shipping, where it is shown (and any street or phone
 * number), which photo files, and the start of the text. The user decides on this text.
 */
function adBlock({ ad, yaml }: PreparedAd, settings: Settings): string[] {
  const out = [`"${ad.title}" – ${priceText(ad)}`];
  const options = Array.isArray(yaml.shipping_options)
    ? yaml.shipping_options.filter((o) => typeof o === 'string')
    : [];
  if (ad.shipping_type === 'SHIPPING') {
    out.push(
      `Shipping: ${options.length ? options.join(', ') : 'yes'}${yaml.sell_directly === true ? ', "Direkt kaufen" on' : ''}`,
    );
  } else if (ad.shipping_type === 'PICKUP') {
    out.push('Pickup only');
  }
  const contact = { ...settings.contact, ...record(yaml.contact) };
  const place = [str(contact.zipcode), str(contact.location)].filter(Boolean).join(' ');
  out.push(
    `Location: ${place || 'not set (the bot will use your account default or fail)'}` +
      (str(contact.name) ? `, contact name "${str(contact.name)}"` : ''),
  );
  if (str(contact.street)) out.push(`Street address, shown publicly: ${str(contact.street)}`);
  if (str(contact.phone)) out.push(`Phone number, shown publicly: ${str(contact.phone)}`);
  out.push(
    ad.images.length
      ? `Photos (${ad.images.length}): ${ad.images.map((i) => path.basename(i)).join(', ')}`
      : 'Photos: none',
  );
  out.push(`Description: ${excerpt(ad.description)}`);
  return out;
}

/** Numbered blocks, one per ad, below a headline. */
function confirmText(headline: string, blocks: string[][]): string {
  return [
    headline,
    ...blocks.map((b, i) => [`${i + 1}. ${b[0]}`, ...b.slice(1).map((l) => `   ${l}`)].join('\n')),
  ].join('\n\n');
}

/** Differences between a local ad and its public version, as far as the listing page shows them. */
function changesAgainst(ad: LocalAd, online: ListingDetail): string[] {
  const changes: string[] = [];
  if (squash(online.title) !== squash(ad.title)) changes.push(`title "${online.title}" → "${ad.title}"`);
  const onlinePrice = online.price?.give_away
    ? 'zu verschenken'
    : online.price?.amount_eur != null
      ? `${online.price.amount_eur} €${online.price.negotiable ? ' VB' : ''}`
      : 'no price';
  if (onlinePrice !== priceText(ad)) changes.push(`price ${onlinePrice} → ${priceText(ad)}`);
  if (squash(online.description) !== squash(ad.description)) changes.push('description (new text below)');
  if (online.images.length !== ad.images.length)
    changes.push(`photos ${online.images.length} → ${ad.images.length}`);
  return changes;
}

/** "123 "Sofa grau"": the title from the workspace, else from the public listing page. */
async function labelIds(deps: ToolDeps, ids: string[]): Promise<string[]> {
  const local = await listLocalAds(deps.config).catch(() => [] as LocalAd[]);
  const labels: string[] = [];
  for (const id of ids) {
    const ad = local.find((x) => String(x.id) === id);
    if (ad) {
      labels.push(`${id} "${ad.title}" (${priceText(ad)})`);
      continue;
    }
    const online = await fetchListing(deps.site, id).catch(() => undefined);
    labels.push(
      online
        ? `${id} "${online.title}" (${online.price?.text ?? 'no price'}, from the public listing page)`
        : `${id} (title unknown: not in the workspace and no public listing page)`,
    );
  }
  return labels;
}

async function loadAds(deps: ToolDeps, names: string[]) {
  const ads = await Promise.all(names.map((n) => readLocalAd(deps.config, n)));
  const files = await Promise.all(names.map((n) => findAdFile(deps.config, n)));
  return { ads, files };
}

async function prepare(ads: LocalAd[]): Promise<PreparedAd[]> {
  return Promise.all(ads.map(async (ad) => ({ ad, yaml: await readAdYaml(ad.file) })));
}

/**
 * Exactly the fields of BotRunSummary: the output schemas allow no extra properties, so the raw run
 * data (exitCode, stdout, stderr) must not leak into structuredContent.
 */
function summaryOnly(r: BotRunSummary): BotRunSummary {
  return {
    ok: r.ok,
    exit_code: r.exit_code,
    ...(r.summary ? { summary: r.summary } : {}),
    errors: r.errors,
    log_tail: r.log_tail,
  };
}

export function registerOnlineReadTools(deps: ToolDeps) {
  const { server, config, site } = deps;

  server.registerTool(
    'kleinanzeigen_list_my_ads',
    {
      title: 'List my online ads',
      description:
        'Signs in (via kleinanzeigen-bot) and lists the ads currently in your Kleinanzeigen account with id, title, status and expiry date.',
      inputSchema: z.object({}),
      outputSchema: z.object({ ads: z.array(OnlineAd) }),
      annotations: READ_ONLY,
    },
    guard('kleinanzeigen_list_my_ads', async (_a, ctx) => {
      const r = await runBot(config, {
        command: 'list',
        signal: ctx.mcpReq.signal,
        ...(progressReporter(ctx) ? { onLine: progressReporter(ctx) } : {}),
      });
      return ok({ ads: parseListOutput(r.stdout, site.baseUrl) });
    }),
  );

  server.registerTool(
    'kleinanzeigen_get_category_fields',
    {
      title: 'Get the form fields of a category',
      description:
        'Opens the Kleinanzeigen ad form for a category (signed in, nothing is submitted) and returns its fields, ' +
        'including the special_attributes keys and allowed values (e.g. condition). Use it before creating an ad in an unfamiliar category.',
      inputSchema: z.object({
        category: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('Id path like "161/278" or a name like "Elektronik > Notebooks".'),
      }),
      outputSchema: z.object({ category: z.string(), fields: z.array(z.unknown()) }),
      annotations: READ_ONLY,
    },
    guard('kleinanzeigen_get_category_fields', async (a, ctx) => {
      const r = await runBot(config, {
        command: 'fields',
        args: [`--category=${a.category}`],
        signal: ctx.mcpReq.signal,
        timeoutMs: 5 * 60_000,
      });
      const start = r.stdout.indexOf('[');
      const end = r.stdout.lastIndexOf(']');
      let fields: unknown;
      try {
        fields = start >= 0 && end > start ? JSON.parse(r.stdout.slice(start, end + 1)) : undefined;
      } catch {
        fields = undefined;
      }
      if (!Array.isArray(fields))
        throw new UserFacingError('kleinanzeigen-bot did not return the field list.');
      return ok({ category: a.category, fields });
    }),
  );
}

export function registerOnlineWriteTools(deps: ToolDeps) {
  const { server, config, site } = deps;
  const urlFor = (id: number | null) => (id ? `${site.baseUrl}/s-anzeige/${id}` : undefined);

  async function adsAfterRun(names: string[]) {
    return Promise.all(
      names.map(async (name) => {
        const ad = await readLocalAd(config, name);
        const url = urlFor(ad.id);
        return { name, title: ad.title, id: ad.id, ...(url ? { url } : {}) };
      }),
    );
  }

  server.registerTool(
    'kleinanzeigen_publish_ads',
    {
      title: 'Publish ads',
      description:
        'Publishes local ads on Kleinanzeigen so everybody can see them. New ads get an id, which is written back into the ad file. ' +
        'republish: true re-posts ads that are already online (new id, the old ad is deleted) to push them up. ' +
        'To change an online ad in place use kleinanzeigen_update_online_ads. This can take a few minutes.',
      inputSchema: z.object({
        ads: AdNames,
        republish: z.boolean().default(false),
        ...ConfirmInput,
      }),
      outputSchema: RunResult,
      annotations: PUBLIC_WRITE,
    },
    guard('kleinanzeigen_publish_ads', async (a, ctx) => {
      const { ads, files } = await loadAds(deps, a.ads);
      const inactive = ads.filter((ad) => !ad.active);
      if (inactive.length) {
        return fail(
          `These ads are set to active: false and would be skipped: ${inactive.map((x) => x.slug).join(', ')}`,
        );
      }
      if (!a.republish) {
        const online = ads.filter((ad) => ad.id !== null);
        if (online.length) {
          return fail(
            `Already online: ${online.map((x) => `${x.slug} (id ${x.id})`).join(', ')}. ` +
              'Use kleinanzeigen_update_online_ads to change them, or republish: true to re-post them.',
          );
        }
      }
      const c = await requireConfirmation(
        deps,
        ctx,
        async () => {
          const settings = await publishSettings(config);
          const blocks = (await prepare(ads)).map((p) => {
            const block = adBlock(p, settings);
            if (a.republish && p.ad.id !== null) {
              block.push(
                settings.deleteOldAds === 'NEVER'
                  ? `The current online ad ${p.ad.id} stays online (publishing.delete_old_ads: NEVER), so it will appear twice.`
                  : `The current online ad ${p.ad.id} is deleted; its views and watchers are lost.`,
              );
            }
            return block;
          });
          return confirmText(
            a.republish
              ? 'Re-post these ads on Kleinanzeigen (public, as new ads)?'
              : 'Publish these ads on Kleinanzeigen (public, visible to everybody)?',
            blocks,
          );
        },
        a.confirm,
      );
      if (!c.proceed) return c.result;
      const onLine = progressReporter(ctx);
      const r = await runBot(config, {
        command: 'publish',
        args: [a.republish ? '--ads=all' : '--ads=new'],
        adFiles: files,
        signal: ctx.mcpReq.signal,
        ...(onLine ? { onLine } : {}),
      });
      const result = { ...summaryOnly(r), ads: await adsAfterRun(a.ads) };
      if (publishedIds(r.stderr).length === 0 && !result.ads.some((x) => x.id)) {
        return fail(
          `kleinanzeigen-bot finished, but no ad was published.\n${r.log_tail.slice(-8).join('\n')}`,
        );
      }
      return ok(result);
    }),
  );

  server.registerTool(
    'kleinanzeigen_save_drafts',
    {
      title: 'Save ads as drafts',
      description:
        'Saves new local ads as private drafts in your Kleinanzeigen account (not public). Each call creates a new draft; the ad file is not changed.',
      inputSchema: z.object({ ads: AdNames }),
      outputSchema: RunResult,
      annotations: WRITE,
    },
    guard('kleinanzeigen_save_drafts', async (a, ctx) => {
      const { ads, files } = await loadAds(deps, a.ads);
      const online = ads.filter((ad) => ad.id !== null);
      if (online.length)
        return fail(`Drafts are only for new ads; already online: ${online.map((x) => x.slug).join(', ')}`);
      const onLine = progressReporter(ctx);
      const r = await runBot(config, {
        command: 'draft',
        args: ['--ads=new'],
        adFiles: files,
        signal: ctx.mcpReq.signal,
        ...(onLine ? { onLine } : {}),
      });
      return ok(summaryOnly(r));
    }),
  );

  server.registerTool(
    'kleinanzeigen_update_online_ads',
    {
      title: 'Update online ads',
      description:
        'Applies the current content of local ad files to the matching ads on Kleinanzeigen, in place (id, age and watchers stay).',
      inputSchema: z.object({ ads: AdNames, ...ConfirmInput }),
      outputSchema: RunResult,
      annotations: DESTRUCTIVE,
    },
    guard('kleinanzeigen_update_online_ads', async (a, ctx) => {
      const { ads, files } = await loadAds(deps, a.ads);
      const local = ads.filter((ad) => ad.id === null);
      if (local.length) {
        return fail(
          `Not online yet: ${local.map((x) => x.slug).join(', ')}. Use kleinanzeigen_publish_ads for them.`,
        );
      }
      const c = await requireConfirmation(
        deps,
        ctx,
        async () => {
          const settings = await publishSettings(config);
          const blocks: string[][] = [];
          for (const p of await prepare(ads)) {
            const block = adBlock(p, settings);
            block[0] = `${block[0]} (id ${p.ad.id})`;
            const online = await fetchListing(site, String(p.ad.id)).catch(() => undefined);
            const changes = online ? changesAgainst(p.ad, online) : undefined;
            block.splice(
              1,
              0,
              !changes
                ? 'Changes: unknown (the public listing page could not be loaded to compare)'
                : changes.length
                  ? `Changes: ${changes.join('; ')}`
                  : 'Changes: none in title, price, description or photo count (other fields may still change)',
            );
            blocks.push(block);
          }
          return confirmText('Overwrite these public ads on Kleinanzeigen with the local version?', blocks);
        },
        a.confirm,
      );
      if (!c.proceed) return c.result;
      const onLine = progressReporter(ctx);
      const r = await runBot(config, {
        command: 'update',
        args: ['--ads=all'],
        adFiles: files,
        signal: ctx.mcpReq.signal,
        ...(onLine ? { onLine } : {}),
      });
      return ok({ ...summaryOnly(r), ads: await adsAfterRun(a.ads) });
    }),
  );

  server.registerTool(
    'kleinanzeigen_set_ads_reserved',
    {
      title: 'Reserve or reactivate ads',
      description:
        'reserved: true marks ads as reserved (hidden from search, id/views/watchers kept); reserved: false makes them active again.',
      inputSchema: z.object({ ids: OnlineIds, reserved: z.boolean(), ...ConfirmInput }),
      outputSchema: BotRunSummary,
      annotations: WRITE_IDEMPOTENT,
    },
    guard('kleinanzeigen_set_ads_reserved', async (a, ctx) => {
      const c = await requireConfirmation(
        deps,
        ctx,
        async () =>
          `${
            a.reserved
              ? 'Mark these ads as reserved on Kleinanzeigen (they disappear from search results):'
              : 'Make these ads active again on Kleinanzeigen (public, back in search results):'
          }\n- ${(await labelIds(deps, a.ids)).join('\n- ')}`,
        a.confirm,
      );
      if (!c.proceed) return c.result;
      const r = await runBot(config, {
        command: a.reserved ? 'reserve' : 'activate',
        args: [`--ads=${a.ids.join(',')}`],
        signal: ctx.mcpReq.signal,
      });
      return ok(summaryOnly(r));
    }),
  );

  server.registerTool(
    'kleinanzeigen_extend_ads',
    {
      title: 'Extend ads',
      description:
        'Extends ads that expire within the next 8 days (free, does not count as a new ad). Ads outside that window are skipped.',
      inputSchema: z.object({ ids: OnlineIds.optional().describe('Default: all ads in the 8-day window.') }),
      outputSchema: BotRunSummary,
      annotations: WRITE_IDEMPOTENT,
    },
    guard('kleinanzeigen_extend_ads', async (a, ctx) => {
      const r = await runBot(config, {
        command: 'extend',
        args: [`--ads=${a.ids ? a.ids.join(',') : 'all'}`],
        signal: ctx.mcpReq.signal,
      });
      return ok(summaryOnly(r));
    }),
  );

  server.registerTool(
    'kleinanzeigen_delete_online_ads',
    {
      title: 'Delete online ads',
      description:
        'Deletes ads from your Kleinanzeigen account. This cannot be undone. The local ad files are kept, so the ads can be published again later.',
      inputSchema: z.object({ ids: OnlineIds, ...ConfirmInput }),
      outputSchema: BotRunSummary,
      annotations: DESTRUCTIVE,
    },
    guard('kleinanzeigen_delete_online_ads', async (a, ctx) => {
      const c = await requireConfirmation(
        deps,
        ctx,
        async () =>
          `Permanently delete these ads from your Kleinanzeigen account? This cannot be undone; views, watchers and messages are lost.\n- ${(
            await labelIds(deps, a.ids)
          ).join('\n- ')}`,
        a.confirm,
      );
      if (!c.proceed) return c.result;
      const r = await runBot(config, {
        command: 'delete',
        args: [`--ads=${a.ids.join(',')}`],
        signal: ctx.mcpReq.signal,
      });
      return ok(summaryOnly(r));
    }),
  );

  server.registerTool(
    'kleinanzeigen_import_online_ads',
    {
      title: 'Import online ads',
      description:
        'Downloads ads from your Kleinanzeigen account (text and images) into the workspace, so they can be changed, republished or extended here. ' +
        'Default: only ads that are not in the workspace yet.',
      inputSchema: z.object({ ids: OnlineIds.optional(), include_drafts: z.boolean().default(false) }),
      outputSchema: BotRunSummary,
      annotations: { ...WRITE_IDEMPOTENT, openWorldHint: true },
    },
    guard('kleinanzeigen_import_online_ads', async (a, ctx) => {
      const selector = a.ids ? a.ids.join(',') : a.include_drafts ? 'new,drafts' : 'new';
      const onLine = progressReporter(ctx);
      const r = await runBot(config, {
        command: 'download',
        args: [`--ads=${selector}`],
        signal: ctx.mcpReq.signal,
        ...(onLine ? { onLine } : {}),
      });
      return ok(summaryOnly(r));
    }),
  );
}
