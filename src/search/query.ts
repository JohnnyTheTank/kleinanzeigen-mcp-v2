import { z } from 'zod';
import { UserFacingError } from '../util/errors.js';
import type { SiteClient } from './client.js';
import { parseSearchPage } from './parse.js';
import type { SearchResult } from './schemas.js';

/** The filters of a Kleinanzeigen search, shared by search, price check and saved searches. */
export const SearchFilters = {
  query: z
    .string()
    .trim()
    .max(100)
    .default('')
    .describe('Keywords, e.g. "Gazelle Damenrad". May be empty with a category.'),
  location: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe('Postcode or place, e.g. "10115" or "München". Empty = all of Germany.'),
  radius_km: z
    .union([
      z.literal(5),
      z.literal(10),
      z.literal(20),
      z.literal(30),
      z.literal(50),
      z.literal(100),
      z.literal(150),
      z.literal(200),
    ])
    .optional()
    .describe('Radius around location in km.'),
  min_price: z.number().int().min(0).optional(),
  max_price: z.number().int().min(0).optional(),
  category_id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Kleinanzeigen category id. Look it up with kleinanzeigen_find_category instead of guessing.'),
  ad_type: z
    .enum(['offer', 'wanted'])
    .optional()
    .describe('offer = Angebote, wanted = Gesuche. Default: both.'),
  seller: z.enum(['private', 'commercial']).optional().describe('Only private or only commercial sellers.'),
  shipping: z
    .enum(['shipping', 'pickup'])
    .optional()
    .describe('shipping = only "Versand möglich", pickup = only "Nur Abholung". Default: both.'),
};

export const SearchFiltersSchema = z.object(SearchFilters);
export type SearchFilters = z.infer<typeof SearchFiltersSchema>;

export const SortSchema = z
  .enum(['relevance', 'newest', 'price'])
  .default('relevance')
  .describe('"price" = cheapest first.');

export interface SearchRequest extends SearchFilters {
  sort?: 'relevance' | 'newest' | 'price';
  page?: number;
}

/** Rejects searches Kleinanzeigen cannot answer sensibly. */
export function validateSearch(a: SearchFilters): void {
  if (!a.query && !a.category_id && !a.location) {
    throw new UserFacingError('Give a query, a category_id or a location.');
  }
  if (a.min_price !== undefined && a.max_price !== undefined && a.min_price > a.max_price) {
    throw new UserFacingError('min_price is larger than max_price.');
  }
}

/** The search form URL; kleinanzeigen.de redirects it to the canonical result URL. */
export function searchPath(a: SearchRequest): string {
  const q = new URLSearchParams();
  q.set('keywords', a.query);
  if (a.location) q.set('locationStr', a.location);
  if (a.location && a.radius_km) q.set('radius', String(a.radius_km));
  if (a.min_price !== undefined) q.set('minPrice', String(a.min_price));
  if (a.max_price !== undefined) q.set('maxPrice', String(a.max_price));
  if (a.category_id) q.set('categoryId', String(a.category_id));
  if (a.ad_type) q.set('adType', a.ad_type === 'offer' ? 'OFFER' : 'WANTED');
  if (a.seller) q.set('posterType', a.seller === 'private' ? 'PRIVATE' : 'COMMERCIAL');
  if (a.shipping) q.set('shipping', a.shipping === 'shipping' ? 'true' : 'false');
  if (a.sort === 'newest') q.set('sortingField', 'SORTING_DATE');
  if (a.sort === 'price') q.set('sortingField', 'PRICE_AMOUNT');
  if (a.page && a.page > 1) q.set('pageNum', String(a.page));
  return `/s-suchanfrage.html?${q}`;
}

/** Validates, fetches and parses one result page. */
export async function runSearch(
  site: SiteClient,
  a: SearchRequest,
  signal?: AbortSignal,
): Promise<SearchResult> {
  validateSearch(a);
  const page = await site.get(searchPath(a), signal);
  if (page.status >= 400)
    throw new UserFacingError(`kleinanzeigen.de answered ${page.status} for this search.`);
  return parseSearchPage(page.html, page.url);
}
