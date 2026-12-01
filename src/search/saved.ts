import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { z } from 'zod';
import { ensureWorkspace } from '../bot/workspace.js';
import type { Config } from '../config.js';
import { UserFacingError } from '../util/errors.js';
import { type SearchFilters, SearchFiltersSchema } from './query.js';

/** Saved searches, editable by hand: `name: { query, location, ... }`. */
export const SEARCHES_FILE = 'searches.yaml';
/** Which listing ids each saved search has already reported. Managed by the server. */
export const SEEN_FILE = '.kleinanzeigen-mcp-seen.json';
/** Per search; enough for page 1 of a busy search over many checks. */
export const MAX_SEEN = 500;
export const MAX_SAVED_SEARCHES = 50;

export const SearchName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,59}$/, 'Use lowercase letters, digits, "-" and "_" (max 60).')
  .describe('Name of the saved search, e.g. "gazelle-damenrad".');

export interface SeenState {
  last_checked: string;
  ids: string[];
}

export interface SavedSearches {
  searches: Record<string, SearchFilters>;
  /** Entries of searches.yaml that are not valid searches (e.g. after a hand edit). */
  invalid: { name: string; error: string; value: unknown }[];
}

const HEADER = `# Gespeicherte Suchen von kleinanzeigen-mcp-v2. Du darfst diese Datei bearbeiten.
# Felder wie bei kleinanzeigen_search: query, location, radius_km, min_price, max_price,
# category_id, ad_type (offer|wanted), seller (private|commercial), shipping (shipping|pickup).
`;

async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

/** Writes via a temporary file and rename, so a crash never leaves a half-written file. */
async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}

export async function readSavedSearches(config: Config): Promise<SavedSearches> {
  const text = await readText(path.join(config.workspace, SEARCHES_FILE));
  if (text === undefined) return { searches: {}, invalid: [] };
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch (err) {
    throw new UserFacingError(
      `${SEARCHES_FILE} in the workspace is not valid YAML: ${(err as Error).message}`,
    );
  }
  const searches: Record<string, SearchFilters> = {};
  const invalid: SavedSearches['invalid'] = [];
  if (doc === null || doc === undefined) return { searches, invalid };
  if (typeof doc !== 'object' || Array.isArray(doc)) {
    throw new UserFacingError(`${SEARCHES_FILE} must map search names to search filters.`);
  }
  for (const [name, value] of Object.entries(doc)) {
    const n = SearchName.safeParse(name);
    const s = SearchFiltersSchema.safeParse(value ?? {});
    if (n.success && s.success) searches[name] = s.data;
    else {
      const issues = (n.error ?? s.error)?.issues ?? [];
      const error = issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
      invalid.push({ name, error: error.join('; ') || 'invalid', value });
    }
  }
  return { searches, invalid };
}

/** Only the filters that are set, so the file stays short and readable. */
function compact(filters: SearchFilters): Record<string, unknown> {
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ''));
}

/** Writes searches.yaml. Entries that failed validation are kept as they were, so a hand edit is never lost. */
export async function writeSavedSearches(
  config: Config,
  searches: Record<string, SearchFilters>,
  keep: SavedSearches['invalid'] = [],
): Promise<void> {
  await ensureWorkspace(config);
  const doc: Record<string, unknown> = Object.fromEntries(
    Object.entries(searches).map(([k, v]) => [k, compact(v)]),
  );
  for (const entry of keep) if (!(entry.name in doc)) doc[entry.name] = entry.value;
  const body = Object.keys(doc).length ? stringifyYaml(doc, { lineWidth: 0 }) : '{}\n';
  await writeAtomic(path.join(config.workspace, SEARCHES_FILE), HEADER + body);
}

export async function readSeen(config: Config): Promise<Record<string, SeenState>> {
  const text = await readText(path.join(config.workspace, SEEN_FILE));
  if (!text) return {};
  try {
    const doc = JSON.parse(text) as Record<string, SeenState>;
    return doc && typeof doc === 'object' ? doc : {};
  } catch {
    // A broken state file only means every listing counts as new once more.
    return {};
  }
}

export async function writeSeen(config: Config, seen: Record<string, SeenState>): Promise<void> {
  await ensureWorkspace(config);
  await writeAtomic(path.join(config.workspace, SEEN_FILE), `${JSON.stringify(seen)}\n`);
}

/** Newest ids first, capped at MAX_SEEN. */
export function mergeSeen(previous: readonly string[], current: readonly string[]): string[] {
  return [...new Set([...current, ...previous])].slice(0, MAX_SEEN);
}
