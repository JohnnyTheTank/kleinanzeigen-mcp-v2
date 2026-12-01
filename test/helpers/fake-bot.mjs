#!/usr/bin/env node
// Stand-in for kleinanzeigen-bot in tests. Records every call to $FAKE_BOT_LOG (JSON lines)
// and mimics the real bot's output format. $FAKE_BOT_MODE switches failure modes.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const command = args[0];
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const mode = process.env.FAKE_BOT_MODE ?? '';
const configFile = opt('config');

if (process.env.FAKE_BOT_LOG) {
  appendFileSync(
    process.env.FAKE_BOT_LOG,
    `${JSON.stringify({
      args,
      cwd: process.cwd(),
      username: process.env.KLEINANZEIGEN_BOT_USERNAME ?? null,
      config: configFile ? readFileSync(configFile, 'utf8') : null,
    })}\n`,
  );
}

const log = (level, msg) => process.stderr.write(`\x1b[32m[${level}]\x1b[0m ${msg}\n`);
const banner = () =>
  process.stdout.write('  _  __ _       _                          _\n kleinanzeigen-bot 2026.11.15\n');

function adFiles() {
  const text = readFileSync(configFile, 'utf8');
  const block = text.split('ad_files:')[1] ?? '';
  const root = path.dirname(configFile);
  return [...block.matchAll(/^\s+- "?(\.\/[^"\n]+)"?$/gm)].flatMap((m) => {
    const f = m[1];
    if (!f.includes('*')) return [path.resolve(root, f)];
    // Only the default pattern ./ads/**/ad_*.yaml is needed in tests.
    const ads = path.join(root, 'ads');
    return existsSync(ads)
      ? readdirSync(ads).flatMap((d) =>
          existsSync(path.join(ads, d, `ad_${d}.yaml`)) ? [path.join(ads, d, `ad_${d}.yaml`)] : [],
        )
      : [];
  });
}

// FAKE_BOT_OLD=1 mimics the "latest" release of 2026-11-15, which has no draft and fields commands.
const COMMANDS = [
  'publish',
  'draft',
  'verify',
  'delete',
  'update',
  'extend',
  'reserve',
  'activate',
  'login',
  'download',
  'status',
  'list',
  'fields',
].filter((c) => !(process.env.FAKE_BOT_OLD && (c === 'draft' || c === 'fields')));
if (command === 'help') {
  banner();
  process.stdout.write(
    `Usage: kleinanzeigen-bot COMMAND [OPTIONS]\n\nCommands:\n${COMMANDS.map((c) => `  ${c.padEnd(8)} - does ${c}`).join('\n')}\n  --\n  help     - displays this help (default command)\n  version  - displays the application version\n\nOptions:\n  --ads=all|due|new (publish) - which ads\n`,
  );
  process.exit(0);
}
if (command !== 'version' && !COMMANDS.includes(command)) {
  log('ERROR', `Unknown command: ${command}`);
  process.exit(2);
}

if (mode === 'captcha') {
  log('INFO', 'Logging in...');
  log('WARNING', '# Captcha present! Please solve the captcha.');
  log('ERROR', 'CaptchaEncountered');
  process.exit(1);
}
if (mode === 'ipblock') {
  log('INFO', 'Logging in...');
  log('ERROR', 'TimeoutError: inconclusive: IP_RANGE_BLOCKED');
  process.exit(1);
}
if (mode === 'leak') {
  // Some bot versions print the account in their log; the server must scrub it.
  log('INFO', `Logging in as ${process.env.KLEINANZEIGEN_BOT_USERNAME}...`);
  log(
    'ERROR',
    `Login failed for ${process.env.KLEINANZEIGEN_BOT_USERNAME} with ${process.env.KLEINANZEIGEN_BOT_PASSWORD}`,
  );
  process.exit(1);
}
if (command === 'login' && mode.startsWith('login_prompt')) {
  // Like the real bot when Kleinanzeigen asks for a code: an input() prompt without a newline on
  // stdout, then it waits for ENTER. login_prompt2 asks twice (code, then CAPTCHA).
  const prompts = mode === 'login_prompt2' ? 2 : 1;
  let answered = 0;
  const ask = () => {
    log(
      'WARNING',
      '# Device verification message detected. Please follow the instruction displayed in the Browser.',
    );
    process.stdout.write('Press ENTER when done...');
  };
  banner();
  log('INFO', `Logging in as ${process.env.KLEINANZEIGEN_BOT_USERNAME}...`);
  ask();
  process.stdin.setEncoding('utf8').on('data', (data) => {
    for (let i = 0; i < data.split('\n').length - 1; i++) {
      answered++;
      if (answered >= prompts) {
        log('INFO', 'DONE: Logged in.');
        process.exit(0);
      }
      ask();
    }
  });
  process.stdin.on('end', () => {
    log('ERROR', 'EOFError: EOF when reading a line');
    process.exit(1);
  });
} else if (mode === 'sleep') {
  setTimeout(() => process.exit(0), 30_000);
} else {
  if (command !== 'version') banner();
  switch (command) {
    case 'version':
      process.stdout.write('2026.11.15\n');
      break;
    case 'verify': {
      const bad = configFile && adFiles().some((f) => readFileSync(f, 'utf8').includes('FAIL_VERIFY'));
      if (bad) {
        log('ERROR', 'Invalid ad configuration: title FAIL_VERIFY');
        process.exit(1);
      }
      log('INFO', 'DONE: No configuration errors found.');
      break;
    }
    case 'status':
      for (const f of adFiles().length ? adFiles() : []) {
        process.stdout.write(`${path.relative(process.cwd(), f)}\n  title: x\n  id: -\n  status: draft\n\n`);
      }
      process.stdout.write('Summary: draft: 1 (1 total)\n');
      break;
    case 'list':
      log('INFO', 'Checking if already logged in...');
      process.stdout.write(
        'ID: 3500000001\n  title: Sofa grau\n  status: active\n  expires: 2026-12-31\n\nID: 3500000002\n  title: Kinderfahrrad 20 Zoll\n  status: reserved\n  expires: -\n',
      );
      break;
    case 'publish': {
      let id = 3600000000;
      for (const f of adFiles()) {
        id += 1;
        appendFileSync(f, `id: ${id}\n`);
        log('INFO', `Publishing ad '${path.basename(f)}'...`);
        log('INFO', ` -> SUCCESS: ad published with ID ${id}`);
      }
      log('INFO', '############################################');
      log('INFO', `DONE: (Re-)published ${adFiles().length} ads`);
      break;
    }
    case 'fields':
      process.stdout.write(
        `${JSON.stringify([{ name: 'condition_s', label: 'Zustand', options: ['new', 'like_new', 'ok'] }], null, 2)}\n`,
      );
      break;
    default:
      log('INFO', `DONE: ${command} ok (${opt('ads') ?? 'no selector'})`);
  }
}
