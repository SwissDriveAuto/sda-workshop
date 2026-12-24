/** objects — checks the folders in objects/, takes an object from an issue, and makes object releases. See the README, "Objects" and "Object releases". */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { bytesText } from '../../src/bytes.ts';
import { ALL, checkChoice, LIST_LIMITS, parseList, type Choice } from '../../src/object-list.ts';
import { changedEntries, checkEntries, entries, folderBytes, OBJECTS_FOLDER, sizeNote } from './check.ts';
import { fromIssue } from './from-issue.ts';
import { readObjects } from './index.ts';
import type { Changes } from './release-format.ts';
import { openSource } from './release-source.ts';
import { compareReleases, downloadRelease, writeRelease, type Saved } from './release.ts';
import { oneLine, passed, type CheckResult } from './result.ts';

const USAGE = `Usage: npm run objects -- check [ids…]
       npm run objects -- from-issue <number> [--open]
       npm run objects -- release <folder>
       npm run objects -- compare <folder or address> [<older> [<newer>]]
       npm run objects -- download <folder or address> <folder>

check: without ids, all folders in objects/ are checked. Exit code 1 when there is a problem.
  --root <folder>    Check this folder instead of objects/.
  --base <folder>    Check only what is new or different compared with this folder.
  --result <file>    Also write the result as JSON into this file.
  --json             Print the result as JSON instead of text.

from-issue: makes the branch of the object in an issue. Nothing is sent.
  --open             Also push the branch and open the pull request.

release: writes a release of all objects into the folder, after the releases that are in it. Nothing is sent.
  --root <folder>    Take the objects of this folder instead of objects/.

compare: shows what is new, changed and removed. Without ids: the newest release and the one before it.

download: gets the newest release, checks every file and fetches only what the folder does not have.
  --release <id>     This release: its id, or at least the first 8 signs of it.
  --object <id>      Only this object. This and the next two can be given more than once, and together:
  --country <ch>     also all objects of this country,
  --kind <kind>      also all objects of this kind.
  --list <file>      Take the choice from this list file.`;

export function resultLines({ objects, more }: CheckResult): string[] {
  const lines = objects.flatMap(({ folder, problems, more }) => [
    `${problems.length ? 'Not yet' : 'OK'}: ${folder}`,
    ...problems.flatMap((p) => [`  problem  ${p.where}: ${p.problem}`, `  fix      ${p.fix}`]),
    ...(more ? [`  and ${more} more problem(s)`] : []),
  ]);
  if (more) lines.push(`Not checked: ${more} more folder(s). Send fewer objects in one pull request.`);
  return lines.length ? lines : ['No object to check.'];
}

const changeLines = (changes: Changes): string[] => {
  const lines = (['new', 'changed', 'removed'] as const).flatMap((what) => (changes[what].length ? [`  ${what}: ${changes[what].join(', ')}`] : []));
  return lines.length ? lines : ['  no object is new, changed or removed'];
};

const savedLines = ({ id, objects, added, changes, files, bytes }: Saved): string[] => [
  `Release ${id}`,
  added ? `  ${objects} object(s). Since the release that was in the folder before:` : `  ${objects} object(s). The folder already had this release.`,
  ...(added ? changeLines(changes) : []),
  `  ${files} new file(s), ${bytesText(bytes)}`,
];

/** The choice of the options, or of the list file. */
async function choiceOf({ list, object, country, kind }: { list?: string | undefined; object?: string[] | undefined; country?: string[] | undefined; kind?: string[] | undefined }): Promise<Choice> {
  const single = object ?? country ?? kind;
  if (list === undefined) return single ? checkChoice({ objects: object, countries: country, kinds: kind }) : ALL;
  if (single) throw new Error('give a list file or single choices, not both');
  if ((await stat(list)).size > LIST_LIMITS.bytes) throw new Error('the list file is larger than 1 MB');
  return parseList(await readFile(list));
}

export async function run(argv: string[], log: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { root: { type: 'string' }, base: { type: 'string' }, result: { type: 'string' }, json: { type: 'boolean' }, open: { type: 'boolean' }, release: { type: 'string' }, list: { type: 'string' }, object: { type: 'string', multiple: true }, country: { type: 'string', multiple: true }, kind: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' } },
    });
    const [command, ...ids] = positionals;
    if (!values.help && command === 'from-issue' && ids.length === 1) return await fromIssue(ids[0]!, values.open === true, log);
    if (!values.help && command === 'release' && ids.length === 1) {
      const root = values.root ?? OBJECTS_FOLDER;
      for (const line of savedLines(await writeRelease(ids[0]!, await readObjects(root)))) log(line);
      return 0;
    }
    if (!values.help && command === 'compare' && ids.length >= 1 && ids.length <= 3) {
      const { before, after, changes } = await compareReleases(openSource(ids[0]!), ids[1], ids[2]);
      for (const line of [`Before: ${before ?? 'nothing, this is the first release'}`, `After:  ${after}`, ...changeLines(changes)]) log(line);
      return 0;
    }
    if (!values.help && command === 'download' && ids.length === 2) {
      const saved = await downloadRelease(openSource(ids[0]!), ids[1]!, { choice: await choiceOf(values), release: values.release });
      for (const line of savedLines(saved)) log(line);
      if (saved.unknown.length) log(`Note: not in this release: ${saved.unknown.join(', ')}`);
      return 0;
    }
    if (values.help || command !== 'check') {
      log(USAGE);
      return values.help ? 0 : 1;
    }
    const root = values.root ?? OBJECTS_FOLDER;
    const names = ids.length ? ids : values.base !== undefined ? await changedEntries(values.base, root) : await entries(root);
    const result = await checkEntries(root, names);
    const json = JSON.stringify(result, null, 2);
    if (values.result !== undefined) await writeFile(values.result, json);
    if (values.json) log(json);
    else {
      for (const line of resultLines(result)) log(line);
      const note = sizeNote(await folderBytes(root));
      if (note) log(note);
    }
    return passed(result) ? 0 : 1;
  } catch (err) {
    log(`Error: ${oneLine((err as Error).message)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await run(process.argv.slice(2));
