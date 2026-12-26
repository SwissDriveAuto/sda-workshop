/**
 * After the build of the site: with the accounts switched on, writes the site and the server part for the hosting to
 * `.vercel/output` (https://vercel.com/docs/build-output-api). Switched off, it does nothing: the site stays static.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';
import { INSPECT_PROCESS } from '../../server/inspect.ts';
import { PICTURE_PROCESS } from '../../server/pictures.ts';
import { readSettings } from '../../server/settings.ts';
import { storageOrigin } from '../../server/storage.ts';
import { CONNECT, CONNECT_PAGE } from '../../src/addresses.ts';
import { entries, OBJECTS_FOLDER } from '../objects/check.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');

interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

/** The pages may also send to the storage of the uploads and read from it. All other addresses stay blocked. */
export const withStorage = (policy: string, storage: string | undefined): string => (storage ? `${policy}; connect-src 'self' ${storage}; img-src 'self' ${storage}` : policy);

/** The headers of `vercel.json` and the way to the function, in the form of the output folder. `storage`: its origin, when files come from another address. `cleaning`: with the daily cleaning. */
export function outputConfig(rules: readonly HeaderRule[], storage?: string, cleaning = false): object {
  return {
    version: 3,
    // once a day, in UTC. The hosting sends CRON_SECRET with it
    ...(cleaning ? { crons: [{ path: '/api/clean', schedule: '30 3 * * *' }] } : {}),
    routes: [
      ...rules.map(({ source, headers }) => ({ src: `^${source}$`, headers: Object.fromEntries(headers.map(({ key, value }) => [key, key === 'Content-Security-Policy' ? withStorage(value, storage) : value])), continue: true })),
      // the function gets the whole address, and answers 404 itself
      { src: '^/api(?:/.*)?$', dest: '/api' },
      { src: `^${CONNECT}$`, dest: CONNECT_PAGE },
      { handle: 'filesystem' },
    ],
  };
}

/** Everything in one file: the folder has no node_modules. */
const bundle = (ssr: string, outDir: string, entryFileNames: string, define: Record<string, string> = {}): Promise<unknown> =>
  build({
    define,
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    ssr: { noExternal: true },
    build: { ssr, outDir, emptyOutDir: false, target: 'node24', minify: false, copyPublicDir: false, rolldownOptions: { output: { entryFileNames, codeSplitting: false } } },
  });

export async function writeOutput(site: string, out: string, storage?: string, cleaning = false): Promise<void> {
  const { headers } = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8')) as { headers: HeaderRule[] };
  const folder = path.join(out, 'functions', 'api.func');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(site, path.join(out, 'static'), { recursive: true });
  await bundle('server/function.ts', folder, 'index.mjs', { SITE_OBJECTS: JSON.stringify(await entries(OBJECTS_FOLDER)) });
  // the work on files of strangers runs in processes of its own
  for (const name of [INSPECT_PROCESS, PICTURE_PROCESS]) await bundle(`server/${name}.ts`, folder, `${name}.mjs`);
  await writeFile(path.join(folder, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }));
  await writeFile(path.join(out, 'config.json'), JSON.stringify(outputConfig(headers, storage, cleaning), null, 2));
}

if (import.meta.main) {
  const file = path.join(ROOT, '.env');
  try {
    process.loadEnvFile(file);
  } catch {
    // no such file: only the environment counts
  }
  // a wrong setting stops the build, not the first visitor
  const settings = readSettings(process.env);
  if (settings) {
    await writeOutput(path.join(ROOT, 'dist'), path.join(ROOT, '.vercel', 'output'), settings.uploads && storageOrigin(settings.uploads), !!settings.cleaning);
    console.log('accounts: on. The site with its server part is in .vercel/output');
  }
}
