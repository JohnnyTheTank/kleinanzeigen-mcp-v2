import { type HTMLElement, parse } from 'node-html-parser';
import type { ListingDetail, ListingSummary, Price, SearchResult, SellerAds } from './schemas.js';

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const opt = (s: string | undefined) => {
  const c = clean(s);
  return c === '' ? undefined : c;
};

/** "1.949 € VB" → 1949; "12,50 €" → 12.5. */
export function parsePrice(text: string | undefined): Price | null {
  const t = clean(text);
  if (!t) return null;
  const giveAway = /zu verschenken/i.test(t);
  const m = t.match(/(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?\s*€/);
  const amount = m ? Number(`${(m[1] ?? '').replace(/\./g, '')}.${m[2] ?? '0'}`) : giveAway ? 0 : null;
  return { text: t, amount_eur: amount, negotiable: /\bVB\b/.test(t), give_away: giveAway };
}

const berlinDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** "Heute, 10:28" / "Gestern, 18:02" / "27.11.2026" → "2026-11-27" (calendar day in Germany). */
export function parsePostedDate(text: string | undefined, now: Date = new Date()): string | undefined {
  const t = clean(text);
  const dmy = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (dmy) return `${dmy[3]}-${(dmy[2] ?? '').padStart(2, '0')}-${(dmy[1] ?? '').padStart(2, '0')}`;
  const today = berlinDay.format(now);
  if (/^heute\b/i.test(t)) return today;
  if (/^gestern\b/i.test(t)) {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  return undefined;
}

/** "7 km" → 7, "1.234 km" → 1234. */
export function parseDistanceKm(text: string | undefined): number | undefined {
  const m = clean(text).match(/^(\d[\d.]*(?:,\d+)?)\s*km$/);
  return m?.[1] ? Number(m[1].replace(/\./g, '').replace(',', '.')) : undefined;
}

function elementChildren(el: HTMLElement | undefined | null): HTMLElement[] {
  return (el?.childNodes ?? []).filter((n): n is HTMLElement => n.nodeType === 1);
}

function absolute(base: string, href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    return new URL(href, base).href;
  } catch {
    return undefined;
  }
}

/** Use the large rendition of a Kleinanzeigen image URL. */
function largeImage(src: string | undefined): string | undefined {
  if (!src) return undefined;
  return src.replace(/\?rule=\$_\d+\.(?:AUTO|JPG)/, '?rule=$_59.AUTO');
}

function pageFromUrl(url: string): number {
  const m = url.match(/[/-]seite:(\d+)\//);
  return m ? Number(m[1]) : 1;
}

/** One result card (<article data-adid>) of a search page. */
function parseCard(article: HTMLElement, id: string, finalUrl: string, now: Date): ListingSummary {
  const href = article.getAttribute('data-href') ?? article.querySelector('h3 a')?.getAttribute('href');
  const h3 = article.querySelector('h3');
  const textBlock = h3?.parentNode as HTMLElement | undefined;
  const blockChildren = elementChildren(textBlock);
  const snippet = blockChildren.find((c) => c.tagName === 'P');
  const priceDiv = blockChildren.find((c) => c.tagName === 'DIV');
  const prices = priceDiv ? priceDiv.querySelectorAll('p').map((p) => clean(p.text)) : [];

  // Content column: [meta (location, distance, date)] [title block] [tags] [shop]
  const content = elementChildren(article)[1];
  const blocks = elementChildren(content);
  const spans = blocks[0]?.querySelectorAll('span').map((s) => clean(s.text)) ?? [];
  const distance = spans.find((s) => /^\(.*km\)$/.test(s))?.slice(1, -1);
  const metaSpans = spans.filter((s) => !/^\(.*km\)$/.test(s));
  // Kleinanzeigen puts labels such as "Versand möglich", "Nur Abholung" or "Gesuch" in the same slot.
  const tags = blocks
    .slice(2)
    .filter((b) => !b.querySelector('a[href^="/pro/"]'))
    .flatMap((b) => {
      const spanTexts = b.querySelectorAll('span').map((x) => clean(x.text));
      return spanTexts.length ? spanTexts : [clean(b.text)];
    })
    .filter((t) => t !== '');
  const shipping = tags.find((t) => /versand|abholung/i.test(t));
  const otherTags = tags.filter((t) => t !== shipping);
  const shopLink =
    article.querySelector('a[href^="/pro/"] span') ?? article.querySelector('a[href^="/pro/"]');
  const img = article.querySelector('img');
  const countText = article.querySelector('[data-image-container] > div')?.text;

  return {
    id,
    title: clean(h3?.text),
    url: absolute(finalUrl, href) ?? '',
    price: parsePrice(prices[0]),
    ...(prices[1] ? { old_price: prices[1] } : {}),
    ...(metaSpans[0] ? { location: metaSpans[0] } : {}),
    ...(distance ? { distance } : {}),
    ...(parseDistanceKm(distance) !== undefined ? { distance_km: parseDistanceKm(distance) } : {}),
    ...(metaSpans[1] ? { posted: metaSpans[1] } : {}),
    ...(parsePostedDate(metaSpans[1], now) ? { posted_date: parsePostedDate(metaSpans[1], now) } : {}),
    ...(opt(snippet?.text) ? { snippet: opt(snippet?.text) } : {}),
    ...(shipping ? { shipping } : {}),
    ...(otherTags.some((t) => /^gesuch$/i.test(t)) ? { wanted: true } : {}),
    ...(otherTags.length ? { tags: otherTags } : {}),
    ...(opt(shopLink?.text) && shopLink?.text !== 'PRO' ? { shop: opt(shopLink?.text) } : {}),
    ...(img ? { image: largeImage(img.getAttribute('src')) } : {}),
    ...(countText && /^\d+$/.test(clean(countText)) ? { image_count: Number(clean(countText)) } : {}),
  };
}

function parseCards(
  root: HTMLElement | null,
  finalUrl: string,
  seen: Set<string>,
  now: Date,
): ListingSummary[] {
  const items: ListingSummary[] = [];
  for (const article of root?.querySelectorAll('article[data-adid]') ?? []) {
    const id = article.getAttribute('data-adid');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push(parseCard(article, id, finalUrl, now));
  }
  return items;
}

/** Parses a search result page (the Astro based layout used since autumn 2026). */
export function parseSearchPage(html: string, finalUrl: string, now: Date = new Date()): SearchResult {
  const root = parse(html);
  const seen = new Set<string>();
  // Real matches are in #srchrslt-adtable. Below them Kleinanzeigen may append suggestions from
  // outside the search (#srchrslt-adtable-altads: wider radius, looser match); keep those apart.
  const mainList = root.querySelector('#srchrslt-adtable');
  const altList = root.querySelector('#srchrslt-adtable-altads');
  const items = parseCards(mainList ?? root, finalUrl, seen, now);
  const nearby = parseCards(altList, finalUrl, seen, now);

  const text = clean(root.querySelector('body')?.text ?? root.text);
  let total: number | null = null;
  const totalMatch = text.match(/\d[\d.]*\s*-\s*\d[\d.]*\s+von\s+(\d[\d.]*)\s+Ergebnis/);
  if (totalMatch?.[1]) total = Number(totalMatch[1].replace(/\./g, ''));
  else if (/Es wurden keine Ergebnisse/i.test(text)) total = 0;
  else if (/\b(\d[\d.]*)\s+Ergebnis/.test(text) && items.length === 0) total = 0;

  const page = pageFromUrl(finalUrl);
  const hasNext = root
    .querySelectorAll('a[href]')
    .some((a) => (a.getAttribute('href') ?? '').match(new RegExp(`[/-]seite:${page + 1}/`)) !== null);
  return {
    url: finalUrl,
    page,
    next_page: hasNext ? page + 1 : null,
    total,
    items,
    ...(nearby.length ? { nearby_items: nearby } : {}),
  };
}

function htmlToText(el: HTMLElement | null): string {
  if (!el) return '';
  const withBreaks = el.innerHTML.replace(/<br\s*\/?>/gi, '\n');
  return parse(`<div>${withBreaks}</div>`)
    .text.split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Parses a listing page (/s-anzeige/...). Returns null when the page is not a listing. */
export function parseListingPage(
  html: string,
  finalUrl: string,
  now: Date = new Date(),
): ListingDetail | null {
  const root = parse(html);
  const titleEl = root.querySelector('#viewad-title');
  if (!titleEl) return null;

  const idBox = root.querySelectorAll('#viewad-ad-id-box li').map((li) => clean(li.text));
  const id = idBox[1] ?? finalUrl.match(/\/(\d{6,})(?:-|$)/)?.[1] ?? '';

  let title = clean(titleEl.text);
  let status: ListingDetail['status'] = 'active';
  const badge = title.match(/^(Reserviert|Gelöscht|Verkauft)\s*•\s*/i);
  if (badge?.[1]) {
    const b = badge[1].toLowerCase();
    status = b === 'reserviert' ? 'reserved' : b === 'verkauft' ? 'sold' : 'deleted';
    title = title.slice(badge[0].length);
  }

  const meta = (prop: string) => root.querySelector(`meta[property="${prop}"]`)?.getAttribute('content');
  const lat = Number(meta('og:latitude'));
  const lon = Number(meta('og:longitude'));

  const attributes: Record<string, string> = {};
  for (const li of root.querySelectorAll('#viewad-details .addetailslist--detail')) {
    const valueEl = li.querySelector('.addetailslist--detail--value');
    const value = clean(valueEl?.text);
    const label = clean(li.text.slice(0, Math.max(0, li.text.length - (valueEl?.text.length ?? 0))));
    if (label) attributes[label] = value;
  }

  const features = root
    .querySelectorAll('#viewad-configuration .checktag, .checktaglist .checktag')
    .map((c) => clean(c.text));

  const crumbs = root.querySelectorAll('#vap-brdcrmb a.breadcrump-link').slice(1);
  const category = crumbs.map((a) => {
    const catId = (a.getAttribute('href') ?? '').match(/\/c(\d+)(?:$|[/?l])/)?.[1];
    return { name: clean(a.text), ...(catId ? { id: catId } : {}) };
  });

  const images = [
    ...new Set(
      root
        .querySelectorAll('img[itemprop="image"]')
        .map((i) => largeImage(i.getAttribute('data-imgsrc') ?? i.getAttribute('src')))
        .filter((s): s is string => Boolean(s)),
    ),
  ];

  const contact = root.querySelector('#viewad-contact');
  let seller: ListingDetail['seller'];
  if (contact) {
    const profileLink = contact.querySelector('.userprofile-vip a');
    const href = profileLink?.getAttribute('href');
    const details = contact.querySelectorAll('.userprofile-vip-details-text').map((d) => clean(d.text));
    seller = {
      ...(opt(profileLink?.text) ? { name: opt(profileLink?.text) } : {}),
      ...(href?.match(/userId=(\d+)/)?.[1] ? { user_id: href.match(/userId=(\d+)/)?.[1] } : {}),
      ...(details.find((d) => /nutzer/i.test(d)) ? { type: details.find((d) => /nutzer/i.test(d)) } : {}),
      ...(details.find((d) => /aktiv seit/i.test(d))
        ? { active_since: details.find((d) => /aktiv seit/i.test(d))?.replace(/^Aktiv seit\s*/i, '') }
        : {}),
      badges: contact.querySelectorAll('.userbadge-tag').map((b) => clean(b.text)),
      ...(href ? { other_ads_url: absolute(finalUrl, href) } : {}),
    };
  }

  const shipping = opt(root.querySelector('.boxedarticle--details--shipping')?.text);
  const oldPrice = opt(root.querySelector('.boxedarticle--old-price')?.text);
  const location = opt(root.querySelector('#viewad-locality')?.text);
  const region = opt(meta('og:region'));
  const posted = opt(root.querySelector('#viewad-extra-info span')?.text);
  const postedDate = parsePostedDate(posted, now);

  return {
    id,
    url: meta('og:url') ?? finalUrl,
    title,
    status,
    price: parsePrice(root.querySelector('#viewad-price')?.text),
    ...(oldPrice ? { old_price: oldPrice } : {}),
    ...(shipping ? { shipping } : {}),
    ...(location ? { location } : {}),
    ...(region ? { region } : {}),
    ...(Number.isFinite(lat) && Number.isFinite(lon) && meta('og:latitude')
      ? { coordinates: { lat, lon } }
      : {}),
    ...(posted ? { posted } : {}),
    ...(postedDate ? { posted_date: postedDate } : {}),
    category,
    attributes,
    features,
    description: htmlToText(root.querySelector('#viewad-description-text')),
    images,
    ...(seller ? { seller } : {}),
  };
}

/** One card of a seller's ad list (/s-bestandsliste.html, the older "aditem" layout). */
function parseSellerCard(article: HTMLElement, id: string, finalUrl: string, now: Date): ListingSummary {
  // The title is a link, or for some ads a plain <span class="ellipsis ref-not-linked" data-url>.
  const heading = article.querySelector('.aditem-main--middle h2') ?? article.querySelector('h2');
  const link = heading?.querySelector('a, [data-url]');
  const href =
    article.getAttribute('data-href') ?? link?.getAttribute('href') ?? link?.getAttribute('data-url');
  const location = opt(article.querySelector('.aditem-main--top--left')?.text);
  const posted = opt(article.querySelector('.aditem-main--top--right')?.text);
  const postedDate = parsePostedDate(posted, now);
  const snippet = opt(article.querySelector('.aditem-main--middle--description')?.text);
  const price = article.querySelector('.aditem-main--middle--price-shipping--price');
  const oldPrice = opt(article.querySelector('.aditem-main--middle--price-shipping--old-price')?.text);
  const shipping = opt(article.querySelector('.aditem-main--middle--price-shipping--shipping')?.text);
  const tags = article
    .querySelectorAll('.aditem-main--bottom .simpletag, .aditem-main--bottom .text-module-end span')
    .map((t) => clean(t.text))
    .filter((t) => t !== '');
  const img = article.querySelector('img');
  const count = clean(article.querySelector('.galleryimage--counter')?.text);
  return {
    id,
    title: clean((link ?? heading)?.text),
    url: absolute(finalUrl, href) ?? '',
    price: parsePrice(price?.text),
    ...(oldPrice ? { old_price: oldPrice } : {}),
    ...(location ? { location } : {}),
    ...(posted ? { posted } : {}),
    ...(postedDate ? { posted_date: postedDate } : {}),
    ...(snippet ? { snippet } : {}),
    ...(shipping ? { shipping } : {}),
    ...(tags.some((t) => /^gesuch$/i.test(t)) ? { wanted: true } : {}),
    ...(tags.length ? { tags } : {}),
    ...(img ? { image: largeImage(img.getAttribute('srcset') ?? img.getAttribute('src')) } : {}),
    ...(/^\d+$/.test(count) ? { image_count: Number(count) } : {}),
  };
}

/** Parses the public ad list of one seller (/s-bestandsliste.html?userId=...). */
export function parseSellerPage(html: string, finalUrl: string, now: Date = new Date()): SellerAds {
  const root = parse(html);
  const profile = root.querySelector('.userprofile');
  const details = profile?.querySelectorAll('.userprofile-details-text').map((d) => clean(d.text)) ?? [];
  const name = opt(profile?.querySelector('.userprofile--name')?.text.replace(/^\s*Profil von\s*/i, ''));
  const userId = finalUrl.match(/userId=(\d+)/)?.[1] ?? profile?.getAttribute('data-followed-user') ?? '';
  const type = details.find((d) => /nutzer/i.test(d));
  const activeSince = details.find((d) => /aktiv seit/i.test(d))?.replace(/^Aktiv seit\s*/i, '');
  // 25 ads per page; further pages are linked as ?userId=...&pageNum=2.
  const page = Number(finalUrl.match(/[?&]pageNum=(\d+)/)?.[1] ?? 1);
  const hasNext = root
    .querySelectorAll('a[href*="s-bestandsliste.html"]')
    .some((a) => new RegExp(`[?&]pageNum=${page + 1}(?:&|$)`).test(a.getAttribute('href') ?? ''));
  const seen = new Set<string>();
  const items: ListingSummary[] = [];
  for (const article of root.querySelectorAll('article[data-adid]')) {
    const id = article.getAttribute('data-adid');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push(
      article.classList.contains('aditem')
        ? parseSellerCard(article, id, finalUrl, now)
        : parseCard(article, id, finalUrl, now),
    );
  }
  return {
    url: finalUrl,
    page,
    next_page: hasNext ? page + 1 : null,
    seller: {
      user_id: userId,
      ...(name ? { name } : {}),
      ...(type ? { type } : {}),
      ...(activeSince ? { active_since: activeSince } : {}),
      badges: profile?.querySelectorAll('.userbadge-tag').map((b) => clean(b.text)) ?? [],
    },
    items,
  };
}
