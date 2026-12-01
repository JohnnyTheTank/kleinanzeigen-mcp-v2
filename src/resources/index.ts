import { ProtocolError, ProtocolErrorCode, ResourceTemplate } from '@modelcontextprotocol/server';
import { listLocalAds, readLocalAd } from '../bot/workspace.js';
import { CATEGORIES } from '../search/categories.js';
import { readSavedSearches, readSeen } from '../search/saved.js';
import type { ToolDeps } from '../tools/common.js';
import { UserFacingError } from '../util/errors.js';

const json = (uri: URL, data: unknown) => ({
  contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
});

export const AD_GUIDE = `# Writing an ad for kleinanzeigen-mcp-v2

Fields of kleinanzeigen_create_ad (they map 1:1 to kleinanzeigen-bot's ad files):

- title (10-65 characters): brand, model, size, condition. No ALL CAPS, no emojis.
- description (up to 4000 characters): condition, defects, age, original price, what is included, pickup/shipping.
- category: the most specific id path ("210/217/herren", "161/278") or a name ("Elektronik > Notebooks").
  kleinanzeigen_find_category returns the ad_path ("210/217"); listing URLs (…/c217) and kleinanzeigen_get_listing → category show ids too.
  Some categories need one more selection (Fahrräder: damen, herren, kinder, zubehoer, weiteres); if it is missing,
  the tools name the allowed sub-paths. kleinanzeigen_get_category_fields with the full path lists required fields.
- special_attributes: category specific fields, e.g. {"type_s": "city", "condition_s": "like_new"}.
  kleinanzeigen_get_category_fields lists keys and allowed values.
- price (whole euros) and price_type: FIXED (Festpreis), NEGOTIABLE (VB), GIVE_AWAY (Zu verschenken), NOT_APPLICABLE.
- shipping_type: PICKUP (Nur Abholung) or SHIPPING. shipping_options: one size group only —
  S: DHL_2, Hermes_Päckchen, Hermes_S · M: DHL_5, Hermes_M · L: DHL_10, DHL_20, DHL_31,5, Hermes_L.
- sell_directly ("Direkt kaufen"): needs SHIPPING, shipping_options and FIXED or NEGOTIABLE.
- images: absolute local paths inside KLEINANZEIGEN_UPLOAD_DIRS, first image is the cover, at most 20.
- contact: name, zipcode (5 digits), location; falls back to ad_defaults.contact in config.yaml.
- type: OFFER (Angebot) or WANTED (Gesuch).

Workflow: create_ad → (optional) verify_ads → publish_ads (public, asks for confirmation) or save_drafts (private).
Price research: kleinanzeigen_price_check for comparable listings near the user first (asking prices; ads sell for less).`;

export function registerResources({ server, config }: ToolDeps) {
  server.registerResource(
    'ad-guide',
    'kleinanzeigen://guide/ad-fields',
    {
      title: 'Ad field guide',
      description: 'How to fill in the fields of a Kleinanzeigen ad, with allowed values.',
      mimeType: 'text/markdown',
      cacheHint: { ttlMs: 60 * 60 * 1000, cacheScope: 'public' },
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: AD_GUIDE }] }),
  );

  server.registerResource(
    'categories',
    'kleinanzeigen://categories',
    {
      title: 'Kleinanzeigen categories',
      description:
        'All categories with id (for kleinanzeigen_search) and ad_path (for kleinanzeigen_create_ad).',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 24 * 60 * 60 * 1000, cacheScope: 'public' },
    },
    (uri) => json(uri, CATEGORIES),
  );

  server.registerResource(
    'saved-searches',
    'kleinanzeigen://saved-searches',
    {
      title: 'Saved searches',
      description: 'The saved searches of the workspace with the time of their last check.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri) => {
      const [{ searches, invalid }, seen] = await Promise.all([readSavedSearches(config), readSeen(config)]);
      return json(uri, {
        searches: Object.entries(searches).map(([name, filters]) => ({
          name,
          filters,
          last_checked: seen[name]?.last_checked ?? null,
        })),
        ...(invalid.length ? { invalid: invalid.map(({ name, error }) => ({ name, error })) } : {}),
      });
    },
  );

  server.registerResource(
    'local-ad',
    new ResourceTemplate('kleinanzeigen://local-ad/{name}', {
      list: async () => ({
        resources: (await listLocalAds(config)).map((ad) => ({
          uri: `kleinanzeigen://local-ad/${ad.slug}`,
          name: ad.slug,
          title: ad.title,
          mimeType: 'application/json',
        })),
      }),
    }),
    {
      title: 'Local ad',
      description: 'An ad prepared in the local workspace, as JSON.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri, vars) => {
      const name = Array.isArray(vars.name) ? vars.name[0] : vars.name;
      try {
        return json(uri, await readLocalAd(config, String(name)));
      } catch (err) {
        if (err instanceof UserFacingError)
          throw new ProtocolError(ProtocolErrorCode.InvalidParams, err.message);
        throw err;
      }
    },
  );
}
