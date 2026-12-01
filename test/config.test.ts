import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, loginStep } from '../src/config.js';

describe('loginStep', () => {
  it('is the plain npx command with the default bot and workspace', () => {
    expect(loginStep(loadConfig({}))).toBe('runs `npx -y kleinanzeigen-mcp-v2 login` in a terminal');
    expect(loginStep()).toBe('runs `npx -y kleinanzeigen-mcp-v2 login` in a terminal');
  });

  it('passes a bot path and workspace that the terminal would not know', () => {
    const bot = path.join(os.homedir(), 'bin', 'kleinanzeigen-bot');
    const ws = path.join(os.homedir(), 'Verkaufen');
    const step = loginStep(loadConfig({ KLEINANZEIGEN_BOT_PATH: bot, KLEINANZEIGEN_WORKSPACE: ws }));
    expect(step).toContain(`npx -y kleinanzeigen-mcp-v2 login --bot-path "${bot}" --workspace "${ws}"`);
  });

  it('says that the terminal needs Node.js in the Claude Desktop extension', () => {
    expect(loginStep(loadConfig({ KLEINANZEIGEN_MCPB: 'true' }))).toMatch(/needs Node\.js 22 or newer/);
    expect(loginStep(loadConfig({}))).not.toMatch(/Node\.js/);
  });
});
