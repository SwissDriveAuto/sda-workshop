/**
 * After the build of the site: with the accounts switched on, writes the site and the server part for the hosting to
 * `.vercel/output` (https://vercel.com/docs/build-output-api). Switched off, it does nothing: the site stays static.
 */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';
import { PROCESS_FILE } from '../../server/inspect.ts';
import { readSettings } from '../../server/settings.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');

interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

/** The headers of `vercel.json` and the way to the function, in the form of the output folder. */
export function outputConfig(rules: readonly HeaderRule[]): object {
  return {
    version: 3,
    routes: [
      ...rules.map(({ source, headers }) => ({ src: `^${source}$`, headers: Object.fromEntries(headers.map(({ key, value }) => [key, value])), continue: true })),
      // the function gets the whole address, and answers 404 itself
      { src: '^/api(?:/.*)?$', dest: '/api' },
      { handle: 'filesystem' },
    ],
  };
}

/** Everything in one file: the folder has no node_modules. */
const bundle = (ssr: string, outDir: string, entryFileNames: string): Promise<unknown> =>
  build({
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    ssr: { noExternal: true },
    build: { ssr, outDir, emptyOutDir: false, target: 'node24', minify: false, copyPublicDir: false, rolldownOptions: { output: { entryFileNames, codeSplitting: false } } },
  });

export async function writeOutput(site: string, out: string): Promise<void> {
  const { headers } = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8')) as { headers: HeaderRule[] };
  const folder = path.join(out, 'functions', 'api.func');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(site, path.join(out, 'static'), { recursive: true });
  await bundle('server/function.ts', folder, 'index.mjs');
  // the check of a zip runs in a process of its own
  await bundle('server/object-process.ts', folder, PROCESS_FILE);
  await writeFile(path.join(folder, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }));
  await writeFile(path.join(out, 'config.json'), JSON.stringify(outputConfig(headers), null, 2));
}

if (import.meta.main) {
  const file = path.join(ROOT, '.env');
  try {
    process.loadEnvFile(file);
  } catch {
    // no such file: only the environment counts
  }
  // a wrong setting stops the build, not the first visitor
  if (readSettings(process.env)) {
    await writeOutput(path.join(ROOT, 'dist'), path.join(ROOT, '.vercel', 'output'));
    console.log('accounts: on. The site with its server part is in .vercel/output');
  }
}
