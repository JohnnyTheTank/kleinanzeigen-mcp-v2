import { z } from 'zod';

/** Field rules follow kleinanzeigen-bot's ad.schema.json and the limits of the Kleinanzeigen form. */

export const AdType = z.enum(['OFFER', 'WANTED']).describe('OFFER = Angebot (selling), WANTED = Gesuch.');
export const PriceType = z
  .enum(['FIXED', 'NEGOTIABLE', 'GIVE_AWAY', 'NOT_APPLICABLE'])
  .describe('FIXED = Festpreis, NEGOTIABLE = VB, GIVE_AWAY = Zu verschenken.');
export const ShippingType = z
  .enum(['PICKUP', 'SHIPPING', 'NOT_APPLICABLE'])
  .describe('PICKUP = Nur Abholung, SHIPPING = Versand möglich.');

const SHIPPING_GROUPS: Record<string, 'S' | 'M' | 'L'> = {
  DHL_2: 'S',
  Hermes_Päckchen: 'S',
  Hermes_S: 'S',
  DHL_5: 'M',
  Hermes_M: 'M',
  DHL_10: 'L',
  DHL_20: 'L',
  'DHL_31,5': 'L',
  Hermes_L: 'L',
};
export const ShippingOption = z
  .enum(Object.keys(SHIPPING_GROUPS) as [string, ...string[]])
  .describe('Carrier preset. All options of one ad must be from the same size group (S, M or L).');

export const Slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,79}$/, 'Use lowercase letters, digits, "-" and "_" (max 80).')
  .describe('Name of the ad folder in the workspace (see kleinanzeigen_list_local_ads).');

export const Contact = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    zipcode: z
      .string()
      .regex(/^\d{5}$/, 'German postcode with 5 digits.')
      .optional(),
    location: z.string().trim().max(100).optional().describe('Place name, e.g. "Berlin - Mitte".'),
    street: z.string().trim().max(100).optional(),
  })
  .describe('Overrides ad_defaults.contact from config.yaml. Postcode decides where the ad is shown.');

export const AdFields = {
  title: z.string().trim().min(10).max(65).describe('10-65 characters.'),
  description: z.string().trim().min(1).max(4000).describe('Plain text, up to 4000 characters.'),
  category: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe(
      'The most specific category: an id path like "210/217/herren" or "161/278", or a name like "Elektronik > Notebooks". ' +
        'Some categories need a last selection (e.g. Fahrräder: damen, herren, kinder, zubehoer, weiteres); the error then lists it. ' +
        'Use kleinanzeigen_get_category_fields to see the extra fields a category needs.',
    ),
  type: AdType.default('OFFER'),
  price: z.number().int().min(0).max(99_999_999).optional().describe('Whole euros.'),
  price_type: PriceType.default('NEGOTIABLE'),
  shipping_type: ShippingType.default('PICKUP'),
  shipping_options: z.array(ShippingOption).max(9).optional(),
  sell_directly: z.boolean().optional().describe('"Direkt kaufen"; needs shipping options and a price.'),
  special_attributes: z
    .record(z.string().regex(/^[\w.]+$/), z.string().max(200))
    .optional()
    .describe('Category specific fields, e.g. {"condition_s": "like_new"}.'),
  contact: Contact.optional(),
  republication_interval: z.number().int().min(1).max(60).optional().describe('Days until republishing.'),
  active: z.boolean().optional().describe('false keeps the ad local; publish skips it.'),
};

export const AdInput = z.object(AdFields);
export type AdInput = z.infer<typeof AdInput>;

/** Cross-field rules the bot (or the Kleinanzeigen form) would otherwise reject later. */
export function adRuleErrors(ad: Partial<AdInput>): string[] {
  const errors: string[] = [];
  const needsPrice =
    ad.price_type === 'FIXED' || ad.price_type === 'NEGOTIABLE' || ad.price_type === undefined;
  if (needsPrice && ad.price === undefined && ad.type !== 'WANTED') {
    errors.push('price is required for price_type FIXED or NEGOTIABLE.');
  }
  if (ad.shipping_options?.length) {
    if (ad.shipping_type !== 'SHIPPING') errors.push('shipping_options need shipping_type SHIPPING.');
    const groups = new Set(ad.shipping_options.map((o) => SHIPPING_GROUPS[o]));
    if (groups.size > 1) errors.push('shipping_options must all be from one size group (S, M or L).');
  }
  if (ad.sell_directly) {
    if (ad.shipping_type !== 'SHIPPING' || !ad.shipping_options?.length) {
      errors.push('sell_directly needs shipping_type SHIPPING and at least one shipping option.');
    }
    if (ad.price_type !== 'FIXED' && ad.price_type !== 'NEGOTIABLE') {
      errors.push('sell_directly needs price_type FIXED or NEGOTIABLE.');
    }
  }
  return errors;
}

export const LocalAd = z.object({
  slug: z.string(),
  file: z.string().describe('Absolute path of the ad YAML file.'),
  id: z.number().int().nullable().describe('Online ad id once published, otherwise null.'),
  active: z.boolean(),
  type: z.string().optional(),
  title: z.string(),
  category: z.string().optional(),
  price: z.number().nullable(),
  price_type: z.string().optional(),
  shipping_type: z.string().optional(),
  images: z.array(z.string()),
  description: z.string().optional(),
  online_state: z.string().optional(),
  expires_on: z.string().optional(),
  created_on: z.string().optional(),
  updated_on: z.string().optional(),
  status: z.string().optional().describe('From the bot: draft, changed, due, published-local or disabled.'),
});
export type LocalAd = z.infer<typeof LocalAd>;

export const OnlineAd = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string().describe('active, reserved or inactive.'),
  expires: z.string().optional(),
  url: z.string(),
});
export type OnlineAd = z.infer<typeof OnlineAd>;

export const BotRunSummary = z.object({
  ok: z.boolean(),
  exit_code: z.number().int().nullable(),
  summary: z.string().optional().describe('The bot\'s "DONE: …" line.'),
  errors: z.array(z.string()).describe('Warning and error lines from the bot.'),
  log_tail: z.array(z.string()).describe('Last lines of the bot log.'),
});
export type BotRunSummary = z.infer<typeof BotRunSummary>;
