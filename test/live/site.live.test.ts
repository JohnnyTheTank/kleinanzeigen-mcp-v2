/**
 * Early warning for HTML changes on kleinanzeigen.de: three polite requests (a search, one listing,
 * its seller's ad list) through the real parsers. Runs weekly in .github/workflows/live-check.yml.
 */
import { describe, expect, it } from 'vitest';
import { SiteClient } from '../../src/search/client.js';
import { parseListingPage, parseSellerPage } from '../../src/search/parse.js';
import { runSearch } from '../../src/search/query.js';
import type { ListingDetail, SearchResult } from '../../src/search/schemas.js';
import { USER_AGENT } from '../../src/server.js';
import { sellerPath } from '../../src/tools/search.js';

const site = new SiteClient({
  baseUrl: 'https://www.kleinanzeigen.de',
  timeoutMs: 30_000,
  minIntervalMs: 3_000,
  userAgent: USER_AGENT,
});

let search: SearchResult;
let listing: ListingDetail | null = null;

describe('kleinanzeigen.de', () => {
  it('search pages still parse', async () => {
    search = await runSearch(site, { query: 'fahrrad', location: '10115', radius_km: 20, sort: 'newest' });
    expect(search.total, 'total').toBeGreaterThan(100);
    expect(search.items.length, 'items').toBeGreaterThanOrEqual(10);
    expect(search.next_page).toBe(2);
    for (const item of search.items) {
      expect(item.id).toMatch(/^\d+$/);
      expect(item.title.length, `title of ${item.id}`).toBeGreaterThan(0);
      expect(item.url).toMatch(/^https:\/\/www\.kleinanzeigen\.de\/s-anzeige\//);
      expect(item.location, `location of ${item.id}`).toMatch(/^\d{5} /);
    }
    const priced = search.items.filter((i) => i.price?.amount_eur != null);
    expect(priced.length / search.items.length, 'share with a price').toBeGreaterThan(0.5);
    expect(search.items.filter((i) => i.posted_date).length, 'cards with a date').toBeGreaterThan(5);
    expect(
      search.items.filter((i) => i.distance_km !== undefined).length,
      'cards with a distance',
    ).toBeGreaterThan(5);
  });

  it('listing pages still parse', async () => {
    // Newest private listing: top ads (no date) are usually shops.
    const pick = search.items.find((i) => i.posted_date && !i.shop) ?? search.items[0];
    expect(pick).toBeDefined();
    const page = await site.get(pick?.url ?? '');
    listing = parseListingPage(page.html, page.url);
    expect(listing, `listing ${pick?.url}`).not.toBeNull();
    expect(listing?.id).toBe(pick?.id);
    expect(listing?.title.length).toBeGreaterThan(0);
    expect(listing?.description.length).toBeGreaterThan(0);
    expect(listing?.posted_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(listing?.category.length).toBeGreaterThan(0);
    expect(listing?.seller?.user_id).toMatch(/^\d+$/);
  });

  it('seller ad lists still parse', async () => {
    const id = listing?.seller?.user_id;
    expect(id).toBeDefined();
    const page = await site.get(sellerPath(id ?? ''));
    const ads = parseSellerPage(page.html, page.url);
    expect(ads.seller.name, 'seller name').toBeDefined();
    expect(ads.items.length, 'seller ads').toBeGreaterThan(0);
    expect(ads.items.map((i) => i.id)).toContain(listing?.id);
    for (const item of ads.items) {
      expect(item.title.length, `title of ${item.id}`).toBeGreaterThan(0);
      expect(item.url).toMatch(/\/s-anzeige\//);
    }
  });
});
