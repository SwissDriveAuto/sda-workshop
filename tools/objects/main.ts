/** objects — checks the folders in objects/, and takes an object from an issue. See the README, "Objects". */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { changedEntries, checkEntries, entries, folderBytes, OBJECTS_FOLDER, sizeNote } from './check.ts';
import { fromIssue } from './from-issue.ts';
import { oneLine, passed, type CheckResult } from './result.ts';

const USAGE = `Usage: npm run objects -- check [ids…]
       npm run objects -- from-issue <number> [--open]

check: without ids, all folders in objects/ are checked. Exit code 1 when there is a problem.
  --root <folder>    Check this folder instead of objects/.
  --base <folder>    Check only what is new or different compared with this folder.
  --result <file>    Also write the result as JSON into this file.
  --json             Print the result as JSON instead of text.

from-issue: makes the branch of the object in an issue. Nothing is sent.
  --open             Also push the branch and open the pull request.`;

export function resultLines({ objects, more }: CheckResult): string[] {
  const lines = objects.flatMap(({ folder, problems, more }) => [
    `${problems.length ? 'Not yet' : 'OK'}: ${folder}`,
    ...problems.flatMap((p) => [`  problem  ${p.where}: ${p.problem}`, `  fix      ${p.fix}`]),
    ...(more ? [`  and ${more} more problem(s)`] : []),
  ]);
  if (more) lines.push(`Not checked: ${more} more folder(s). Send fewer objects in one pull request.`);
  return lines.length ? lines : ['No object to check.'];
}

export async function run(argv: string[], log: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { root: { type: 'string' }, base: { type: 'string' }, result: { type: 'string' }, json: { type: 'boolean' }, open: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    });
    const [command, ...ids] = positionals;
    if (!values.help && command === 'from-issue' && ids.length === 1) return await fromIssue(ids[0]!, values.open === true, log);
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
