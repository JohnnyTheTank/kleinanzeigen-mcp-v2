import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { resolveBotPath } from './bot/runner.js';
import { ensureWorkspace, markLogin, writeRunConfig } from './bot/workspace.js';
import { type Config, ConfigError, loadConfig } from './config.js';
import { logger } from './logger.js';
import { SERVER_VERSION } from './server.js';

const BOT_INSTALL_URL = 'https://github.com/Second-Hand-Friends/kleinanzeigen-bot#installation';

const HELP = `kleinanzeigen-mcp-v2 ${SERVER_VERSION}

Aufruf:
  kleinanzeigen-mcp-v2            startet den MCP-Server über stdio (das ruft dein MCP-Client auf)
  kleinanzeigen-mcp-v2 init       legt den Arbeitsordner an (config.yaml, ads/) und zeigt, wo er liegt
  kleinanzeigen-mcp-v2 login      einmalige Anmeldung bei Kleinanzeigen in einem sichtbaren Browserfenster

  --version, -v     zeigt die Version
  --help, -h        zeigt diese Hilfe

Die Konfiguration kommt aus Umgebungsvariablen, siehe .env.example und README.md.`;

/** Runs kleinanzeigen-bot's interactive login in this terminal, with the workspace's browser profile. */
async function login(config: Config): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error('kleinanzeigen-mcp-v2 login braucht ein interaktives Terminal.');
    return 1;
  }
  const ws = await ensureWorkspace(config);
  const runConfig = await writeRunConfig(config, { headless: false });
  console.log(`Arbeitsordner: ${ws.dir}`);
  console.log('Es öffnet sich ein Browserfenster. Melde dich dort bei Kleinanzeigen an (inklusive SMS-Code');
  console.log('oder CAPTCHA), komm dann hierher zurück und drück ENTER.\n');
  const bin = await resolveBotPath(config.botPath);
  const code = await new Promise<number>((resolve) => {
    const child = spawn(bin, ['login', '--workspace-mode=portable', `--config=${runConfig}`, '--lang=en'], {
      cwd: ws.dir,
      stdio: 'inherit',
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === 'ENOENT'
          ? `kleinanzeigen-bot wurde unter "${config.botPath}" nicht gefunden. Installation: ${BOT_INSTALL_URL}`
          : String(err),
      );
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
  // Lets a running MCP server resume account runs it paused after a CAPTCHA or code request.
  if (code === 0) await markLogin(config).catch(() => undefined);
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
    },
  });
  if (values.help) return void console.log(HELP);
  if (values.version) return void console.log(SERVER_VERSION);
  if (values.transport !== 'stdio') {
    throw new ConfigError(
      'Nur stdio wird unterstützt: Der Bot braucht einen lokalen Browser und lokale Dateien.',
    );
  }
  const config = loadConfig();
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
