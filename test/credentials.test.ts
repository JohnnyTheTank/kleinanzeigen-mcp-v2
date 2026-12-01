import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { defaultConfigYaml, missingCredentials } from '../src/bot/workspace.js';

const defaults = parseYaml(defaultConfigYaml(path.join('tmp', 'ws'))) as Record<string, unknown>;

describe('missingCredentials', () => {
  it('reports both placeholders of the default config when nothing is set', () => {
    expect(missingCredentials(defaults, {})).toEqual([
      { field: 'username', variable: 'KLEINANZEIGEN_BOT_USERNAME' },
      { field: 'password', variable: 'KLEINANZEIGEN_BOT_PASSWORD' },
    ]);
  });

  it('reports only the unset or empty variables', () => {
    expect(
      missingCredentials(defaults, { KLEINANZEIGEN_BOT_USERNAME: 'a@b.de', KLEINANZEIGEN_BOT_PASSWORD: '' }),
    ).toEqual([{ field: 'password', variable: 'KLEINANZEIGEN_BOT_PASSWORD' }]);
    expect(
      missingCredentials(defaults, { KLEINANZEIGEN_BOT_USERNAME: 'a@b.de', KLEINANZEIGEN_BOT_PASSWORD: 'x' }),
    ).toEqual([]);
  });

  it('ignores credentials stored in config.yaml and custom variable names', () => {
    expect(missingCredentials({ login: { username: 'a@b.de', password: 'secret' } }, {})).toEqual([]);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a config.yaml placeholder, not a template
    expect(missingCredentials({ login: { username: '${MY_USER}', password: 'secret' } }, {})).toEqual([
      { field: 'username', variable: 'MY_USER' },
    ]);
    expect(missingCredentials({}, {})).toEqual([]);
  });
});
