/**
 * Work on a file of a stranger, in a process beside the server. Not in a thread: when a thread needs too much memory, Node
 * can stop the whole server.
 */
import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Limits {
  ms: number;
  megabytes: number;
}

/** The file of a process: `<name>.ts` here, and in the function of the hosting a finished file beside it (`tools/hosting/output.ts`). */
export const processUrl = (name: string): URL => new URL(`./${name}.${import.meta.url.endsWith('.ts') ? 'ts' : 'mjs'}`, import.meta.url);

/** What the process may read: its own code. Nothing else, because the settings are in `.env` and in the files of the system about the server. */
function readable(file: string): string[] {
  if (!file.endsWith('.ts')) return [file];
  const root = path.join(path.dirname(file), '..');
  return ['server', 'src', 'tools/pictures', 'node_modules', 'package.json', 'upstream/tools', 'upstream/viewer', 'upstream/package.json'].map((name) => path.join(root, name));
}

/** Sends `bytes` to the process and gives its one answer. Undefined: it took too long, needed too much memory, or broke. */
export function runBeside(file: URL, bytes: Uint8Array, { ms, megabytes }: Limits): Promise<unknown> {
  return new Promise((resolve) => {
    // it may write nothing and start nothing, and it gets no setting of the server
    const code = fileURLToPath(file);
    const child = fork(code, { env: {}, execArgv: [`--max-old-space-size=${megabytes}`, '--permission', ...readable(code).map((name) => `--allow-fs-read=${name}`)], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const end = (answer?: unknown): void => {
      clearTimeout(timer);
      resolve(answer);
      child.kill('SIGKILL');
    };
    const timer = setTimeout(end, ms);
    child.once('message', (answer) => end(answer));
    child.once('error', () => end());
    child.once('exit', () => end());
    // an error here comes with the end of the process
    child.send(bytes, () => undefined);
  });
}
