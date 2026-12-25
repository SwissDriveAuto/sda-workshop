/**
 * The folders in objects/. The standard is checked by the engine alone (`checkPath`), and `src/own-rules.ts` adds what a
 * release cannot take; here are only the rules for the folders: everything in objects/ is the folder of one object, and it has the name of the object's id. Folders can
 * come from a stranger: no link is followed.
 */
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';
// the engine's reader of a folder: it refuses links and looks at count and size before it reads (not a package export)
import { checkPath } from '../../upstream/tools/object/files.ts';
import type { ObjectReport } from 'your-map-your-rules/tools/object-check';
import { withOwnRules } from '../../src/own-rules.ts';
import { LIMITS, oneLine, RESULT_FORMAT, RESULT_VERSION, type CheckResult, type Problem } from './result.ts';

export const OBJECTS_FOLDER = path.join(import.meta.dirname, '..', '..', 'objects');

const MB = 1024 * 1024;
/** When the models move out of Git into object storage, and from when the check says so. */
export const SIZE_MOVE = 500 * MB;
export const SIZE_NOTE = 400 * MB;

export interface Entry {
  problems: Problem[];
  /** Only without problems. */
  report?: ObjectReport;
}

/** The names directly in the folder, sorted; none when it does not exist. */
export async function entries(folder: string): Promise<string[]> {
  const found = await lstat(folder).catch(() => undefined);
  if (!found) return [];
  if (!found.isDirectory()) throw new Error(`${path.basename(folder)} is not a folder (a link is not allowed)`);
  return (await readdir(folder)).filter((name) => name !== '.DS_Store').sort();
}

const fail = (where: string, problem: string, fix: string): Entry => ({ problems: [{ where, problem, fix }] });

export async function checkEntry(folder: string, name: string): Promise<Entry> {
  const target = path.join(folder, name);
  const found = name === path.basename(name) && !['', '.', '..'].includes(name) ? await lstat(target).catch(() => undefined) : undefined;
  if (!found) return fail(name, 'there is no such folder in objects/', 'Name a folder that is directly in objects/.');
  if (found.isSymbolicLink()) return fail(name, 'it is a link', 'Put the folder itself into objects/, not a link to it.');
  if (!found.isDirectory()) return fail(name, 'only the folders of objects belong in objects/', 'Move this file into the folder of its object, or remove it.');
  let report: ObjectReport;
  try {
    report = withOwnRules(await checkPath(target));
  } catch (err) {
    return fail(name, (err as Error).message.replace(`${target}: `, ''), 'Put only the files of this one object into its folder, as real files.');
  }
  // the engine only notes a folder with another name than the id (once the fields are right); here it is a problem
  const problems = [...report.problems, ...report.notes.filter((note) => note.rule === 'id')].map(({ where, problem, fix }) => ({ where, problem, fix }));
  return problems.length ? { problems } : { problems, report };
}

/** The result for these entries, within the limits of the result file. */
export async function checkEntries(folder: string, names: readonly string[]): Promise<CheckResult> {
  const result: CheckResult = { format: RESULT_FORMAT, version: RESULT_VERSION, objects: [], more: Math.max(0, names.length - LIMITS.objects) };
  for (const name of names.slice(0, LIMITS.objects)) {
    const { problems } = await checkEntry(folder, name);
    result.objects.push({
      folder: oneLine(name, LIMITS.folder),
      problems: problems.slice(0, LIMITS.problems).map((p) => ({ where: oneLine(p.where), problem: oneLine(p.problem), fix: oneLine(p.fix) })),
      more: Math.max(0, problems.length - LIMITS.problems),
    });
  }
  return result;
}

/** Whether two things on disk are the same. Never reads more than `base`, which is trusted, holds. */
async function same(base: string, other: string): Promise<boolean> {
  const [a, b] = await Promise.all([base, other].map((p) => lstat(p).catch(() => undefined)));
  if (!a || !b) return false;
  if (a.isSymbolicLink()) return b.isSymbolicLink() && (await readlink(base)) === (await readlink(other));
  if (a.isDirectory()) {
    if (!b.isDirectory()) return false;
    const [names, others] = [(await readdir(base)).sort(), (await readdir(other)).sort()];
    if (names.length !== others.length || names.some((name, i) => name !== others[i])) return false;
    for (const name of names) if (!(await same(path.join(base, name), path.join(other, name)))) return false;
    return true;
  }
  return a.isFile() && b.isFile() && a.size === b.size && (await readFile(base)).equals(await readFile(other));
}

/** The entries of `folder` that are new or different from those of `base`. */
export async function changedEntries(base: string, folder: string): Promise<string[]> {
  const changed: string[] = [];
  for (const name of await entries(folder)) if (!(await same(path.join(base, name), path.join(folder, name)))) changed.push(name);
  return changed;
}

export async function folderBytes(folder: string): Promise<number> {
  const found = await lstat(folder).catch(() => undefined);
  if (!found?.isDirectory()) return found?.size ?? 0;
  let total = 0;
  for (const name of await readdir(folder)) total += await folderBytes(path.join(folder, name));
  return total;
}

export const sizeNote = (bytes: number): string | undefined =>
  bytes >= SIZE_NOTE ? `Note: objects/ has ${Math.round(bytes / MB)} MB. From ${SIZE_MOVE / MB} MB the models move out of Git into object storage: plan it now.` : undefined;
