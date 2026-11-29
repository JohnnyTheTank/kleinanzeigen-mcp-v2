import type { Config } from '../config.js';
import { UserFacingError } from '../util/errors.js';
import { lines } from './parse.js';
import { BotNotFoundError, runBotRaw } from './runner.js';

/**
 * Bot commands this server uses, and the tools that need them. Releases of kleinanzeigen-bot
 * differ: `draft` and `fields` are newer than the "latest" release of 2026-11-15.
 */
export const COMMAND_TOOLS: Record<string, string[]> = {
  publish: ['kleinanzeigen_publish_ads'],
  draft: ['kleinanzeigen_save_drafts'],
  update: ['kleinanzeigen_update_online_ads'],
  delete: ['kleinanzeigen_delete_online_ads'],
  extend: ['kleinanzeigen_extend_ads'],
  reserve: ['kleinanzeigen_set_ads_reserved'],
  activate: ['kleinanzeigen_set_ads_reserved'],
  download: ['kleinanzeigen_import_online_ads'],
  list: ['kleinanzeigen_list_my_ads'],
  fields: ['kleinanzeigen_get_category_fields'],
  verify: ['kleinanzeigen_verify_ads', 'kleinanzeigen_create_ad', 'kleinanzeigen_update_ad'],
  status: ['kleinanzeigen_list_local_ads'],
};

export const UPDATE_HINT =
  'Install a newer kleinanzeigen-bot: the "preview" release (https://github.com/Second-Hand-Friends/kleinanzeigen-bot/releases/tag/preview) ' +
  'or the next "latest" release, and replace the binary at KLEINANZEIGEN_BOT_PATH (or on PATH).';

/** "  publish  - (re-)publishes ads" lines below "Commands:" in `kleinanzeigen-bot help`. */
export function parseHelpCommands(helpText: string): Set<string> {
  const commands = new Set<string>();
  let inCommands = false;
  for (const line of lines(helpText)) {
    if (/^Commands:/.test(line)) {
      inCommands = true;
      continue;
    }
    if (inCommands && /^\S/.test(line)) break;
    const m = inCommands ? line.match(/^\s{1,4}([a-z][a-z-]*)\s+[-–]\s/) : null;
    if (m?.[1]) commands.add(m[1]);
  }
  return commands;
}

/** Per config object, so a server (and each test) asks its bot once. */
const cache = new WeakMap<Config, Promise<Set<string> | undefined>>();

/**
 * The commands the installed bot offers, or undefined when that cannot be told (bot missing,
 * or `help` printed nothing we recognise). Callers then just run the command.
 */
export function botCommands(config: Config): Promise<Set<string> | undefined> {
  let p = cache.get(config);
  if (!p) {
    p = runBotRaw(config, { command: 'help', noConfig: true, timeoutMs: 60_000 })
      .then((r) => {
        const set = parseHelpCommands(`${r.stdout}\n${r.stderr}`);
        return set.size > 0 ? set : undefined;
      })
      .catch((err) => {
        if (err instanceof BotNotFoundError) cache.delete(config);
        return undefined;
      });
    cache.set(config, p);
  }
  return p;
}

/** Throws a clear error when the installed bot lacks a command. */
export async function requireCommand(config: Config, command: string): Promise<void> {
  const commands = await botCommands(config);
  if (!commands || commands.has(command)) return;
  throw new UserFacingError(
    `The installed kleinanzeigen-bot has no "${command}" command, so this tool cannot work with it. ${UPDATE_HINT}`,
  );
}

/** Tools that cannot work with the installed bot, for kleinanzeigen_check_setup. */
export function unsupportedTools(commands: Set<string>): { command: string; tools: string[] }[] {
  return Object.entries(COMMAND_TOOLS)
    .filter(([cmd]) => !commands.has(cmd))
    .map(([command, tools]) => ({ command, tools }));
}
