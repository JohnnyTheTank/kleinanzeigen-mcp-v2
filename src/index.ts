import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { INSTALL_HINT } from './bot/runner.js';
import { ensureWorkspace, writeRunConfig } from './bot/workspace.js';
import { type Config, ConfigError, loadConfig } from './config.js';
import { logger } from './logger.js';
import { SERVER_VERSION } from './server.js';

const HELP = `kleinanzeigen-mcp-v2 ${SERVER_VERSION}

Usage:
  kleinanzeigen-mcp-v2            start the MCP server on stdio (what MCP clients run)
  kleinanzeigen-mcp-v2 init       create the workspace (config.yaml, ads/) and print its location
  kleinanzeigen-mcp-v2 login      sign in to Kleinanzeigen once, in a visible browser window

  --version, -v     print the version
  --help, -h        show this help

Configuration is read from environment variables; see .env.example.`;

/** Runs kleinanzeigen-bot's interactive login in this terminal, with the workspace's browser profile. */
async function login(config: Config): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error('kleinanzeigen-mcp-v2 login needs an interactive terminal.');
    return 1;
  }
  const ws = await ensureWorkspace(config);
  const runConfig = await writeRunConfig(config, { headless: false });
  console.log(`Workspace: ${ws.dir}`);
  console.log('A browser window opens. Sign in to Kleinanzeigen there (including SMS code or CAPTCHA),');
  console.log('then come back here and press ENTER.\n');
  return new Promise((resolve) => {
    const child = spawn(
      config.botPath,
      ['login', '--workspace-mode=portable', `--config=${runConfig}`, '--lang=en'],
      { cwd: ws.dir, stdio: 'inherit' },
    );
    child.on('error', (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === 'ENOENT'
          ? `kleinanzeigen-bot was not found at "${config.botPath}". ${INSTALL_HINT}`
          : String(err),
      );
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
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
    throw new ConfigError('Only the stdio transport is supported: the bot needs a local browser and files.');
  }
  const config = loadConfig();
  const command = positionals[0];
  if (command === 'init') {
    const ws = await ensureWorkspace(config);
    console.log(
      `${ws.created ? 'Created' : 'Found'} workspace ${ws.dir}\nConfig: ${ws.configFile}\nAds:    ${ws.adsDir}`,
    );
    return;
  }
  if (command === 'login') {
    process.exitCode = await login(config);
    return;
  }
  if (command !== undefined) throw new ConfigError(`Unknown command "${command}". See --help.`);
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
