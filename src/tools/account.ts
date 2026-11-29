import { stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { botCommands, UPDATE_HINT, unsupportedTools } from '../bot/capabilities.js';
import { lines } from '../bot/parse.js';
import { BotNotFoundError, INSTALL_HINT, runBotRaw } from '../bot/runner.js';
import { BROWSER_PROFILE_DIR, ensureWorkspace, listLocalAds } from '../bot/workspace.js';
import type { Config } from '../config.js';
import { guard, LOCAL_READ, ok, type ToolDeps } from './common.js';

/** Folders of cloud sync clients: a workspace there would sync the signed-in browser session. */
const CLOUD_SYNC =
  /[/\\](Library[/\\]Mobile Documents|Library[/\\]CloudStorage|iCloud ?Drive|Dropbox|OneDrive[^/\\]*|Google ?Drive|Nextcloud|ownCloud)([/\\]|$)/i;

/** Whole personal folders that should not be upload folders: every photo in them could end up in a public ad. */
const PERSONAL = [
  'Pictures',
  'Bilder',
  'Photos',
  'Desktop',
  'Schreibtisch',
  'Documents',
  'Dokumente',
  'Downloads',
];

/** Settings that put the user's account, session or private files at risk. */
export async function securityWarnings(config: Config): Promise<string[]> {
  const warnings: string[] = [];
  const home = os.homedir();
  if (CLOUD_SYNC.test(config.workspace)) {
    warnings.push(
      `The workspace ${config.workspace} is inside a cloud sync folder. Its ${BROWSER_PROFILE_DIR} folder holds the signed-in Kleinanzeigen session, ` +
        'which works like a password: move the workspace out (KLEINANZEIGEN_WORKSPACE) and sign in again.',
    );
  }
  if (process.platform !== 'win32') {
    const mode = await stat(config.workspace).then(
      (s) => s.mode & 0o777,
      () => undefined,
    );
    if (mode !== undefined && (mode & 0o077) !== 0) {
      warnings.push(
        `Other users of this computer can read the workspace ${config.workspace} (mode ${mode.toString(8)}), including the signed-in session. ` +
          `Run: chmod 700 "${config.workspace}"`,
      );
    }
  }
  for (const dir of config.uploadDirs) {
    const broad =
      dir === path.parse(dir).root ||
      dir === home ||
      (path.dirname(dir) === home &&
        PERSONAL.some((p) => p.toLowerCase() === path.basename(dir).toLowerCase()));
    if (broad) {
      warnings.push(
        `The upload folder ${dir} is a whole personal folder: every image in it could end up in a public ad. ` +
          'Better use a folder only for the photos you sell, e.g. ~/Pictures/Verkaufen.',
      );
    }
  }
  if (config.confirmation === 'tool') {
    warnings.push(
      'KLEINANZEIGEN_CONFIRMATION=tool: public actions are only guarded by your client asking before each tool call. ' +
        'Keep that approval on for the publish, update, reserve and delete tools; do not set them to "always allow".',
    );
  }
  return warnings;
}

export function registerAccountTools({ server, config }: ToolDeps) {
  server.registerTool(
    'kleinanzeigen_check_setup',
    {
      title: 'Check the setup',
      description:
        'Checks what publishing needs: kleinanzeigen-bot installed, workspace and config.yaml, credentials set, browser session present, ' +
        'and warns about risky settings (show the user every warning). ' +
        'Does not contact Kleinanzeigen. Call it first when a publishing tool fails.',
      inputSchema: z.object({}),
      outputSchema: z.object({
        bot: z.object({
          found: z.boolean(),
          path: z.string(),
          version: z.string().optional(),
          hint: z.string().optional(),
          unsupported: z
            .array(z.object({ command: z.string(), tools: z.array(z.string()) }))
            .optional()
            .describe('Bot commands missing in the installed version, and the tools that therefore fail.'),
        }),
        workspace: z.object({
          dir: z.string(),
          config_file: z.string(),
          created_now: z.boolean(),
          local_ads: z.number().int(),
        }),
        credentials: z.object({ username_set: z.boolean(), password_set: z.boolean() }),
        browser_session: z.boolean().describe('A browser profile from an earlier sign-in exists.'),
        upload_dirs: z.array(z.string()),
        headless: z.boolean(),
        read_only: z.boolean(),
        confirmation: z.enum(['elicitation', 'tool']),
        warnings: z
          .array(z.string())
          .describe('Settings that put the account, the session or private files at risk.'),
        next_steps: z.array(z.string()),
      }),
      annotations: LOCAL_READ,
    },
    guard('kleinanzeigen_check_setup', async (_a, ctx) => {
      const ws = await ensureWorkspace(config);
      let bot: {
        found: boolean;
        path: string;
        version?: string;
        hint?: string;
        unsupported?: { command: string; tools: string[] }[];
      } = {
        found: false,
        path: config.botPath,
      };
      try {
        const r = await runBotRaw(config, {
          command: 'version',
          noConfig: true,
          signal: ctx.mcpReq.signal,
          timeoutMs: 60_000,
        });
        const version = lines(r.stdout).at(-1);
        bot = { found: r.exitCode === 0, path: config.botPath, ...(version ? { version } : {}) };
        const commands = bot.found ? await botCommands(config) : undefined;
        const missing = commands ? unsupportedTools(commands) : [];
        if (missing.length) bot = { ...bot, unsupported: missing, hint: UPDATE_HINT };
      } catch (err) {
        if (!(err instanceof BotNotFoundError)) throw err;
        bot = { found: false, path: config.botPath, hint: INSTALL_HINT };
      }
      const session = await stat(path.join(ws.dir, BROWSER_PROFILE_DIR)).then(
        (s) => s.isDirectory(),
        () => false,
      );
      const credentials = {
        username_set: Boolean(process.env.KLEINANZEIGEN_BOT_USERNAME),
        password_set: Boolean(process.env.KLEINANZEIGEN_BOT_PASSWORD),
      };
      const next: string[] = [];
      if (!bot.found) next.push(INSTALL_HINT);
      if (bot.unsupported?.length) {
        const tools = bot.unsupported.flatMap((u) => u.tools).join(', ');
        next.push(`These tools need a newer kleinanzeigen-bot: ${tools}. ${UPDATE_HINT}`);
      }
      if (!credentials.username_set || !credentials.password_set) {
        next.push(
          'Set KLEINANZEIGEN_BOT_USERNAME and KLEINANZEIGEN_BOT_PASSWORD in the MCP server configuration (the user does this; never ask for the password in chat).',
        );
      }
      if (!session) {
        next.push(
          'Sign in once: the user runs `npx -y kleinanzeigen-mcp-v2 login` in a terminal and completes the sign-in in the browser window.',
        );
      }
      if (config.uploadDirs.length === 0) next.push('Set KLEINANZEIGEN_UPLOAD_DIRS to allow images for ads.');
      next.push(`Optional: set ad_defaults.contact (name, zipcode) in ${ws.configFile}.`);
      return ok({
        bot,
        workspace: {
          dir: ws.dir,
          config_file: ws.configFile,
          created_now: ws.created,
          local_ads: (await listLocalAds(config)).length,
        },
        credentials,
        browser_session: session,
        upload_dirs: config.uploadDirs,
        headless: config.headless,
        read_only: config.readOnly,
        confirmation: config.confirmation,
        warnings: await securityWarnings(config),
        next_steps: next,
      });
    }),
  );
}
