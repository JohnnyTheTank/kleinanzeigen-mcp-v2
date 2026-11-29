import { z } from 'zod';
import { parseListOutput, publishedIds } from '../bot/parse.js';
import { runBot } from '../bot/runner.js';
import { BotRunSummary, type LocalAd, OnlineAd, Slug } from '../bot/schemas.js';
import { findAdFile, listLocalAds, readLocalAd } from '../bot/workspace.js';
import {
  ConfirmInput,
  DESTRUCTIVE,
  fail,
  guard,
  ok,
  progressReporter,
  READ_ONLY,
  requireConfirmation,
  type ToolDeps,
  UserFacingError,
  WRITE,
  WRITE_IDEMPOTENT,
} from './common.js';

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

function describeAd(ad: LocalAd): string {
  const price =
    ad.price_type === 'GIVE_AWAY' ? 'zu verschenken' : ad.price !== null ? `${ad.price} €` : 'no price';
  return `"${ad.title}" (${price}${ad.price_type === 'NEGOTIABLE' ? ' VB' : ''}, ${ad.images.length} images)`;
}

async function loadAds(deps: ToolDeps, names: string[]) {
  const ads = await Promise.all(names.map((n) => readLocalAd(deps.config, n)));
  const files = await Promise.all(names.map((n) => findAdFile(deps.config, n)));
  return { ads, files };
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
      annotations: WRITE,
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
      const c = requireConfirmation(
        deps,
        ctx,
        `${a.republish ? 'Re-post' : 'Publish'} on Kleinanzeigen (public): ${ads.map(describeAd).join('; ')}?`,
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
      annotations: WRITE_IDEMPOTENT,
    },
    guard('kleinanzeigen_update_online_ads', async (a, ctx) => {
      const { ads, files } = await loadAds(deps, a.ads);
      const local = ads.filter((ad) => ad.id === null);
      if (local.length) {
        return fail(
          `Not online yet: ${local.map((x) => x.slug).join(', ')}. Use kleinanzeigen_publish_ads for them.`,
        );
      }
      const c = requireConfirmation(
        deps,
        ctx,
        `Update these public ads on Kleinanzeigen: ${ads.map((ad) => `${describeAd(ad)} id ${ad.id}`).join('; ')}?`,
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
      inputSchema: z.object({ ids: OnlineIds, reserved: z.boolean() }),
      outputSchema: BotRunSummary,
      annotations: WRITE_IDEMPOTENT,
    },
    guard('kleinanzeigen_set_ads_reserved', async (a, ctx) => {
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
      const local = await listLocalAds(config);
      const label = (id: string) => {
        const ad = local.find((x) => String(x.id) === id);
        return ad ? `${id} "${ad.title}"` : id;
      };
      const c = requireConfirmation(
        deps,
        ctx,
        `Permanently delete these ads from Kleinanzeigen: ${a.ids.map(label).join(', ')}? This cannot be undone.`,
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
