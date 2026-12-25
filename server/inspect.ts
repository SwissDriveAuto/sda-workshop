/**
 * Checks a zip of a stranger beside the server. In a process, not a thread: when a thread needs too much memory, Node can
 * stop the whole server.
 */
import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Finding } from 'your-map-your-rules/tools/object-check';
import { INSPECTION } from './limits.ts';

export interface Report {
  problems: Finding[];
  notes: Finding[];
}
export interface Inspection {
  report: Report;
  /** Only without problems. */
  object?: { name: string; kind: string; files: { path: string; bytes: Uint8Array; sha256: string }[] };
}
export type Inspect = (zip: Uint8Array) => Promise<Inspection | undefined>;

/** The function of the hosting has it as a finished file beside it (`tools/hosting/output.ts`). */
export const PROCESS_FILE = 'object-process.mjs';
const processUrl = (): URL => new URL(import.meta.url.endsWith('.ts') ? './object-process.ts' : `./${PROCESS_FILE}`, import.meta.url);

/** What the process may read: its own code. Nothing else, because the settings are in `.env` and in the files of the system about the server. */
function readable(file: string): string[] {
  if (!file.endsWith('.ts')) return [file];
  const root = path.join(path.dirname(file), '..');
  return ['server', 'node_modules', 'package.json', 'upstream/tools', 'upstream/viewer', 'upstream/package.json'].map((name) => path.join(root, name));
}

/** Undefined: it took too long, needed too much memory, or broke. */
export function inspectZip(zip: Uint8Array, { ms, megabytes }: { ms: number; megabytes: number } = INSPECTION, file: URL = processUrl()): Promise<Inspection | undefined> {
  return new Promise((resolve) => {
    // it may write nothing and start nothing, and it gets no setting of the server
    const code = fileURLToPath(file);
    const child = fork(code, { env: {}, execArgv: [`--max-old-space-size=${megabytes}`, '--permission', ...readable(code).map((name) => `--allow-fs-read=${name}`)], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const end = (answer?: Inspection): void => {
      clearTimeout(timer);
      resolve(answer);
      child.kill('SIGKILL');
    };
    const timer = setTimeout(end, ms);
    child.once('message', (answer) => end(answer as Inspection));
    child.once('error', () => end());
    child.once('exit', () => end());
    // an error here comes with the end of the process
    child.send(zip, () => undefined);
  });
}
