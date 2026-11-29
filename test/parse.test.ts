import { describe, expect, it } from 'vitest';
import { parseHelpCommands, unsupportedTools } from '../src/bot/capabilities.js';
import {
  failureHint,
  parseListOutput,
  parseStatusOutput,
  publishedIds,
  summarize,
} from '../src/bot/parse.js';
import { isBotWall } from '../src/search/client.js';
import { parseListingPage, parsePrice, parseSearchPage } from '../src/search/parse.js';
import { fixture } from './helpers/harness.js';

describe('parsePrice', () => {
  it.each([
    ['1.949 €', 1949, false, false],
    ['250 € VB', 250, true, false],
    ['12,50 €', 12.5, false, false],
    ['VB', null, true, false],
    ['Zu verschenken', 0, false, true],
  ])('%s', (input, amount, negotiable, giveAway) => {
    expect(parsePrice(input)).toEqual({ text: input, amount_eur: amount, negotiable, give_away: giveAway });
  });
  it('returns null for empty text', () => expect(parsePrice('  ')).toBeNull());
});

describe('parseSearchPage', () => {
  it('reads result cards, total and next page', async () => {
    const url = 'https://www.kleinanzeigen.de/s-10115/fahrrad/k0l9668r10';
    const r = parseSearchPage(await fixture('search-results.html'), url);
    expect(r.total).toBe(7761);
    expect(r.page).toBe(1);
    expect(r.next_page).toBe(2);
    expect(r.items).toHaveLength(3);
    expect(r.items[0]).toMatchObject({
      id: '3000000001',
      title: 'Test PRO eBike Trekking – Größe M',
      url: 'https://www.kleinanzeigen.de/s-anzeige/test-pro-ebike-trekking-groesse-m/3000000001-217-6330',
      price: { amount_eur: 1949 },
      location: '82538 Geretsried',
      shipping: 'Versand möglich',
      shop: 'TESTSHOP',
      image: 'https://img.kleinanzeigen.de/api/v1/prod-ads/images/aa/aaaa?rule=$_59.AUTO',
      image_count: 10,
    });
    expect(r.items[0]?.posted).toBeUndefined();
    expect(r.items[1]).toMatchObject({
      title: 'Damenrad 28 Zoll, Creme & Korb',
      price: { amount_eur: 250, negotiable: true },
      old_price: '300 €',
      location: '10405 Prenzlauer Berg',
      distance: '3 km',
      posted: 'Heute, 10:28',
    });
    expect(r.items[2]).toMatchObject({ price: { give_away: true }, shipping: 'Nur Abholung' });
    expect(r.items[2]?.image).toBeUndefined();
  });

  it('reads the page number from the URL', async () => {
    const r = parseSearchPage(
      await fixture('search-results.html'),
      'https://www.kleinanzeigen.de/s-seite:2/fahrrad/k0',
    );
    expect(r.page).toBe(2);
    expect(r.next_page).toBeNull();
  });

  it('keeps suggestions from outside the search apart and marks wanted ads', async () => {
    const r = parseSearchPage(
      await fixture('search-with-suggestions.html'),
      'https://www.kleinanzeigen.de/s-85232/metallbett-120x200/k0l5976r50',
    );
    expect(r.total).toBe(2);
    expect(r.items.map((i) => i.id)).toEqual(['3100000001', '3100000002']);
    expect(r.items[1]).toMatchObject({ distance: '13 km', shipping: 'Versand möglich' });
    expect(r.items[1]?.tags).toBeUndefined();
    expect(r.nearby_items).toHaveLength(1);
    expect(r.nearby_items?.[0]).toMatchObject({
      id: '3100000003',
      distance: '434 km',
      wanted: true,
      tags: ['Gesuch'],
    });
    expect(r.nearby_items?.[0]?.shipping).toBeUndefined();
  });

  it('reports zero results', async () => {
    const r = parseSearchPage(await fixture('search-empty.html'), 'https://www.kleinanzeigen.de/s-x/k0');
    expect(r).toMatchObject({ total: 0, items: [], next_page: null });
  });
});

describe('parseListingPage', () => {
  it('reads the listing', async () => {
    const d = parseListingPage(
      await fixture('listing.html'),
      'https://www.kleinanzeigen.de/s-anzeige/3000000002',
    );
    expect(d).toMatchObject({
      id: '3000000002',
      url: 'https://www.kleinanzeigen.de/s-anzeige/damenrad-28-zoll-creme/3000000002-217-13505',
      title: 'Damenrad 28 Zoll, Creme & Korb',
      status: 'reserved',
      price: { amount_eur: 250, negotiable: true },
      old_price: '300 €',
      shipping: 'Versand möglich',
      location: '10405 Berlin - Prenzlauer Berg',
      region: 'Berlin',
      coordinates: { lat: 52.5388, lon: 13.4244 },
      posted: '27.11.2026',
      category: [
        { name: 'Auto, Rad & Boot', id: '210' },
        { name: 'Fahrräder & Zubehör', id: '217' },
      ],
      attributes: { Art: 'Damen', Zustand: 'Sehr Gut' },
      features: ['Licht', 'Korb'],
      seller: {
        name: 'TestUser',
        user_id: '100000001',
        type: 'Privater Nutzer',
        active_since: '01.02.2020',
        badges: ['TOP Zufriedenheit'],
      },
    });
    expect(d?.description).toBe(
      'Schönes Damenrad in Creme.\n\n- 7 Gänge\n- Korb vorne\n\nNur an Selbstabholer & Versand.',
    );
    expect(d?.images).toHaveLength(2);
  });

  it('returns null for a page that is not a listing', async () => {
    expect(
      parseListingPage(await fixture('search-results.html'), 'https://www.kleinanzeigen.de/'),
    ).toBeNull();
  });
});

describe('bot output', () => {
  it('parses list output', () => {
    const out =
      '\x1b[1mID: 1234567\x1b[0m\n  title: Sofa\n  status: active\n  expires: 2026-12-31\n\nID: 7654321\n  title: Tisch\n  status: reserved\n  expires: -\n';
    expect(parseListOutput(out, 'https://www.kleinanzeigen.de')).toEqual([
      {
        id: '1234567',
        title: 'Sofa',
        status: 'active',
        expires: '2026-12-31',
        url: 'https://www.kleinanzeigen.de/s-anzeige/1234567',
      },
      {
        id: '7654321',
        title: 'Tisch',
        status: 'reserved',
        url: 'https://www.kleinanzeigen.de/s-anzeige/7654321',
      },
    ]);
    expect(parseListOutput('No online ads found.\n', 'x')).toEqual([]);
  });

  it('parses status output', () => {
    const out =
      'ads/sofa/ad_sofa.yaml\n  title: Sofa\n  id: -\n  status: draft\n\nads/tisch/ad_tisch.yaml\n  status: published-local\n\nSummary: x';
    expect([...parseStatusOutput(out)]).toEqual([
      ['ads/sofa/ad_sofa.yaml', 'draft'],
      ['ads/tisch/ad_tisch.yaml', 'published-local'],
    ]);
  });

  it('finds published ids and the DONE line', () => {
    const err =
      '[INFO]  -> SUCCESS: ad published with ID 111\n[INFO] ####\n[WARNING] slow\n[INFO] DONE: (Re-)published 1 ad\n';
    expect(publishedIds(err)).toEqual(['111']);
    expect(summarize(0, err)).toMatchObject({
      ok: true,
      summary: 'DONE: (Re-)published 1 ad',
      errors: ['slow'],
    });
  });

  it('gives hints for known failures', () => {
    expect(failureHint('TimeoutError: inconclusive: IP_RANGE_BLOCKED')).toMatch(/IP range/);
    expect(failureHint('[WARNING] # Captcha present!')).toMatch(/CAPTCHA/);
    expect(failureHint('EOFError: EOF when reading a line')).toMatch(/kleinanzeigen-mcp-v2 login/);
    expect(failureHint('all fine')).toBeUndefined();
  });
});

describe('isBotWall', () => {
  it('detects rate limits and challenge pages', () => {
    expect(isBotWall(429, '')).toBe(true);
    expect(isBotWall(403, '<title>Access Denied</title>')).toBe(true);
    expect(isBotWall(200, '<title>Fahrrad kleinanzeigen.de</title>')).toBe(false);
  });
});

describe('parseHelpCommands', () => {
  it('reads the commands of the 2026-11-15 release', async () => {
    const commands = parseHelpCommands(await fixture('bot-help-2026-11-15.txt'));
    expect([...commands].sort()).toEqual(
      [
        'activate',
        'create-config',
        'delete',
        'diagnose',
        'download',
        'extend',
        'help',
        'list',
        'login',
        'publish',
        'reserve',
        'status',
        'update',
        'update-check',
        'update-content-hash',
        'verify',
        'version',
      ].sort(),
    );
    expect(unsupportedTools(commands).map((u) => u.command)).toEqual(['draft', 'fields']);
  });
});

describe('failureHint for categories', () => {
  it('names the sub-paths Kleinanzeigen asks for', () => {
    const err =
      "[ERROR] CategoryResolutionError: Kleinanzeigen asks for one more selection under '210/217'. Append one of these values to the category path: damen, herren, kinder, zubehoer, weiteres";
    expect(failureHint(err)).toBe(
      'The category "210/217" is not specific enough. Use one of these sub-paths: 210/217/damen, 210/217/herren, 210/217/kinder, 210/217/zubehoer, 210/217/weiteres (kleinanzeigen_update_ad, then retry).',
    );
  });
});
