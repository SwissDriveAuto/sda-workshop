/** Unpacks and checks one zip of a stranger, in a process of its own without the settings of the server (`inspect.ts`). */
import { createHash } from 'node:crypto';
import { checkZip, type Finding } from 'your-map-your-rules/tools/object-check';
import { withOwnRules } from '../src/own-rules.ts';
import type { Inspection } from './inspect.ts';
import { INSPECTION } from './limits.ts';
import { limited } from './time-limit.ts';

/** Of each list, and of each text: a file can bring thousands. */
const MOST = 50;
const LONGEST = 500;
/** The database takes no text with a zero character or half a character. */
const clean = (text: string): string => text.slice(0, LONGEST).replace(/[\0\p{Surrogate}]/gu, '');
const short = (findings: readonly Finding[]): Finding[] => findings.slice(0, MOST).map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? clean(v) : v])) as unknown as Finding);

process.once('message', (zip: Uint8Array) => {
  // the server stops this process in time, unless it was stopped itself
  const { problems, notes, object, files } = limited(() => withOwnRules(checkZip(zip)), INSPECTION.ms + 1000);
  const report = { problems: short(problems), notes: short(notes) };
  const answer: Inspection =
    object && files
      ? { report, object: { name: clean(object.name), kind: clean(object.kind), files: [...files].map(([path, bytes]) => ({ path, bytes, sha256: createHash('sha256').update(bytes).digest('hex') })) } }
      : { report };
  process.send!(answer);
});
