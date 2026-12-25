/** objects — checks the folders in objects/, takes an object from an issue, and makes object releases. See the README, "Objects" and "Object releases". */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { bytesText } from '../../src/bytes.ts';
import { ALL, checkChoice, LIST_LIMITS, parseList, type Choice } from '../../src/object-list.ts';
import { changedEntries, checkEntries, entries, folderBytes, OBJECTS_FOLDER, sizeNote } from './check.ts';
import { fromIssue } from './from-issue.ts';
import { readObjects, type CheckedObject } from './index.ts';
import { isReason, modelKey, WITHDRAWN_KEY, WITHDRAWN_REASONS, type Changes } from './release-format.ts';
import { openSource } from './release-source.ts';
import { folderToChange, storageToChange } from './release-store.ts';
import { compareReleases, downloadRelease, writeRelease, type Saved } from './release.ts';
import { oneLine, passed, type CheckResult } from './result.ts';
import { planWithdrawal, withdraw, type Withdrawal } from './withdraw.ts';

const USAGE = `Usage: npm run objects -- check [ids…]
       npm run objects -- from-issue <number> [--open]
       npm run objects -- release <folder> [--accounts]
       npm run objects -- compare <folder or address> [<older> [<newer>]]
       npm run objects -- download <folder or address> <folder>
       npm run objects -- withdraw <folder> <object id>
       npm run objects -- withdraw --storage <object id>

check: without ids, all folders in objects/ are checked. Exit code 1 when there is a problem.
  --root <folder>    Check this folder instead of objects/.
  --base <folder>    Check only what is new or different compared with this folder.
  --result <file>    Also write the result as JSON into this file.
  --json             Print the result as JSON instead of text.

from-issue: makes the branch of the object in an issue. Nothing is sent.
  --open             Also push the branch and open the pull request.

release: writes a release of all objects into the folder, after the releases that are in it. Nothing is sent.
  --root <folder>    Take the objects of this folder instead of objects/.
  --accounts         Also the approved objects of the accounts, and without the objects that are hidden on the site, from the
                     database and the storage of .env. It changes nothing there.
  --without <id>     Leave out this object of an account. Can be given more than once.

compare: shows what is new, changed and removed. Without ids: the newest release and the one before it.

download: gets the newest release, checks every file and fetches only what the folder does not have.
  --release <id>     This release: its id, or at least the first 8 signs of it.
  --object <id>      Only this object. This and the next two can be given more than once, and together:
  --country <ch>     also all objects of this country,
  --kind <kind>      also all objects of this kind.
  --list <file>      Take the choice from this list file.
It leaves out what is withdrawn, and deletes withdrawn models in the folder.

withdraw: takes the models of an object out of all releases, for ever. Without --yes it only shows what it would do.
  --file <hash>      Only this version of the model: its SHA-256, or at least the first 8 signs of it.
  --reason <reason>  ${WITHDRAWN_REASONS.map((reason, i) => `"${reason}"${i ? '' : ' (default)'}`).join(', ')}.
  --storage          The object storage of the environment variables (STORAGE, S3_…), in place of a folder.
  --yes              Do it: write the list ${WITHDRAWN_KEY}, then delete the files.`;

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

const planLines = (where: string, { id, files, leftovers }: Withdrawal): string[] => [
  `${id} in ${where}: ${files.length} model file(s)`,
  ...files.flatMap(({ sha256, size, releases, objects, listed, there }) => {
    const others = objects.filter((other) => other !== id);
    return [
      `  ${modelKey(sha256)}, ${bytesText(size)}${there ? '' : ', already gone'}`,
      `    in ${releases.length} release(s): ${releases.map((release) => release.slice(0, 8)).join(', ')}`,
      ...(others.length ? [`    also the model of: ${others.join(', ')}. They lose it too.`] : []),
      ...(listed ? [`    on the list since ${listed.date}: ${oneLine(listed.reason)}. This stays.`] : []),
    ];
  }),
  ...leftovers.map((key) => `  Still there from an earlier withdrawal, goes too: ${key}`),
];

const WITHDRAW_OPTIONS: readonly string[] = ['file', 'reason', 'storage', 'yes'];
interface WithdrawValues {
  file?: string | undefined;
  reason?: string | undefined;
  storage?: boolean | undefined;
  yes?: boolean | undefined;
}

async function runWithdraw(values: WithdrawValues, args: string[], log: (line: string) => void): Promise<number> {
  // an option that does nothing here could make somebody believe that less is withdrawn
  const wrong = Object.keys(values).find((name) => !WITHDRAW_OPTIONS.includes(name));
  if (wrong) throw new Error(`withdraw has no option --${wrong}`);
  const { reason = WITHDRAWN_REASONS[0] } = values;
  if (!isReason(reason)) throw new Error(`the reason is one of: ${WITHDRAWN_REASONS.join(', ')}`);
  const id = args.at(-1)!;
  const store = values.storage ? storageToChange(process.env) : folderToChange(args[0]!);
  const plan = await planWithdrawal(store, id, values.file);
  for (const line of planLines(store.name, plan)) log(line);
  if (!values.yes) {
    if (plan.files.some(({ listed }) => !listed)) log(`Reason for the list: ${reason}`);
    log('Nothing was changed. With --yes the files go for ever.');
    return 0;
  }
  await withdraw(store, plan, reason, log);
  log(`Done: no release in ${store.name} gives these files any more. Next: take the object out of objects/ with a pull request, and empty a cache in front of the files (see the README, "Withdraw an object").`);
  return 0;
}

/** The choice of the options, or of the list file. */
async function choiceOf({ list, object, country, kind }: { list?: string | undefined; object?: string[] | undefined; country?: string[] | undefined; kind?: string[] | undefined }): Promise<Choice> {
  const single = object ?? country ?? kind;
  if (list === undefined) return single ? checkChoice({ objects: object, countries: country, kinds: kind }) : ALL;
  if (single) throw new Error('give a list file or single choices, not both');
  if ((await stat(list)).size > LIST_LIMITS.bytes) throw new Error('the list file is larger than 1 MB');
  return parseList(await readFile(list));
}

/** Two objects with one id cannot be in a release. */
export function joined(own: readonly CheckedObject[], others: readonly CheckedObject[]): CheckedObject[] {
  const ids = new Set(own.map(({ object }) => object.id));
  const twice = others.filter(({ object }) => ids.has(object.id)).map(({ object }) => object.id);
  if (twice.length) throw new Error(`in objects/ and in an account: ${twice.join(', ')}. Nothing was written. Leave out the one of the account with --without <id>.`);
  return [...own, ...others];
}

/** Only this command needs the database, so its code loads here. */
async function approvedObjects(without: string[] = [], log: (line: string) => void): Promise<{ objects: CheckedObject[]; hidden: string[] }> {
  try {
    process.loadEnvFile('.env');
  } catch {
    // no such file: only the environment counts
  }
  const [{ readApproved }, { hiddenObjects }, { openDatabase }, { readSecret, readStorage }, { openStorage }] = await Promise.all([import('./approved.ts'), import('../../server/reports.ts'), import('../../server/db.ts'), import('../../server/settings.ts'), import('../../server/storage.ts')]);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const store = openStorage(readStorage(process.env), readSecret(process.env));
  const pool = openDatabase(url);
  try {
    const hidden = await hiddenObjects(pool);
    const { objects, notes } = await readApproved(pool, store, without, hidden);
    for (const note of notes) log(`Note: ${note}`);
    log(`Approved objects of accounts: ${objects.length}`);
    return { objects, hidden };
  } finally {
    await pool.end();
  }
}

export async function run(argv: string[], log: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { root: { type: 'string' }, base: { type: 'string' }, result: { type: 'string' }, json: { type: 'boolean' }, open: { type: 'boolean' }, release: { type: 'string' }, list: { type: 'string' }, object: { type: 'string', multiple: true }, country: { type: 'string', multiple: true }, kind: { type: 'string', multiple: true }, file: { type: 'string' }, reason: { type: 'string' }, storage: { type: 'boolean' }, yes: { type: 'boolean' }, accounts: { type: 'boolean' }, without: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' } },
    });
    const [command, ...ids] = positionals;
    if (!values.help && command === 'from-issue' && ids.length === 1) return await fromIssue(ids[0]!, values.open === true, log);
    if (!values.help && command === 'release' && ids.length === 1) {
      const root = values.root ?? OBJECTS_FOLDER;
      if (values.without && !values.accounts) throw new Error('--without needs --accounts');
      const own = await readObjects(root);
      const { objects: others, hidden } = values.accounts ? await approvedObjects(values.without, log) : { objects: [], hidden: [] };
      if (hidden.length) log(`Hidden on the site, so left out: ${hidden.join(', ')}`);
      for (const line of savedLines(await writeRelease(ids[0]!, joined(own.filter(({ object }) => !hidden.includes(object.id)), others)))) log(line);
      if (!values.accounts) log('Note: without --accounts, nobody looks which objects are hidden on the site.');
      return 0;
    }
    if (!values.help && command === 'compare' && ids.length >= 1 && ids.length <= 3) {
      const { before, after, changes } = await compareReleases(openSource(ids[0]!), ids[1], ids[2]);
      for (const line of [`Before: ${before ?? 'nothing, this is the first release'}`, `After:  ${after}`, ...changeLines(changes)]) log(line);
      return 0;
    }
    if (!values.help && command === 'download' && ids.length === 2) {
      const saved = await downloadRelease(openSource(ids[0]!), ids[1]!, { choice: await choiceOf(values), release: values.release, tell: log });
      for (const line of savedLines(saved)) log(line);
      if (saved.unknown.length) log(`Note: not in this release: ${saved.unknown.join(', ')}`);
      if (saved.withdrawn.length) log(`Note: withdrawn by the workshop, so left out: ${saved.withdrawn.join(', ')}`);
      return 0;
    }
    if (!values.help && command === 'withdraw' && ids.length === (values.storage ? 1 : 2)) return await runWithdraw(values, ids, log);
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
