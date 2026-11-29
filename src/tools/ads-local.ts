import path from 'node:path';
import { z } from 'zod';
import { parseStatusOutput } from '../bot/parse.js';
import { BotFailedError, BotNotFoundError, runBot, runBotRaw } from '../bot/runner.js';
import { AdFields, adRuleErrors, BotRunSummary, LocalAd, Slug } from '../bot/schemas.js';
import {
  adDir,
  adDocument,
  findAdFile,
  importImages,
  listLocalAds,
  readAdYaml,
  readLocalAd,
  removeAd,
  slugify,
  uniqueSlug,
  writeAdFile,
} from '../bot/workspace.js';
import type { Config } from '../config.js';
import {
  ConfirmInput,
  fail,
  guard,
  LOCAL_DESTRUCTIVE,
  LOCAL_READ,
  LOCAL_WRITE,
  ok,
  requireConfirmation,
  type ToolDeps,
  UserFacingError,
} from './common.js';

const Images = z
  .array(z.string().min(1).max(1000))
  .max(20)
  .describe(
    'Absolute paths of local JPG/PNG/WebP images (first = cover). They must lie inside KLEINANZEIGEN_UPLOAD_DIRS; they are copied into the workspace.',
  );

const VerifyResult = BotRunSummary.nullable().describe(
  'Result of `kleinanzeigen-bot verify` for this ad (null when the bot is not installed).',
);

/** Runs the bot's offline config check for some ad files; never throws for a failed check. */
async function verify(config: Config, adFiles?: string[]) {
  try {
    const r = await runBot(config, { command: 'verify', ...(adFiles ? { adFiles } : {}), timeoutMs: 60_000 });
    return {
      ok: r.ok,
      exit_code: r.exit_code,
      ...(r.summary ? { summary: r.summary } : {}),
      errors: r.errors,
      log_tail: r.log_tail,
    };
  } catch (err) {
    if (err instanceof BotFailedError) return err.result;
    if (err instanceof BotNotFoundError) return null;
    throw err;
  }
}

export function registerLocalAdReadTools({ server, config }: ToolDeps) {
  server.registerTool(
    'kleinanzeigen_list_local_ads',
    {
      title: 'List local ads',
      description:
        'Lists the ads prepared in the local workspace (one folder per ad under ads/), with their online id once published. ' +
        "include_status adds the bot's view (draft, changed, due, published-local, disabled).",
      inputSchema: z.object({
        include_status: z.boolean().default(true),
        include_description: z.boolean().default(false),
      }),
      outputSchema: z.object({
        workspace: z.string(),
        ads: z.array(LocalAd),
        status_error: z.string().optional(),
      }),
      annotations: LOCAL_READ,
    },
    guard('kleinanzeigen_list_local_ads', async (a, ctx) => {
      let ads = await listLocalAds(config);
      if (!a.include_description) ads = ads.map(({ description: _d, ...rest }) => rest);
      let statusError: string | undefined;
      if (a.include_status && ads.length > 0) {
        try {
          const raw = await runBotRaw(config, {
            command: 'status',
            signal: ctx.mcpReq.signal,
            timeoutMs: 60_000,
          });
          const byFile = parseStatusOutput(raw.stdout);
          ads = ads.map((ad) => {
            // The bot prints paths relative to its (symlink-resolved) cwd; match on the ads/… suffix.
            const rel = path.relative(config.workspace, ad.file).split(path.sep).join('/');
            const st = [...byFile].find(
              ([f]) => f === rel || f.replaceAll('\\', '/').endsWith(`/${rel}`),
            )?.[1];
            return st ? { ...ad, status: st } : ad;
          });
        } catch (err) {
          if (!(err instanceof UserFacingError)) throw err;
          statusError = err.message;
        }
      }
      return ok({ workspace: config.workspace, ads, ...(statusError ? { status_error: statusError } : {}) });
    }),
  );

  server.registerTool(
    'kleinanzeigen_verify_ads',
    {
      title: 'Check local ads',
      description:
        "Runs kleinanzeigen-bot's offline check of config.yaml and the ad files (all, or the named ones). Changes nothing.",
      inputSchema: z.object({ ads: z.array(Slug).max(50).optional().describe('Ad names; default all.') }),
      outputSchema: BotRunSummary,
      annotations: LOCAL_READ,
    },
    guard('kleinanzeigen_verify_ads', async (a) => {
      const files = a.ads ? await Promise.all(a.ads.map((s) => findAdFile(config, s))) : undefined;
      const r = await verify(config, files);
      if (!r) throw new BotNotFoundError(`kleinanzeigen-bot was not found at "${config.botPath}".`);
      return ok(r);
    }),
  );
}

export function registerLocalAdWriteTools(deps: ToolDeps) {
  const { server, config } = deps;

  server.registerTool(
    'kleinanzeigen_create_ad',
    {
      title: 'Prepare a new ad',
      description:
        'Creates a new ad in the local workspace (not online yet): writes ads/<name>/ad_<name>.yaml and copies the images. ' +
        'Then call kleinanzeigen_publish_ads (public) or kleinanzeigen_save_drafts (private draft).',
      inputSchema: z.object({
        name: Slug.optional().describe('Folder name for the ad; derived from the title when omitted.'),
        ...AdFields,
        images: Images.optional(),
      }),
      outputSchema: z.object({ name: z.string(), ad: LocalAd, verify: VerifyResult }),
      annotations: LOCAL_WRITE,
    },
    guard('kleinanzeigen_create_ad', async ({ name, images, ...ad }) => {
      const errors = adRuleErrors(ad);
      if (errors.length) return fail(`The ad is not valid:\n- ${errors.join('\n- ')}`);
      const slug = name ? name : await uniqueSlug(config, slugify(ad.title));
      if (name) {
        const exists = await findAdFile(config, name).then(
          () => true,
          () => false,
        );
        if (exists)
          return fail(`An ad named "${name}" already exists. Use kleinanzeigen_update_ad or another name.`);
      }
      const dir = adDir(config, slug);
      const file = path.join(dir, `ad_${slug}.yaml`);
      try {
        const imagePaths = images?.length ? await importImages(config, slug, images) : [];
        await writeAdFile(file, adDocument({ active: true, ...ad, images: imagePaths }));
      } catch (err) {
        await removeAd(config, slug).catch(() => undefined);
        throw err;
      }
      return ok({ name: slug, ad: await readLocalAd(config, slug), verify: await verify(config, [file]) });
    }),
  );

  server.registerTool(
    'kleinanzeigen_update_ad',
    {
      title: 'Change a local ad',
      description:
        'Changes fields of a local ad file. Only the given fields change; images, when given, replace all images. ' +
        'For an ad that is already online, call kleinanzeigen_update_online_ads afterwards to apply the change on Kleinanzeigen.',
      inputSchema: z.object({
        name: Slug,
        title: AdFields.title.optional(),
        description: AdFields.description.optional(),
        category: AdFields.category.optional(),
        type: AdFields.type.unwrap().optional(),
        price: AdFields.price,
        price_type: AdFields.price_type.unwrap().optional(),
        shipping_type: AdFields.shipping_type.unwrap().optional(),
        shipping_options: AdFields.shipping_options,
        sell_directly: AdFields.sell_directly,
        special_attributes: AdFields.special_attributes,
        contact: AdFields.contact,
        republication_interval: AdFields.republication_interval,
        active: AdFields.active,
        images: Images.optional(),
      }),
      outputSchema: z.object({ name: z.string(), ad: LocalAd, verify: VerifyResult }),
      annotations: { ...LOCAL_WRITE, idempotentHint: true },
    },
    guard('kleinanzeigen_update_ad', async ({ name, images, ...changes }) => {
      const file = await findAdFile(config, name);
      const existing = await readAdYaml(file);
      const patch = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
      const merged = { ...existing, ...patch } as Parameters<typeof adRuleErrors>[0];
      const errors = adRuleErrors(merged);
      if (errors.length) return fail(`The changed ad would not be valid:\n- ${errors.join('\n- ')}`);
      const imagePaths = images ? await importImages(config, name, images) : undefined;
      await writeAdFile(
        file,
        adDocument({ ...patch, ...(imagePaths ? { images: imagePaths } : {}) }, existing),
      );
      return ok({ name, ad: await readLocalAd(config, name), verify: await verify(config, [file]) });
    }),
  );

  server.registerTool(
    'kleinanzeigen_delete_local_ad',
    {
      title: 'Delete a local ad',
      description:
        'Deletes an ad folder (YAML and copied images) from the workspace. It does not touch the ad on Kleinanzeigen; use kleinanzeigen_delete_online_ads for that.',
      inputSchema: z.object({ name: Slug, ...ConfirmInput }),
      outputSchema: z.object({ name: z.string(), deleted: z.boolean() }),
      annotations: LOCAL_DESTRUCTIVE,
    },
    guard('kleinanzeigen_delete_local_ad', async (a, ctx) => {
      const ad = await readLocalAd(config, a.name);
      const c = await requireConfirmation(
        deps,
        ctx,
        `Delete the local ad "${ad.title}" (${a.name}) and its copied images from the workspace?${ad.id ? ` The online ad ${ad.id} stays online.` : ''}`,
        a.confirm,
      );
      if (!c.proceed) return c.result;
      await removeAd(config, a.name);
      return ok({ name: a.name, deleted: true });
    }),
  );
}
