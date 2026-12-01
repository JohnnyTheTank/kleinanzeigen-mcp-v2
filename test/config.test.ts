import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig, loginCommand, signInHint } from '../src/config.js';

describe('loginCommand', () => {
  it('is the plain npx command with the default bot and workspace', () => {
    expect(loginCommand(loadConfig({}))).toBe('npx -y kleinanzeigen-mcp-v2 login');
    expect(loginCommand()).toBe('npx -y kleinanzeigen-mcp-v2 login');
  });

  it('passes a bot path and workspace that the terminal would not know', () => {
    const bot = path.join(os.homedir(), 'bin', 'kleinanzeigen-bot');
    const ws = path.join(os.homedir(), 'Verkaufen');
    expect(loginCommand(loadConfig({ KLEINANZEIGEN_BOT_PATH: bot, KLEINANZEIGEN_WORKSPACE: ws }))).toBe(
      `npx -y kleinanzeigen-mcp-v2 login --bot-path "${bot}" --workspace "${ws}"`,
    );
  });
});

describe('signInHint', () => {
  it('points to kleinanzeigen_login first and to the terminal as fallback', () => {
    const hint = signInHint(loadConfig({}));
    expect(hint).toMatch(/^Sign in with kleinanzeigen_login/);
    expect(hint).toContain('`npx -y kleinanzeigen-mcp-v2 login`');
    expect(hint).not.toMatch(/Node\.js/);
  });

  it('says that the terminal needs Node.js in the Claude Desktop extension', () => {
    expect(signInHint(loadConfig({ KLEINANZEIGEN_MCPB: 'true' }))).toMatch(/needs Node\.js 22 or newer/);
  });

  it('names only the terminal in read-only mode, where the tool does not exist', () => {
    const hint = signInHint(loadConfig({ KLEINANZEIGEN_READ_ONLY: 'true' }));
    expect(hint).not.toContain('kleinanzeigen_login');
    expect(hint).toContain('npx -y kleinanzeigen-mcp-v2 login');
  });
});
