import { parse } from 'node-html-parser';
import { z } from 'zod';
import data from './categories.json' with { type: 'json' };

export const Category = z.object({
  id: z.number().int().describe('Use as category_id in kleinanzeigen_search.'),
  name: z.string(),
  parent_id: z.number().int().nullable(),
  path: z.string().describe('e.g. "Auto, Rad & Boot > Fahrräder & Zubehör".'),
  ad_path: z.string().describe('Id path for the category field of kleinanzeigen_create_ad, e.g. "210/217".'),
});
export type Category = z.infer<typeof Category>;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Reads the two-level category tree of https://www.kleinanzeigen.de/s-kategorien.html. */
export function parseCategoryPage(html: string): Category[] {
  const root = parse(html);
  const out: Category[] = [];
  const idOf = (href: string | undefined) => Number(href?.match(/\/c(\d+)(?:$|[/?])/)?.[1] ?? Number.NaN);
  for (const li of root.querySelectorAll('ul.treelist > li')) {
    const top = li.querySelector('.treelist-headline a');
    const topId = idOf(top?.getAttribute('href'));
    if (!top || !Number.isInteger(topId)) continue;
    const topName = clean(top.text);
    out.push({ id: topId, name: topName, parent_id: null, path: topName, ad_path: String(topId) });
    for (const a of li.querySelectorAll('ul > li > a')) {
      const id = idOf(a.getAttribute('href'));
      if (!Number.isInteger(id) || id === topId) continue;
      const name = clean(a.text);
      out.push({ id, name, parent_id: topId, path: `${topName} > ${name}`, ad_path: `${topId}/${id}` });
    }
  }
  return out;
}

export const CATEGORIES: readonly Category[] = data as Category[];

/** Lower case, punctuation dropped; umlauts spelled out (ä → ae, ß → ss) or, with `plain`, reduced (ä → a). */
export function normalize(s: string, plain = false): string {
  const folded = plain
    ? s.toLowerCase().replace(/ß/g, 'ss')
    : s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  return folded
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Everyday words for items whose category name does not contain them (keys normalized, see
 * normalize). Category names come from the site; these hints are ours, so keep them obvious.
 */
const ITEM_WORDS: Record<string, number[]> = {
  sofa: [88],
  couch: [88],
  sessel: [88],
  regal: [88, 93],
  schrank: [81, 88],
  kommode: [81, 88],
  bett: [81, 20],
  matratze: [81],
  tisch: [86, 88, 93],
  stuhl: [86, 93],
  lampe: [82],
  teppich: [90],
  vorhang: [90],
  pflanze: [89],
  rasenmaeher: [89],
  grill: [89],
  werkzeug: [84],
  bohrmaschine: [84],
  akkuschrauber: [84],
  saege: [84],
  waschmaschine: [176],
  trockner: [176],
  kuehlschrank: [176],
  spuelmaschine: [176],
  staubsauger: [176],
  kaffeemaschine: [176],
  mikrowelle: [176],
  handy: [173],
  iphone: [173],
  smartphone: [173],
  laptop: [278],
  macbook: [278],
  computer: [228],
  pc: [228],
  monitor: [225],
  drucker: [225],
  tablet: [285],
  ipad: [285],
  kindle: [285],
  smartwatch: [405],
  fernseher: [175],
  tv: [175],
  beamer: [175],
  kamera: [245],
  objektiv: [245],
  kopfhoerer: [172],
  lautsprecher: [172],
  verstaerker: [172],
  playstation: [279],
  xbox: [279],
  nintendo: [279],
  konsole: [279],
  spiel: [227, 23],
  lego: [23],
  puppe: [23],
  playmobil: [23],
  kindersitz: [21],
  babyschale: [21],
  buggy: [25],
  ebike: [217],
  rad: [217],
  fahrrad: [217],
  motorrad: [305],
  roller: [305],
  reifen: [223],
  felgen: [223],
  anhaenger: [276],
  wohnmobil: [220],
  gitarre: [74],
  klavier: [74],
  keyboard: [74, 225],
  schlagzeug: [74],
  buch: [76],
  dvd: [79],
  schallplatte: [78],
  vinyl: [78],
  jacke: [154, 160],
  kleid: [154],
  hose: [154, 160],
  schuhe: [159, 158],
  sneaker: [159, 158],
  tasche: [156],
  uhr: [157],
  schmuck: [157],
  zelt: [230],
  ski: [230],
  fitness: [230],
  hund: [134],
  katze: [136],
  wohnung: [203],
  antiquitaet: [240],
  briefmarken: [234],
  muenzen: [234],
};

/** Both spellings, so "fahrrad" finds "Fahrräder" and "fahrraeder" does too. */
const variants = (s: string) => [...new Set([normalize(s), normalize(s, true)])];

/** Best matches for a free-text query: every word must appear in the path; name hits rank first. */
export function findCategories(query: string, limit = 10, categories = CATEGORIES): Category[] {
  const words = normalize(query).split(' ').filter(Boolean);
  const plainWords = normalize(query, true).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const scored: { c: Category; score: number }[] = [];
  for (const c of categories) {
    const names = variants(c.name);
    const paths = variants(c.path);
    let score = 0;
    let all = true;
    for (const [i, word] of words.entries()) {
      const forms = [...new Set([word, plainWords[i] ?? word])];
      const inName = (test: (n: string) => boolean) => names.some(test);
      if (forms.some((w) => inName((n) => n === w))) score += 10;
      else if (forms.some((w) => ITEM_WORDS[w]?.includes(c.id))) score += 8;
      else if (forms.some((w) => inName((n) => n.split(' ').some((t) => t.startsWith(w))))) score += 5;
      else if (forms.some((w) => inName((n) => n.includes(w)))) score += 3;
      else if (forms.some((w) => paths.some((p) => p.includes(w)))) score += 1;
      else {
        all = false;
        break;
      }
    }
    if (!all) continue;
    if (c.parent_id !== null) score += 0.5;
    scored.push({ c, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.c.path.localeCompare(b.c.path, 'de'))
    .slice(0, limit)
    .map((s) => s.c);
}
