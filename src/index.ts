import { spawn } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolveBotPath } from './bot/runner.js';
import {
  ensureWorkspace,
  type MissingCredential,
  markLogin,
  missingCredentials,
  readConfigDoc,
  writeRunConfig,
} from './bot/workspace.js';
import { type Config, ConfigError, loadConfig } from './config.js';
import { logger } from './logger.js';
import { SERVER_VERSION } from './server.js';
import { ask, PromptCancelled } from './util/prompt.js';

const BOT_INSTALL_URL = 'https://github.com/Second-Hand-Friends/kleinanzeigen-bot#installation';
/** Where kleinanzeigen-bot writes its log, relative to the workspace it runs in. */
const BOT_LOG_FILE = 'kleinanzeigen-bot.log';

const HELP = `kleinanzeigen-mcp-v2 ${SERVER_VERSION}

Aufruf:
  kleinanzeigen-mcp-v2            startet den MCP-Server über stdio (das ruft dein MCP-Client auf)
  kleinanzeigen-mcp-v2 init       legt den Arbeitsordner an (config.yaml, ads/) und zeigt, wo er liegt
  kleinanzeigen-mcp-v2 login      einmalige Anmeldung bei Kleinanzeigen in einem sichtbaren Browserfenster

  --bot-path <datei>    Programmdatei von kleinanzeigen-bot (statt KLEINANZEIGEN_BOT_PATH)
  --workspace <ordner>  Arbeitsordner (statt KLEINANZEIGEN_WORKSPACE)
  --version, -v         zeigt die Version
  --help, -h            zeigt diese Hilfe

Die Konfiguration kommt aus Umgebungsvariablen, siehe .env.example und README.md.`;

/**
 * kleinanzeigen-bot stops with only a line in its log file when a ${VAR} placeholder of config.yaml
 * is unset, and the MCP client's environment does not reach this terminal. So ask for those values
 * here and hand them to the bot alone. Returns undefined when the user gave none.
 */
async function askForCredentials(
  missing: MissingCredential[],
  configFile: string,
): Promise<Record<string, string> | undefined> {
  const values: Record<string, string> = {};
  if (missing.length === 0) return values;
  console.log(
    `\n${configFile} liest die Zugangsdaten aus ${missing.map((m) => m.variable).join(' und ')}, ` +
      'hier nicht gesetzt.\nGib sie ein (sie gehen nur an diesen Lauf von kleinanzeigen-bot und werden nicht gespeichert):',
  );
  try {
    for (const { field, variable } of missing) {
      const value = await ask(field === 'password' ? 'Kleinanzeigen-Passwort: ' : 'Kleinanzeigen-E-Mail: ', {
        hidden: field === 'password',
      });
      if (!value) {
        console.error(`Ohne ${variable} kann sich kleinanzeigen-bot nicht anmelden. Abgebrochen.`);
        return undefined;
      }
      values[variable] = value;
    }
  } catch (err) {
    if (err instanceof PromptCancelled) {
      console.error('Abgebrochen.');
      return undefined;
    }
    throw err;
  }
  console.log('');
  return values;
}

/** Runs kleinanzeigen-bot's interactive login in this terminal, with the workspace's browser profile. */
async function login(config: Config): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error('kleinanzeigen-mcp-v2 login braucht ein interaktives Terminal.');
    return 1;
  }
  const ws = await ensureWorkspace(config);
  console.log(`Arbeitsordner: ${ws.dir}`);
  const credentials = await askForCredentials(missingCredentials(await readConfigDoc(config)), ws.configFile);
  if (!credentials) return 1;
  const runConfig = await writeRunConfig(config, { headless: false });
  console.log('Es öffnet sich ein Browserfenster. Melde dich dort bei Kleinanzeigen an (inklusive SMS-Code');
  console.log('oder CAPTCHA), komm dann hierher zurück und drück ENTER.\n');
  const bin = await resolveBotPath(config.botPath);
  let started = true;
  const code = await new Promise<number>((resolve) => {
    const child = spawn(bin, ['login', '--workspace-mode=portable', `--config=${runConfig}`, '--lang=en'], {
      cwd: ws.dir,
      env: { ...process.env, ...credentials },
      stdio: 'inherit',
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === 'ENOENT'
          ? `kleinanzeigen-bot wurde unter "${config.botPath}" nicht gefunden. Installation: ${BOT_INSTALL_URL}`
          : String(err),
      );
      started = false;
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
  // Lets a running MCP server resume account runs it paused after a CAPTCHA or code request.
  if (code === 0) await markLogin(config).catch(() => undefined);
  // The bot writes most errors only to its log file, so point there instead of ending silently.
  else if (started)
    console.error(
      `\nkleinanzeigen-bot hat mit Code ${code} abgebrochen. Details: ${path.join(ws.dir, BOT_LOG_FILE)}`,
    );
  return code;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      // Accepted for symmetry with thingiverse-mcp-v2; stdio is the only transport.
      transport: { type: 'string', short: 't', default: 'stdio' },
      // For init and login in a terminal, which does not see the MCP client's environment. The
      // server's sign-in hints put them on the command line when they differ from the default.
      'bot-path': { type: 'string' },
      workspace: { type: 'string' },
    },
  });
  if (values.help) return void console.log(HELP);
  if (values.version) return void console.log(SERVER_VERSION);
  if (values.transport !== 'stdio') {
    throw new ConfigError(
      'Nur stdio wird unterstützt: Der Bot braucht einen lokalen Browser und lokale Dateien.',
    );
  }
  const config = loadConfig({
    ...process.env,
    ...(values['bot-path'] ? { KLEINANZEIGEN_BOT_PATH: values['bot-path'] } : {}),
    ...(values.workspace ? { KLEINANZEIGEN_WORKSPACE: values.workspace } : {}),
  });
  const command = positionals[0];
  if (command === 'init') {
    const ws = await ensureWorkspace(config);
    console.log(
      `Arbeitsordner ${ws.created ? 'angelegt' : 'vorhanden'}: ${ws.dir}\nKonfiguration: ${ws.configFile}\nAnzeigen:      ${ws.adsDir}`,
    );
    return;
  }
  if (command === 'login') {
    process.exitCode = await login(config);
    return;
  }
  if (command !== undefined) throw new ConfigError(`Unbekannter Befehl "${command}". Siehe --help.`);
  const { startStdio } = await import('./transports/stdio.js');
  startStdio(config);
}

main().catch((err) => {
  if (err instanceof ConfigError) {
    console.error(`kleinanzeigen-mcp-v2: ${err.message}`);
  } else {
    logger.fatal({ err }, 'fatal error');
  }
  process.exit(1);
});
