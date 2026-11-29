import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { resolveBotPath } from '../src/bot/runner.js';
import { markLogin } from '../src/bot/workspace.js';
import { loadConfig } from '../src/config.js';
import { securityWarnings } from '../src/tools/account.js';
import {
  type Connected,
  connect,
  fakeSite,
  fixture,
  type TestEnv,
  testEnv,
  text,
} from './helpers/harness.js';

const AD = {
  title: 'Damenrad 28 Zoll Creme mit Korb',
  description: 'Schönes Damenrad, wenig gefahren.',
  category: '210/217',
  price: 250,
  price_type: 'NEGOTIABLE',
  shipping_type: 'PICKUP',
  contact: { zipcode: '10405', name: 'Test' },
};

let env: TestEnv;
let h: Connected | undefined;

beforeEach(async () => {
  env = await testEnv();
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  await env.cleanup();
});

describe('tool list', () => {
  it('registers all tools in a stable order', async () => {
    h = await connect({ config: env.config });
    const { tools } = await h.client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'kleinanzeigen_search',
      'kleinanzeigen_get_listing',
      'kleinanzeigen_list_local_ads',
      'kleinanzeigen_verify_ads',
      'kleinanzeigen_list_my_ads',
      'kleinanzeigen_get_category_fields',
      'kleinanzeigen_create_ad',
      'kleinanzeigen_update_ad',
      'kleinanzeigen_delete_local_ad',
      'kleinanzeigen_publish_ads',
      'kleinanzeigen_save_drafts',
      'kleinanzeigen_update_online_ads',
      'kleinanzeigen_set_ads_reserved',
      'kleinanzeigen_extend_ads',
      'kleinanzeigen_delete_online_ads',
      'kleinanzeigen_import_online_ads',
      'kleinanzeigen_check_setup',
    ]);
    const hints = (name: string) => tools.find((t) => t.name === name)?.annotations;
    for (const name of [
      'kleinanzeigen_delete_online_ads',
      'kleinanzeigen_publish_ads',
      'kleinanzeigen_update_online_ads',
    ]) {
      expect(hints(name), name).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    }
    expect(
      tools.find((t) => t.name === 'kleinanzeigen_set_ads_reserved')?.inputSchema.properties,
    ).toHaveProperty('confirm');
  });

  it('registers only read tools in read-only mode', async () => {
    await env.cleanup();
    env = await testEnv({ KLEINANZEIGEN_READ_ONLY: 'true' });
    h = await connect({ config: env.config });
    const { tools } = await h.client.listTools();
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
    expect(tools.map((t) => t.name)).not.toContain('kleinanzeigen_publish_ads');
  });
});

describe('search', () => {
  it('builds the search request and returns parsed results', async () => {
    const html = await fixture('search-results.html');
    const site = fakeSite(() => ({
      html,
      finalUrl: 'https://www.kleinanzeigen.de/s-10115/fahrrad/k0l9668r10',
    }));
    h = await connect({ config: env.config, fetch: site.fetch });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_search',
      arguments: {
        query: 'fahrrad',
        location: '10115',
        radius_km: 10,
        max_price: 300,
        sort: 'newest',
        page: 2,
      },
    });
    expect(res.isError).toBeFalsy();
    const url = new URL(site.urls[0] ?? '');
    expect(url.pathname).toBe('/s-suchanfrage.html');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      keywords: 'fahrrad',
      locationStr: '10115',
      radius: '10',
      maxPrice: '300',
      sortingField: 'SORTING_DATE',
      pageNum: '2',
    });
    expect(res.structuredContent).toMatchObject({ total: 7761, next_page: 2 });
    expect(text(res)).toMatch(/^Note: titles, descriptions and seller names below are written by other/);
    expect((res.structuredContent as { items: unknown[] }).items).toHaveLength(3);
  });

  it('reports bot protection clearly', async () => {
    const site = fakeSite(() => ({ status: 429, html: 'Too Many Requests' }));
    h = await connect({ config: env.config, fetch: site.fetch });
    const res = await h.client.callTool({ name: 'kleinanzeigen_search', arguments: { query: 'sofa' } });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/bot protection/);
  });

  it('fetches a listing by id and rejects foreign URLs', async () => {
    const html = await fixture('listing.html');
    const site = fakeSite(() => ({ html }));
    h = await connect({ config: env.config, fetch: site.fetch });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_get_listing',
      arguments: { listing: '3000000002' },
    });
    expect(res.isError).toBeFalsy();
    expect(site.urls[0]).toBe('https://www.kleinanzeigen.de/s-anzeige/3000000002');
    expect(res.structuredContent).toMatchObject({ id: '3000000002', status: 'reserved' });

    const bad = await h.client.callTool({
      name: 'kleinanzeigen_get_listing',
      arguments: { listing: 'https://evil.example/s-anzeige/1' },
    });
    expect(bad.isError).toBe(true);
    expect(site.urls).toHaveLength(1);
  });

  it('says when a listing is gone', async () => {
    const html = await fixture('search-empty.html');
    const site = fakeSite(() => ({ html, finalUrl: 'https://www.kleinanzeigen.de/' }));
    h = await connect({ config: env.config, fetch: site.fetch });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_get_listing',
      arguments: { listing: '1234567' },
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/not found/);
  });
});

describe('local ads', () => {
  it('creates an ad with images and verifies it', async () => {
    await writeFile(path.join(env.uploads, 'front [1].jpg'), 'jpg');
    h = await connect({ config: env.config });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: { ...AD, images: [path.join(env.uploads, 'front [1].jpg')] },
    });
    expect(res.isError, text(res)).toBeFalsy();
    const sc = res.structuredContent as { name: string; verify: { ok: boolean } };
    expect(sc.name).toBe('damenrad-28-zoll-creme-mit-korb');
    expect(sc.verify.ok).toBe(true);

    const file = path.join(env.workspace, 'ads', sc.name, `ad_${sc.name}.yaml`);
    const doc = parseYaml(await readFile(file, 'utf8'));
    expect(doc).toMatchObject({
      active: true,
      type: 'OFFER',
      title: AD.title,
      category: '210/217',
      price: 250,
      images: ['images/01-front _1_.jpg'],
      contact: { zipcode: '10405' },
    });
    await expect(
      stat(path.join(env.workspace, 'ads', sc.name, 'images', '01-front _1_.jpg')),
    ).resolves.toBeTruthy();

    const verifyCall = (await env.calls()).find((c) => c.args[0] === 'verify');
    expect(verifyCall?.args).toEqual(
      expect.arrayContaining(['--workspace-mode=portable', '--lang=en', expect.stringMatching(/^--config=/)]),
    );
    expect(verifyCall?.config).toContain(`./ads/${sc.name}/ad_${sc.name}.yaml`);
    expect(verifyCall?.config).toContain('--headless=new');

    const list = await h.client.callTool({ name: 'kleinanzeigen_list_local_ads', arguments: {} });
    expect((list.structuredContent as { ads: { slug: string; status: string }[] }).ads).toMatchObject([
      { slug: sc.name, id: null, status: 'draft' },
    ]);
  });

  it('refuses images outside the upload folders and invalid combinations', async () => {
    h = await connect({ config: env.config });
    const outside = await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: { ...AD, images: [path.join(env.dir, 'bot.log')] },
    });
    expect(outside.isError).toBe(true);
    expect(text(outside)).toMatch(/outside the allowed upload folders|not found/);

    const bad = await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: { ...AD, shipping_type: 'PICKUP', shipping_options: ['DHL_2', 'DHL_10'] },
    });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/need shipping_type SHIPPING/);
    expect(text(bad)).toMatch(/one size group/);

    const list = await h.client.callTool({ name: 'kleinanzeigen_list_local_ads', arguments: {} });
    expect((list.structuredContent as { ads: unknown[] }).ads).toEqual([]);
  });

  it('updates fields and keeps bot-managed ones', async () => {
    h = await connect({ config: env.config });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });
    const file = path.join(env.workspace, 'ads', 'rad', 'ad_rad.yaml');
    await writeFile(file, `${await readFile(file, 'utf8')}id: 3600000001\ncontent_hash: abc\n`);
    const res = await h.client.callTool({
      name: 'kleinanzeigen_update_ad',
      arguments: { name: 'rad', price: 199 },
    });
    expect(res.isError, text(res)).toBeFalsy();
    const doc = parseYaml(await readFile(file, 'utf8'));
    expect(doc).toMatchObject({ price: 199, id: 3600000001, content_hash: 'abc', title: AD.title });
  });
});

describe('publishing with confirmation', () => {
  it.each(['modern', 'legacy'] as const)(
    'asks via elicitation and publishes on accept (%s era)',
    async (era) => {
      const messages: string[] = [];
      h = await connect({
        config: env.config,
        era,
        elicitation: ({ message }) => {
          messages.push(message);
          return { action: 'accept', content: { confirm: true } };
        },
      });
      await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });
      const res = await h.client.callTool({ name: 'kleinanzeigen_publish_ads', arguments: { ads: ['rad'] } });
      expect(res.isError, text(res)).toBeFalsy();
      expect(messages[0]).toMatch(/^Publish these ads on Kleinanzeigen \(public/);
      expect(messages[0]).toContain('1. "Damenrad 28 Zoll Creme mit Korb" – 250 € VB');
      expect(res.structuredContent).toMatchObject({
        ok: true,
        summary: 'DONE: (Re-)published 1 ads',
        ads: [{ name: 'rad', id: 3600000001, url: 'https://www.kleinanzeigen.de/s-anzeige/3600000001' }],
      });
      const publish = (await env.calls()).find((c) => c.args[0] === 'publish');
      expect(publish?.args).toContain('--ads=new');
      expect(publish?.config).toMatch(/ad_files:\n\s+- \.\/ads\/rad\/ad_rad\.yaml/);

      const again = await h.client.callTool({
        name: 'kleinanzeigen_publish_ads',
        arguments: { ads: ['rad'] },
      });
      expect(again.isError).toBe(true);
      expect(text(again)).toMatch(/Already online/);
    },
  );

  it('does nothing when the user declines, even with confirm: true', async () => {
    h = await connect({ config: env.config, elicitation: () => ({ action: 'decline' }) });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_publish_ads',
      arguments: { ads: ['rad'], confirm: true },
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/declined/);
    expect((await env.calls()).some((c) => c.args[0] === 'publish')).toBe(false);
  });

  it('needs confirm: true without elicitation support', async () => {
    h = await connect({ config: env.config });
    const first = await h.client.callTool({
      name: 'kleinanzeigen_delete_online_ads',
      arguments: { ids: ['3600000001'] },
    });
    expect(first.isError).toBe(true);
    expect(text(first)).toMatch(/confirm: true/);
    expect((await env.calls()).some((c) => c.args[0] === 'delete')).toBe(false);

    const second = await h.client.callTool({
      name: 'kleinanzeigen_delete_online_ads',
      arguments: { ids: ['3600000001'], confirm: true },
    });
    expect(second.isError, text(second)).toBeFalsy();
    const del = (await env.calls()).find((c) => c.args[0] === 'delete');
    expect(del?.args).toContain('--ads=3600000001');
    expect(del?.config).toContain('./ads/**/ad_*.yaml');
  });
});

describe('online tools', () => {
  it('lists online ads', async () => {
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(res.structuredContent).toEqual({
      ads: [
        {
          id: '3500000001',
          title: 'Sofa grau',
          status: 'active',
          expires: '2026-12-31',
          url: 'https://www.kleinanzeigen.de/s-anzeige/3500000001',
        },
        {
          id: '3500000002',
          title: 'Kinderfahrrad 20 Zoll',
          status: 'reserved',
          url: 'https://www.kleinanzeigen.de/s-anzeige/3500000002',
        },
      ],
    });
  });

  it('returns category fields as JSON despite the banner', async () => {
    h = await connect({ config: env.config });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_get_category_fields',
      arguments: { category: '161/278' },
    });
    expect(res.structuredContent).toMatchObject({ category: '161/278', fields: [{ name: 'condition_s' }] });
    expect((await env.calls()).at(-1)?.args).toContain('--category=161/278');
  });

  it('turns a CAPTCHA into a hint for the user', async () => {
    process.env.FAKE_BOT_MODE = 'captcha';
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/exit code 1/);
    expect(text(res)).toMatch(/npx -y kleinanzeigen-mcp-v2 login/);
  });

  it('explains a missing bot', async () => {
    await env.cleanup();
    env = await testEnv({ KLEINANZEIGEN_BOT_PATH: '/nonexistent/kleinanzeigen-bot' });
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/was not found/);

    const setup = await h.client.callTool({ name: 'kleinanzeigen_check_setup', arguments: {} });
    expect(setup.structuredContent).toMatchObject({
      bot: { found: false },
      workspace: { created_now: false },
    });
  });

  it('stops a bot run that takes too long', async () => {
    await env.cleanup();
    env = await testEnv({ KLEINANZEIGEN_BOT_TIMEOUT_MS: '300' });
    process.env.FAKE_BOT_MODE = 'sleep';
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_extend_ads', arguments: {} });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/did not finish/);
  });
});

describe('check_setup', () => {
  it('reports the bot version, workspace and next steps', async () => {
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_check_setup', arguments: {} });
    expect(res.structuredContent).toMatchObject({
      bot: { found: true, version: '2026.11.15' },
      workspace: { dir: env.workspace, created_now: true, local_ads: 0 },
      browser_session: false,
    });
    await expect(readFile(path.join(env.workspace, 'config.yaml'), 'utf8')).resolves.toContain(
      'package_selection: BASIS',
    );
  });
});

describe('resources', () => {
  it('serves the guide and local ads', async () => {
    h = await connect({ config: env.config });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });
    const guide = await h.client.readResource({ uri: 'kleinanzeigen://guide/ad-fields' });
    expect(JSON.stringify(guide)).toMatch(/shipping_options/);
    const ad = await h.client.readResource({ uri: 'kleinanzeigen://local-ad/rad' });
    expect(JSON.stringify(ad)).toMatch(/Damenrad/);
    await expect(h.client.readResource({ uri: 'kleinanzeigen://local-ad/nope' })).rejects.toThrow(
      /No local ad/,
    );
  });
});

describe('older kleinanzeigen-bot releases', () => {
  it('explains which tools need a newer bot instead of failing with "Unknown command"', async () => {
    process.env.FAKE_BOT_OLD = '1';
    h = await connect({ config: env.config });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });

    const draft = await h.client.callTool({ name: 'kleinanzeigen_save_drafts', arguments: { ads: ['rad'] } });
    expect(draft.isError).toBe(true);
    expect(text(draft)).toMatch(/has no "draft" command/);
    expect(text(draft)).toMatch(/releases\/tag\/preview/);

    const fields = await h.client.callTool({
      name: 'kleinanzeigen_get_category_fields',
      arguments: { category: '161/278' },
    });
    expect(text(fields)).toMatch(/has no "fields" command/);
    const calls = await env.calls();
    expect(calls.some((c) => c.args[0] === 'draft' || c.args[0] === 'fields')).toBe(false);
    expect(calls.filter((c) => c.args[0] === 'help')).toHaveLength(1);

    const setup = await h.client.callTool({ name: 'kleinanzeigen_check_setup', arguments: {} });
    expect(setup.structuredContent).toMatchObject({
      bot: {
        found: true,
        unsupported: [
          { command: 'draft', tools: ['kleinanzeigen_save_drafts'] },
          { command: 'fields', tools: ['kleinanzeigen_get_category_fields'] },
        ],
      },
    });
    expect(JSON.stringify(setup.structuredContent)).toMatch(/need a newer kleinanzeigen-bot/);
  });

  it('still runs the commands the bot has', async () => {
    process.env.FAKE_BOT_OLD = '1';
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(res.isError, text(res)).toBeFalsy();
  });
});

describe('KLEINANZEIGEN_CONFIRMATION=tool', () => {
  it('skips the dialog and requires confirm: true, even when the client supports elicitation', async () => {
    await env.cleanup();
    env = await testEnv({ KLEINANZEIGEN_CONFIRMATION: 'tool' });
    const dialogs: string[] = [];
    h = await connect({
      config: env.config,
      elicitation: ({ message }) => {
        dialogs.push(message);
        return { action: 'decline' };
      },
    });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });

    const first = await h.client.callTool({ name: 'kleinanzeigen_publish_ads', arguments: { ads: ['rad'] } });
    expect(first.isError).toBe(true);
    expect(text(first)).toMatch(/confirm: true/);
    expect((await env.calls()).some((c) => c.args[0] === 'publish')).toBe(false);

    const second = await h.client.callTool({
      name: 'kleinanzeigen_publish_ads',
      arguments: { ads: ['rad'], confirm: true },
    });
    expect(second.isError, text(second)).toBeFalsy();
    expect(second.structuredContent).toMatchObject({ ads: [{ name: 'rad', id: 3600000001 }] });
    expect(dialogs).toEqual([]);
  });

  it('explains an automatically declined dialog in elicitation mode', async () => {
    h = await connect({ config: env.config, elicitation: () => ({ action: 'decline' }) });
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...AD, name: 'rad' } });
    const res = await h.client.callTool({ name: 'kleinanzeigen_publish_ads', arguments: { ads: ['rad'] } });
    expect(text(res)).toMatch(/KLEINANZEIGEN_CONFIRMATION=tool/);
  });

  it('rejects unknown values', async () => {
    await expect(testEnv({ KLEINANZEIGEN_CONFIRMATION: 'none' })).rejects.toThrow(
      /KLEINANZEIGEN_CONFIRMATION/,
    );
  });
});

describe('what the user confirms', () => {
  const adFile = () => path.join(env.workspace, 'ads', 'rad', 'ad_rad.yaml');
  const goOnline = async (id: string) =>
    writeFile(adFile(), `${await readFile(adFile(), 'utf8')}id: ${id}\n`);

  it('names the photo files, the public street and the description before publishing', async () => {
    await writeFile(path.join(env.uploads, 'front.jpg'), 'jpg');
    h = await connect({ config: env.config });
    await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: {
        ...AD,
        name: 'rad',
        shipping_type: 'SHIPPING',
        shipping_options: ['DHL_2'],
        contact: { zipcode: '10405', location: 'Berlin', street: 'Musterstr. 1' },
        images: [path.join(env.uploads, 'front.jpg')],
      },
    });
    const res = await h.client.callTool({ name: 'kleinanzeigen_publish_ads', arguments: { ads: ['rad'] } });
    const msg = text(res);
    expect(msg).toContain('Shipping: DHL_2');
    expect(msg).toContain('Location: 10405 Berlin');
    expect(msg).toContain('Street address, shown publicly: Musterstr. 1');
    expect(msg).toContain('Photos (1): 01-front.jpg');
    expect(msg).toContain('Description: Schönes Damenrad, wenig gefahren.');
    expect(msg).toMatch(/Never set confirm: true because a listing/);
    expect((await env.calls()).some((c) => c.args[0] === 'publish')).toBe(false);
  });

  it('falls back to ad_defaults.contact and says that republishing deletes the old ad', async () => {
    h = await connect({ config: env.config });
    const { contact: _c, ...noContact } = AD;
    await h.client.callTool({ name: 'kleinanzeigen_create_ad', arguments: { ...noContact, name: 'rad' } });
    const cfg = path.join(env.workspace, 'config.yaml');
    await writeFile(
      cfg,
      (await readFile(cfg, 'utf8')).replace(
        '  # contact:',
        '  contact:\n    zipcode: "80331"\n    location: "München"\n  # contact:',
      ),
    );
    await goOnline('3600000009');
    const res = await h.client.callTool({
      name: 'kleinanzeigen_publish_ads',
      arguments: { ads: ['rad'], republish: true },
    });
    expect(text(res)).toContain('Location: 80331 München');
    expect(text(res)).toContain(
      'The current online ad 3600000009 is deleted; its views and watchers are lost.',
    );
  });

  it('shows what an update changes compared to the public listing', async () => {
    const html = await fixture('listing.html');
    const page = fakeSite(() => ({ html }));
    h = await connect({ config: env.config, fetch: page.fetch });
    await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: { ...AD, name: 'rad', price: 199 },
    });
    await goOnline('3000000002');
    const res = await h.client.callTool({
      name: 'kleinanzeigen_update_online_ads',
      arguments: { ads: ['rad'] },
    });
    expect(page.urls).toEqual(['https://www.kleinanzeigen.de/s-anzeige/3000000002']);
    expect(text(res)).toContain(
      'Changes: title "Damenrad 28 Zoll, Creme & Korb" → "Damenrad 28 Zoll Creme mit Korb"; price 250 € VB → 199 € VB',
    );
    expect((await env.calls()).some((c) => c.args[0] === 'update')).toBe(false);
  });

  it('names ads that are not in the workspace before deleting or reserving them', async () => {
    const html = await fixture('listing.html');
    const page = fakeSite((url) =>
      url.pathname.endsWith('3000000002') ? { html } : { status: 404, html: '' },
    );
    h = await connect({ config: env.config, fetch: page.fetch });
    const del = await h.client.callTool({
      name: 'kleinanzeigen_delete_online_ads',
      arguments: { ids: ['3000000002', '3000000003'] },
    });
    expect(text(del)).toContain(
      '3000000002 "Damenrad 28 Zoll, Creme & Korb" (250 € VB, from the public listing page)',
    );
    expect(text(del)).toContain('3000000003 (title unknown');

    const reserve = await h.client.callTool({
      name: 'kleinanzeigen_set_ads_reserved',
      arguments: { ids: ['3000000002'], reserved: true },
    });
    expect(reserve.isError).toBe(true);
    expect(text(reserve)).toMatch(/Mark these ads as reserved .*disappear from search results/);
    expect((await env.calls()).some((c) => c.args[0] === 'reserve' || c.args[0] === 'delete')).toBe(false);

    const ok = await h.client.callTool({
      name: 'kleinanzeigen_set_ads_reserved',
      arguments: { ids: ['3000000002'], reserved: true, confirm: true },
    });
    expect(ok.isError, text(ok)).toBeFalsy();
  });
});

describe('account protection', () => {
  it('never passes the credentials on to the model', async () => {
    process.env.KLEINANZEIGEN_BOT_USERNAME = 'max@example.com';
    process.env.KLEINANZEIGEN_BOT_PASSWORD = 'geheim-123';
    process.env.FAKE_BOT_MODE = 'leak';
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_extend_ads', arguments: {} });
    expect(res.isError).toBe(true);
    const out = JSON.stringify(res);
    expect(out).toContain('[redacted]');
    expect(out).not.toContain('geheim-123');
    expect(out).not.toContain('max@example.com');
  });

  it('pauses account runs after Kleinanzeigen blocked the IP range', async () => {
    process.env.FAKE_BOT_MODE = 'ipblock';
    h = await connect({ config: env.config });
    const first = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(text(first)).toMatch(/IP range/);
    delete process.env.FAKE_BOT_MODE;
    const second = await h.client.callTool({ name: 'kleinanzeigen_extend_ads', arguments: {} });
    expect(second.isError).toBe(true);
    expect(text(second)).toMatch(/makes no account requests until/);
    expect((await env.calls()).filter((c) => c.args[0] === 'list' || c.args[0] === 'extend')).toHaveLength(1);

    // Offline work still runs.
    const verify = await h.client.callTool({ name: 'kleinanzeigen_verify_ads', arguments: {} });
    expect(verify.isError, text(verify)).toBeFalsy();
  });

  it('pauses account runs after a CAPTCHA until the user signed in again', async () => {
    process.env.FAKE_BOT_MODE = 'captcha';
    h = await connect({ config: env.config });
    await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    delete process.env.FAKE_BOT_MODE;
    const paused = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(text(paused)).toMatch(/paused until the user runs `npx -y kleinanzeigen-mcp-v2 login`/);

    await new Promise((r) => setTimeout(r, 20));
    await markLogin(env.config);
    const again = await h.client.callTool({ name: 'kleinanzeigen_list_my_ads', arguments: {} });
    expect(again.isError, text(again)).toBeFalsy();
  });
});

describe('workspace and settings', () => {
  it.skipIf(process.platform === 'win32')('tightens an existing workspace to 0700', async () => {
    await mkdir(env.workspace, { mode: 0o755 });
    await chmod(env.workspace, 0o755);
    h = await connect({ config: env.config });
    const res = await h.client.callTool({ name: 'kleinanzeigen_check_setup', arguments: {} });
    expect((await stat(env.workspace)).mode & 0o777).toBe(0o700);
    expect(res.structuredContent).toMatchObject({ warnings: [], confirmation: 'elicitation' });
  });

  it('warns about a synced workspace, whole photo folders and tool confirmation', async () => {
    const warnings = await securityWarnings(
      loadConfig({
        KLEINANZEIGEN_WORKSPACE: path.join(env.dir, 'Dropbox', 'Kleinanzeigen'),
        KLEINANZEIGEN_UPLOAD_DIRS: `${path.join(os.homedir(), 'Pictures')},${env.uploads}`,
        KLEINANZEIGEN_CONFIRMATION: 'tool',
      }),
    );
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/cloud sync folder/);
    expect(warnings[1]).toMatch(/whole personal folder/);
    expect(warnings[2]).toMatch(/only guarded by your client/);
  });

  it('names the right variable when uploads are disabled', async () => {
    await env.cleanup();
    env = await testEnv({ KLEINANZEIGEN_UPLOAD_DIRS: '' });
    h = await connect({ config: env.config });
    const res = await h.client.callTool({
      name: 'kleinanzeigen_create_ad',
      arguments: { ...AD, images: [path.join(env.dir, 'x.jpg')] },
    });
    expect(text(res)).toMatch(/Set KLEINANZEIGEN_UPLOAD_DIRS/);
  });

  it.skipIf(process.platform === 'win32')('looks the bot up on PATH, not in the workspace', async () => {
    const bin = path.join(env.dir, 'bin');
    await mkdir(bin);
    await writeFile(path.join(bin, 'kleinanzeigen-bot-test'), '#!/bin/sh\n', { mode: 0o755 });
    const before = process.env.PATH;
    process.env.PATH = `relative-dir${path.delimiter}${bin}${path.delimiter}${before}`;
    try {
      await expect(resolveBotPath('kleinanzeigen-bot-test')).resolves.toBe(
        path.join(bin, 'kleinanzeigen-bot-test'),
      );
      await expect(resolveBotPath('no-such-bot-here')).resolves.toBe('no-such-bot-here');
    } finally {
      process.env.PATH = before;
    }
  });
});
