import { chmod, copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { Config } from '../config.js';
import { UserFacingError } from '../util/errors.js';
import { isInside, resolveAllowedPath, sanitizeFileName } from '../util/paths.js';
import type { AdInput, LocalAd } from './schemas.js';

export const CONFIG_FILE = 'config.yaml';
/** Derived config the server hands to each bot run (scope + headless). Rewritten before every run. */
export const RUN_CONFIG_FILE = '.kleinanzeigen-mcp-run.yaml';
/** Touched by `kleinanzeigen-mcp-v2 login` after a successful sign-in; lifts the sign-in brake. */
export const LOGIN_MARKER_FILE = '.kleinanzeigen-mcp-login';
/** The bot's persistent browser profile: holds the signed-in session. */
export const BROWSER_PROFILE_DIR = '.browser-profile';
export const ADS_DIR = 'ads';
export const MAX_IMAGES = 20;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/** Auto-managed by the bot; never changed by update_ad. */
const BOT_MANAGED = [
  'id',
  'created_on',
  'updated_on',
  'content_hash',
  'images_hash',
  'repost_count',
  'price_reduction_count',
  'online_state',
  'expires_on',
];

export function defaultConfigYaml(workspace: string): string {
  return `# Konfiguration für kleinanzeigen-bot, angelegt von kleinanzeigen-mcp-v2.
# Referenz: https://github.com/Second-Hand-Friends/kleinanzeigen-bot/blob/main/docs/CONFIGURATION.md
# Du darfst diese Datei bearbeiten. kleinanzeigen-mcp-v2 überschreibt sie nie; für jeden Lauf leitet
# es daraus ${RUN_CONFIG_FILE} ab (dort ändern sich nur ad_files und der Headless-Schalter).

login:
  # Kommt aus den Umgebungsvariablen des MCP-Servers. Lass die Platzhalter stehen, außer du willst
  # die Zugangsdaten in dieser Datei speichern.
  username: "\${KLEINANZEIGEN_BOT_USERNAME}"
  password: "\${KLEINANZEIGEN_BOT_PASSWORD}"

ad_files:
  - "./${ADS_DIR}/**/ad_*.yaml"

ad_defaults:
  active: true
  type: OFFER
  price_type: NEGOTIABLE
  shipping_type: PICKUP
  sell_directly: false
  republication_interval: 7
  # Wo deine Anzeigen erscheinen. Einmal einkommentieren und ausfüllen (oder contact bei jeder Anzeige mitgeben).
  # contact:
  #   name: "Max"
  #   zipcode: "10115"
  #   location: "Berlin - Mitte"

publishing:
  # BASIS veröffentlicht ohne kostenpflichtige Pakete. MANUAL würde auf einen Klick im Browser warten.
  package_selection: BASIS
  delete_old_ads: AFTER_PUBLISH

download:
  # Importierte Anzeigen landen neben deinen eigenen, damit der Bot sie genauso verwaltet.
  dir: "./${ADS_DIR}"
  folder_name_template: "ad_{id}"
  ad_file_name_template: "ad_{id}"

browser:
  # Ein festes, nicht privates Profil hält dich zwischen den Läufen angemeldet.
  use_private_window: false
  user_data_dir: ${JSON.stringify(path.join(workspace, BROWSER_PROFILE_DIR))}
  arguments: []

captcha:
  auto_restart: false

update_check:
  enabled: false
`;
}

export interface WorkspaceInfo {
  dir: string;
  configFile: string;
  adsDir: string;
  created: boolean;
}

/** Creates the workspace folder, ads/ and a default config.yaml. Never overwrites existing files. */
export async function ensureWorkspace(config: Config): Promise<WorkspaceInfo> {
  const dir = config.workspace;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await restrictPermissions(dir);
  const adsDir = path.join(dir, ADS_DIR);
  await mkdir(adsDir, { recursive: true });
  const configFile = path.join(dir, CONFIG_FILE);
  let created = false;
  try {
    await writeFile(configFile, defaultConfigYaml(dir), { flag: 'wx', mode: 0o600 });
    created = true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  return { dir, configFile, adsDir, created };
}

/**
 * The workspace holds the signed-in browser profile, so only its owner may read it. mkdir's mode
 * only applies to new folders; an existing one (e.g. 0755) is tightened here. Skipped on Windows
 * and for folders owned by someone else.
 */
async function restrictPermissions(dir: string): Promise<void> {
  if (process.platform === 'win32' || typeof process.getuid !== 'function') return;
  const info = await stat(dir);
  if (info.uid !== process.getuid() || (info.mode & 0o077) === 0) return;
  await chmod(dir, info.mode & 0o700).catch(() => undefined);
}

/** config.yaml of the workspace, parsed. */
export async function readConfigDoc(config: Config): Promise<Record<string, unknown>> {
  const ws = await ensureWorkspace(config);
  const raw = await readFile(ws.configFile, 'utf8');
  try {
    const doc = parseYaml(raw) ?? {};
    return typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>) : {};
  } catch (err) {
    throw new UserFacingError(`${ws.configFile} is not valid YAML: ${(err as Error).message}`);
  }
}

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The settings of config.yaml that decide what a publish run shows and deletes. */
export async function publishSettings(config: Config): Promise<{
  contact: Record<string, unknown>;
  deleteOldAds: string;
}> {
  const doc = await readConfigDoc(config).catch(() => ({}) as Record<string, unknown>);
  const deleteOldAds = record(doc.publishing).delete_old_ads;
  return {
    contact: record(record(doc.ad_defaults).contact),
    deleteOldAds: typeof deleteOldAds === 'string' ? deleteOldAds : 'AFTER_PUBLISH',
  };
}

/**
 * The Kleinanzeigen credentials the bot can see: from the environment, and from config.yaml when
 * the user stored them there instead of the ${...} placeholders. Used to scrub bot output.
 */
export async function credentialValues(config: Config): Promise<string[]> {
  const values = [process.env.KLEINANZEIGEN_BOT_USERNAME, process.env.KLEINANZEIGEN_BOT_PASSWORD];
  const login = record((await readConfigDoc(config).catch(() => ({}) as Record<string, unknown>)).login);
  for (const v of [login.username, login.password])
    if (typeof v === 'string' && !v.includes('${')) values.push(v);
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && v.trim().length >= 4))];
}

export interface MissingCredential {
  field: 'username' | 'password';
  /** The environment variable the field's ${...} placeholder names. */
  variable: string;
}

/**
 * The login fields of config.yaml whose ${VAR} placeholder names an environment variable that is
 * not set. kleinanzeigen-bot refuses to start then, so `login` asks for them first.
 */
export function missingCredentials(
  doc: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env,
): MissingCredential[] {
  const login = record(doc.login);
  const missing: MissingCredential[] = [];
  for (const field of ['username', 'password'] as const) {
    const value = login[field];
    if (typeof value !== 'string') continue;
    for (const [, variable] of value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
      if (variable && !env[variable] && !missing.some((m) => m.variable === variable))
        missing.push({ field, variable });
    }
  }
  return missing;
}

/** Records a successful interactive sign-in (see LOGIN_MARKER_FILE). */
export async function markLogin(config: Config): Promise<void> {
  await writeFile(path.join(config.workspace, LOGIN_MARKER_FILE), `${new Date().toISOString()}\n`, {
    mode: 0o600,
  });
}

/** When `kleinanzeigen-mcp-v2 login` last succeeded (ms since epoch), or 0. */
export async function lastLogin(config: Config): Promise<number> {
  return stat(path.join(config.workspace, LOGIN_MARKER_FILE)).then(
    (s) => s.mtimeMs,
    () => 0,
  );
}

export interface RunConfigOptions {
  /** Restrict the run to these ad files (absolute paths). Default: the ad_files of config.yaml. */
  adFiles?: string[];
  headless: boolean;
}

/** Writes the derived config for one bot run and returns its path. */
export async function writeRunConfig(config: Config, opts: RunConfigOptions): Promise<string> {
  const ws = await ensureWorkspace(config);
  const doc = await readConfigDoc(config);
  if (opts.adFiles) {
    doc.ad_files = opts.adFiles.map((f) => `./${path.relative(ws.dir, f).split(path.sep).join('/')}`);
  }
  const browser = { ...((doc.browser as Record<string, unknown> | undefined) ?? {}) };
  const args = (Array.isArray(browser.arguments) ? browser.arguments : []).filter(
    (a) => typeof a === 'string' && !a.startsWith('--headless'),
  );
  if (opts.headless) args.push('--headless=new');
  browser.arguments = args;
  doc.browser = browser;
  const file = path.join(ws.dir, RUN_CONFIG_FILE);
  await writeFile(
    file,
    `# Von kleinanzeigen-mcp-v2 für einen Lauf erzeugt. Bearbeite stattdessen ${CONFIG_FILE}.\n${stringifyYaml(doc)}`,
    { mode: 0o600 },
  );
  return file;
}

export function adDir(config: Config, slug: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(slug)) throw new UserFacingError(`Invalid ad name: ${slug}`);
  const dir = path.join(config.workspace, ADS_DIR, slug);
  if (!isInside(path.join(config.workspace, ADS_DIR), dir))
    throw new UserFacingError(`Invalid ad name: ${slug}`);
  return dir;
}

async function adFileIn(dir: string): Promise<string | undefined> {
  const entries = await readdir(dir).catch(() => [] as string[]);
  const name = entries.sort().find((e) => /^ad_.*\.ya?ml$/.test(e));
  return name ? path.join(dir, name) : undefined;
}

export async function findAdFile(config: Config, slug: string): Promise<string> {
  const file = await adFileIn(adDir(config, slug));
  if (!file) {
    throw new UserFacingError(
      `No local ad named "${slug}". Use kleinanzeigen_list_local_ads to see the names.`,
    );
  }
  return file;
}

export async function readAdYaml(file: string): Promise<Record<string, unknown>> {
  try {
    return (parseYaml(await readFile(file, 'utf8')) ?? {}) as Record<string, unknown>;
  } catch (err) {
    throw new UserFacingError(`${file} is not valid YAML: ${(err as Error).message}`);
  }
}

function toLocalAd(slug: string, file: string, y: Record<string, unknown>): LocalAd {
  const str = (v: unknown) => (typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : undefined);
  const images = Array.isArray(y.images) ? y.images.filter((i): i is string => typeof i === 'string') : [];
  return {
    slug,
    file,
    id: typeof y.id === 'number' ? y.id : null,
    active: y.active !== false,
    ...(str(y.type) ? { type: str(y.type) } : {}),
    title: str(y.title) ?? '',
    ...(str(y.category) ? { category: str(y.category) } : {}),
    price: typeof y.price === 'number' ? y.price : null,
    ...(str(y.price_type) ? { price_type: str(y.price_type) } : {}),
    ...(str(y.shipping_type) ? { shipping_type: str(y.shipping_type) } : {}),
    images,
    ...(str(y.description) ? { description: str(y.description) } : {}),
    ...(str(y.online_state) ? { online_state: str(y.online_state) } : {}),
    ...(str(y.expires_on) ? { expires_on: str(y.expires_on) } : {}),
    ...(str(y.created_on) ? { created_on: str(y.created_on) } : {}),
    ...(str(y.updated_on) ? { updated_on: str(y.updated_on) } : {}),
  };
}

export async function readLocalAd(config: Config, slug: string): Promise<LocalAd> {
  const file = await findAdFile(config, slug);
  return toLocalAd(slug, file, await readAdYaml(file));
}

export async function listLocalAds(config: Config): Promise<LocalAd[]> {
  const ws = await ensureWorkspace(config);
  const entries = await readdir(ws.adsDir, { withFileTypes: true });
  const ads: LocalAd[] = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const file = await adFileIn(path.join(ws.adsDir, e.name));
    if (!file) continue;
    try {
      ads.push(toLocalAd(e.name, file, await readAdYaml(file)));
    } catch {
      // A broken file must not hide the other ads; kleinanzeigen_verify_ads reports it.
    }
  }
  return ads;
}

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

export function slugify(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '');
  return s || 'anzeige';
}

export async function uniqueSlug(config: Config, base: string): Promise<string> {
  for (let i = 1; i < 1000; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const exists = await stat(adDir(config, slug)).then(
      () => true,
      () => false,
    );
    if (!exists) return slug;
  }
  throw new UserFacingError('Could not find a free ad name.');
}

/** Copies allowed local images into ads/<slug>/images and returns their paths relative to the ad file. */
export async function importImages(config: Config, slug: string, sources: string[]): Promise<string[]> {
  if (sources.length > MAX_IMAGES) throw new UserFacingError(`At most ${MAX_IMAGES} images per ad.`);
  const resolved: string[] = [];
  for (const src of sources) {
    const real = await resolveAllowedPath(src, config.uploadDirs);
    const ext = path.extname(real).toLowerCase();
    if (!IMAGE_EXT.has(ext)) throw new UserFacingError(`Only JPG, PNG and WebP images are allowed: ${src}`);
    const info = await stat(real);
    if (!info.isFile()) throw new UserFacingError(`Not a file: ${src}`);
    if (info.size > MAX_IMAGE_BYTES) throw new UserFacingError(`Image larger than 20 MB: ${src}`);
    resolved.push(real);
  }
  const imagesDir = path.join(adDir(config, slug), 'images');
  await rm(imagesDir, { recursive: true, force: true });
  await mkdir(imagesDir, { recursive: true });
  const out: string[] = [];
  for (const [i, real] of resolved.entries()) {
    const name =
      `${String(i + 1).padStart(2, '0')}-${sanitizeFileName(path.basename(real), `image${path.extname(real)}`)}`
        // Glob characters would make the bot treat the name as a pattern.
        .replace(/[*?[\]{}!]/g, '_');
    await copyFile(real, path.join(imagesDir, name));
    out.push(`images/${name}`);
  }
  return out;
}

/** Builds the YAML document for an ad, keeping bot-managed fields of an existing file. */
export function adDocument(
  input: Partial<AdInput> & { images?: string[] },
  existing: Record<string, unknown> = {},
): Record<string, unknown> {
  const doc: Record<string, unknown> = {};
  const order = [
    'active',
    'type',
    'title',
    'description',
    'category',
    'special_attributes',
    'price',
    'price_type',
    'shipping_type',
    'shipping_options',
    'sell_directly',
    'images',
    'contact',
    'republication_interval',
  ] as const;
  const merged: Record<string, unknown> = { ...existing, ...input };
  for (const key of order) if (merged[key] !== undefined) doc[key] = merged[key];
  for (const [k, v] of Object.entries(existing)) if (!(k in doc) && v !== undefined) doc[k] = v;
  for (const k of BOT_MANAGED) if (existing[k] !== undefined) doc[k] = existing[k];
  return doc;
}

export async function writeAdFile(file: string, doc: Record<string, unknown>): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, stringifyYaml(doc, { lineWidth: 0 }), 'utf8');
}

export async function removeAd(config: Config, slug: string): Promise<void> {
  await findAdFile(config, slug);
  await rm(adDir(config, slug), { recursive: true, force: true });
}
