import { z } from 'zod';
import type { ToolDeps } from '../tools/common.js';

const text = (lines: (string | false | undefined)[]) =>
  lines.filter((l): l is string => typeof l === 'string' && l !== '').join('\n');

export function registerPrompts({ server, config }: ToolDeps) {
  server.registerPrompt(
    'find_deal',
    {
      title: 'Find a good deal',
      description: 'Search Kleinanzeigen for an item, compare the best offers and judge the prices.',
      argsSchema: z.object({
        item: z.string().min(2).describe('What you are looking for, e.g. "Gazelle Damenrad 28 Zoll".'),
        location: z.string().optional().describe('Postcode or place.'),
        radius_km: z.string().optional().describe('e.g. "20".'),
        max_price: z.string().optional().describe('Upper limit in euros.'),
      }),
    },
    ({ item, location, radius_km, max_price }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: text([
              `Find "${item}" on Kleinanzeigen.`,
              location && `Near ${location}${radius_km ? ` (within ${radius_km} km)` : ''}.`,
              max_price && `At most ${max_price} €.`,
              '',
              'Steps:',
              '1. If a category fits, look up its id with kleinanzeigen_find_category.',
              '2. Use kleinanzeigen_search with 2-3 phrasings (sort "relevance" and "newest").',
              '3. Get the market price with kleinanzeigen_price_check (same keywords and area).',
              '4. Open the 5 most promising listings with kleinanzeigen_get_listing; check doubtful sellers with kleinanzeigen_get_seller_ads.',
              '5. Answer with a table (title, price, VB?, place/distance, condition, shipping, link), compare each price to the median and say which offer is best and why.',
              '6. Point out red flags (price far below market, no photos, vague descriptions, requests to pay outside Kleinanzeigen, a "private" seller with many similar items).',
              '7. If nothing fits, offer to save the search with kleinanzeigen_save_search so new listings can be checked later.',
            ]),
          },
        },
      ],
    }),
  );

  if (config.readOnly) return;

  server.registerPrompt(
    'create_ad',
    {
      title: 'Write and publish an ad',
      description:
        'Turn notes and photos into a complete Kleinanzeigen ad, with price research, then publish it.',
      argsSchema: z.object({
        item: z.string().min(2).describe('What you sell, with notes on condition, age, extras.'),
        images: z.string().optional().describe('Comma-separated absolute paths of photos.'),
        price_hint: z.string().optional().describe('Price you have in mind, if any.'),
      }),
    },
    ({ item, images, price_hint }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: text([
              `Help me sell this on Kleinanzeigen: ${item}`,
              images && `Photos: ${images}`,
              price_hint && `Price idea: ${price_hint}`,
              '',
              'Steps:',
              '1. Read kleinanzeigen://guide/ad-fields.',
              '2. Run kleinanzeigen_price_check for comparable offers near me and suggest a realistic price (VB or fixed), based on stats_trimmed.',
              '3. Find the category with kleinanzeigen_find_category (ad_path) and, if needed, kleinanzeigen_get_category_fields for special_attributes.',
              '4. Draft title and description and show them to me before saving.',
              '5. Save it with kleinanzeigen_create_ad, then publish with kleinanzeigen_publish_ads only after I agree.',
            ]),
          },
        },
      ],
    }),
  );
}
