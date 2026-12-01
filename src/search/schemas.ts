import { z } from 'zod';

export const Price = z.object({
  text: z.string().describe('Price as shown, e.g. "1.949 € VB" or "Zu verschenken".'),
  amount_eur: z.number().nullable().describe('Parsed amount in euros, null when there is none.'),
  negotiable: z.boolean().describe('"VB" (Verhandlungsbasis).'),
  give_away: z.boolean().describe('"Zu verschenken".'),
});
export type Price = z.infer<typeof Price>;

export const ListingSummary = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  price: Price.nullable(),
  old_price: z.string().optional().describe('Crossed-out earlier price, when the seller lowered it.'),
  location: z.string().optional().describe('Postcode and place, e.g. "28201 Buntentor".'),
  distance: z.string().optional().describe('Distance from the searched place, e.g. "7 km".'),
  distance_km: z.number().optional().describe('distance as a number.'),
  posted: z
    .string()
    .optional()
    .describe('As shown, e.g. "Heute, 10:28" or "27.11.2026". Missing on top ads.'),
  posted_date: z
    .string()
    .optional()
    .describe('posted as a calendar date (YYYY-MM-DD, German time). Missing on top ads.'),
  snippet: z.string().optional(),
  shipping: z.string().optional().describe('"Versand möglich" or "Nur Abholung".'),
  wanted: z
    .boolean()
    .optional()
    .describe('true for a "Gesuch" (someone looking for the item, not selling it).'),
  tags: z
    .array(z.string())
    .optional()
    .describe('Other labels on the card, e.g. "Gesuch" or "Direkt kaufen".'),
  shop: z.string().optional().describe('Name of the commercial shop, for PRO sellers.'),
  image: z.string().optional(),
  image_count: z.number().int().optional(),
});
export type ListingSummary = z.infer<typeof ListingSummary>;

export const SearchResult = z.object({
  url: z.string().describe('The canonical result URL on kleinanzeigen.de.'),
  page: z.number().int(),
  next_page: z.number().int().nullable(),
  total: z.number().int().nullable().describe('Total matches as reported by Kleinanzeigen.'),
  items: z.array(ListingSummary).describe('The matches; total counts these.'),
  nearby_items: z
    .array(ListingSummary)
    .optional()
    .describe('Suggestions Kleinanzeigen appends from outside the search (wider radius or looser match).'),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const ListingDetail = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  status: z.enum(['active', 'reserved', 'deleted', 'sold']).describe('From the title badge on the page.'),
  price: Price.nullable(),
  old_price: z.string().optional(),
  shipping: z.string().optional(),
  location: z.string().optional(),
  region: z.string().optional(),
  coordinates: z.object({ lat: z.number(), lon: z.number() }).optional(),
  posted: z.string().optional(),
  posted_date: z.string().optional().describe('posted as YYYY-MM-DD.'),
  category: z.array(z.object({ name: z.string(), id: z.string().optional() })),
  attributes: z.record(z.string(), z.string()).describe('Details such as "Zustand" or "Art".'),
  features: z.array(z.string()).describe('Ticked equipment features, when the category has them.'),
  description: z.string(),
  images: z.array(z.string()),
  seller: z
    .object({
      name: z.string().optional(),
      user_id: z.string().optional(),
      type: z.string().optional().describe('"Privater Nutzer" or "Gewerblicher Nutzer".'),
      active_since: z.string().optional(),
      badges: z.array(z.string()),
      other_ads_url: z.string().optional(),
    })
    .optional(),
});
export type ListingDetail = z.infer<typeof ListingDetail>;

export const SellerAds = z.object({
  url: z.string(),
  page: z.number().int(),
  next_page: z.number().int().nullable().describe('Call again with this page for more ads (25 per page).'),
  seller: z.object({
    user_id: z.string(),
    name: z.string().optional(),
    type: z.string().optional().describe('"Privater Nutzer" or "Gewerblicher Nutzer".'),
    active_since: z.string().optional(),
    badges: z.array(z.string()),
  }),
  items: z.array(ListingSummary).describe("The seller's public ads shown on their profile page."),
});
export type SellerAds = z.infer<typeof SellerAds>;
