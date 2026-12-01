/**
 * Refreshes src/search/categories.json from https://www.kleinanzeigen.de/s-kategorien.html.
 * Run it by hand when Kleinanzeigen changes its categories: npm run update:categories
 * (or pass a saved copy of the page: npm run update:categories -- page.html).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseCategoryPage } from '../src/search/categories.js';
import { USER_AGENT } from '../src/server.js';

const OUT = fileURLToPath(new URL('../src/search/categories.json', import.meta.url));

async function load(): Promise<string> {
  const file = process.argv[2];
  if (file) return readFile(file, 'utf8');
  const res = await fetch('https://www.kleinanzeigen.de/s-kategorien.html', {
    headers: { 'user-agent': USER_AGENT, 'accept-language': 'de-DE,de;q=0.9' },
  });
  if (!res.ok) throw new Error(`kleinanzeigen.de answered ${res.status}`);
  return res.text();
}

const categories = parseCategoryPage(await load());
if (categories.length < 100) throw new Error(`Only ${categories.length} categories found; the page changed.`);
await writeFile(OUT, `${JSON.stringify(categories, null, 2)}\n`);
console.log(`${categories.length} categories written to ${OUT}`);
