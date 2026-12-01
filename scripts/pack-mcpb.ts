/**
 * Builds kleinanzeigen-mcp-v2-<version>.mcpb from dist/ with only the runtime dependencies.
 *
 * Packing the repository itself would ship node_modules with every devDependency (vitest, vite,
 * biome, typescript: 66 MB instead of about 3 MB). So this copies what the bundle needs into a
 * temporary folder, installs the production dependencies there from the lockfile and packs that.
 *
 * Run it through `npm run pack:mcpb`, which builds dist/ first.
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const windows = process.platform === 'win32';

/** Files and folders of the repository that go into the bundle. */
const INCLUDE = [
  'manifest.json',
  'package.json',
  'package-lock.json',
  'dist',
  'README.md',
  'README.en.md',
  'LICENSE',
];

/** Not needed at runtime. Patterns apply at every depth, node_modules included. */
const IGNORE = ['*.map', '*.d.ts', '*.d.mts', '*.d.cts', 'package-lock.json'];

const readJson = async (file: string) => JSON.parse(await readFile(path.join(root, file), 'utf8'));

function run(command: string, args: string[], cwd: string): string {
  // npm and npx are .cmd files on Windows, which only start through a shell. node itself (an
  // absolute path, maybe with spaces) starts without one.
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    shell: windows && !path.isAbsolute(command),
  });
}

async function main() {
  const pkg = await readJson('package.json');
  const manifest = await readJson('manifest.json');
  if (manifest.version !== pkg.version) {
    throw new Error(`manifest.json has version ${manifest.version}, package.json has ${pkg.version}.`);
  }
  await stat(path.join(root, 'dist', 'index.js')).catch(() => {
    throw new Error('dist/index.js is missing. Run `npm run pack:mcpb`, which builds first.');
  });

  const stage = await mkdtemp(path.join(os.tmpdir(), 'kleinanzeigen-mcpb-'));
  const out = path.join(root, `${pkg.name}-${pkg.version}.mcpb`);
  try {
    for (const entry of INCLUDE)
      await cp(path.join(root, entry), path.join(stage, entry), { recursive: true });
    await writeFile(path.join(stage, '.mcpbignore'), `${IGNORE.join('\n')}\n`);
    run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], stage);

    // Starts the staged server once, so a missing runtime dependency fails here and not on install.
    const version = run(process.execPath, ['dist/index.js', '--version'], stage).trim();
    if (version !== pkg.version) throw new Error(`The staged server reports version "${version}".`);

    await rm(out, { force: true });
    run('npx', ['--no-install', 'mcpb', 'pack', stage, out], root);
    const { size } = await stat(out);
    console.log(`${path.relative(root, out)} (${(size / 1024 / 1024).toFixed(1)} MB)`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`pack-mcpb: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
