import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { botCommands, UPDATE_HINT, unsupportedTools } from '../bot/capabilities.js';
import { lines } from '../bot/parse.js';
import { BotNotFoundError, INSTALL_HINT, runBotRaw } from '../bot/runner.js';
import { ensureWorkspace, listLocalAds } from '../bot/workspace.js';
import { guard, LOCAL_READ, ok, type ToolDeps } from './common.js';

export function registerAccountTools({ server, config }: ToolDeps) {
  server.registerTool(
    'kleinanzeigen_check_setup',
    {
      title: 'Check the setup',
      description:
        'Checks what publishing needs: kleinanzeigen-bot installed, workspace and config.yaml, credentials set, browser session present. ' +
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
      const session = await stat(path.join(ws.dir, '.browser-profile')).then(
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
        next_steps: next,
      });
    }),
  );
}
