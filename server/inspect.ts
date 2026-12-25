/** Checks a zip of a stranger in a process beside the server. */
import type { Finding } from 'your-map-your-rules/tools/object-check';
import { processUrl, runBeside, type Limits } from './beside.ts';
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

export const INSPECT_PROCESS = 'object-process';

/** Undefined: it took too long, needed too much memory, or broke. */
export const inspectZip = async (zip: Uint8Array, limits: Limits = INSPECTION, file: URL = processUrl(INSPECT_PROCESS)): Promise<Inspection | undefined> => (await runBeside(file, zip, limits)) as Inspection | undefined;
