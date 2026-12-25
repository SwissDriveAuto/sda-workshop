/** objects — checks the folders in objects/, takes an object from an issue, and makes object releases. See the README, "Objects" and "Object releases". */
import { readFile, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import type { Pool } from 'pg';
import type { DraftStore } from '../../server/storage.ts';
import { bytesText } from '../../src/bytes.ts';
import { ALL, checkChoice, LIST_LIMITS, parseList, type Choice } from '../../src/object-list.ts';
import { changedEntries, checkEntries, entries, folderBytes, OBJECTS_FOLDER, sizeNote } from './check.ts';
import { fromIssue } from './from-issue.ts';
import { readObjects, type CheckedObject } from './index.ts';
import { HIDDEN_KEY, isReason, modelKey, WITHDRAWN_KEY, WITHDRAWN_REASONS, type Changes } from './release-format.ts';
import { openSource } from './release-source.ts';
import { folderToChange, storageToChange, type ReleaseStore } from './release-store.ts';
import { compareReleases, downloadRelease, joined, writeRelease, type Saved } from './release.ts';
import { oneLine, passed, type CheckResult } from './result.ts';
import { planWithdrawal, withdraw, type Withdrawal } from './withdraw.ts';

const USAGE = `Usage: npm run objects -- check [ids…]
       npm run objects -- from-issue <number> [--open]
       npm run objects -- release <folder> [--accounts]
       npm run objects -- publish [--test | --production] [--yes]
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

publish: brings the releases in the object storage up to date with objects/, the approved objects of the accounts, and what
is hidden and withdrawn. Without --yes it only shows what it would do. Safe to repeat, and made for a timer.
  --test             The settings of .env.test. Without it, those of .env.
  --production       Necessary with --yes when it is not --test and the storage is not a folder on this computer.
  --yes              Do it.
  --quiet            Print nothing when nothing changed.
  --root, --without  As for release.
An object of an account that is wrong by itself (a lost file, the same id in objects/) is left out, and all others go on.
It also notes in the database which versions of the accounts are in a release, for their authors.
Exit code: 0 done, 1 it stopped, left out such an object or could not note it, 2 the settings are wrong.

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

/** The database and the private storage of the accounts. Only two commands need them, so their code loads here. */
async function openAccounts(): Promise<{ pool: Pool; drafts: DraftStore }> {
  const [{ openDatabase }, { readSecret, readStorage }, { openStorage }] = await Promise.all([import('../../server/db.ts'), import('../../server/settings.ts'), import('../../server/storage.ts')]);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const drafts = openStorage(readStorage(process.env), readSecret(process.env));
  return { pool: openDatabase(url), drafts };
}
function loadEnv(file: string): boolean {
  try {
    process.loadEnvFile(file);
    return true;
  } catch {
    // no such file: only the environment counts
    return false;
  }
}

async function approvedObjects(without: string[] = [], log: (line: string) => void): Promise<{ objects: CheckedObject[]; hidden: string[] }> {
  loadEnv('.env');
  const [{ readApproved }, { hiddenObjects }] = await Promise.all([import('./approved.ts'), import('../../server/reports.ts')]);
  const { pool, drafts: store } = await openAccounts();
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

const PUBLISH_OPTIONS: readonly string[] = ['root', 'without', 'test', 'production', 'yes', 'quiet'];

/** 0: done, also when nothing changed. 1: it stopped, it left out an object that should be there, or the database did not note what is in the release. 2: the settings are wrong. */
async function runPublish(values: { root?: string | undefined; without?: string[] | undefined; test?: boolean | undefined; production?: boolean | undefined; yes?: boolean | undefined; quiet?: boolean | undefined }, log: (line: string) => void): Promise<number> {
  const wrong = (why: string): number => (log(`Error: ${why}`), 2);
  const other = Object.keys(values).find((name) => !PUBLISH_OPTIONS.includes(name));
  if (other) return wrong(`publish has no option --${other}`);
  if (values.test && values.production) return wrong('choose --test or --production, not both');
  if (!loadEnv(values.test ? '.env.test' : '.env') && values.test) return wrong('there is no file .env.test here');
  const { S3_ENDPOINT, S3_BUCKET, UPLOADS_S3_ENDPOINT, UPLOADS_S3_BUCKET, STORAGE } = process.env;
  const local = STORAGE === 'local';
  if (values.yes && !values.test && !values.production && !local) return wrong('this would change the releases that games read. Add --test for the test environment (.env.test), or --production');
  // everybody can read the one, and nobody the other
  if (!local && S3_BUCKET && S3_BUCKET === UPLOADS_S3_BUCKET && S3_ENDPOINT === UPLOADS_S3_ENDPOINT) return wrong('S3_BUCKET is the private storage of the uploads (UPLOADS_S3_BUCKET). The releases need one of their own');
  let target: ReleaseStore;
  let accounts: Awaited<ReturnType<typeof openAccounts>>;
  try {
    target = storageToChange(process.env);
    accounts = await openAccounts();
  } catch (err) {
    return wrong(oneLine((err as Error).message));
  }
  const { publish } = await import('./publish.ts');
  const yes = values.yes === true;
  const { changed, changes, saved, lists, hidden, bad, notes, marked, markProblem } = await (async () => publish({ ...accounts, target, own: await readObjects(values.root ?? OBJECTS_FOLDER), without: values.without, yes }))().finally(() => accounts.pool.end());
  // also with --quiet, and in each run until somebody has done something about it
  for (const { id, why } of bad) log(`${yes ? 'Left out' : 'Would be left out'}: ${id}: ${oneLine(why)}`);
  if (bad.length) log('The other objects are not touched by this. What to do: README, "An object that was left out".');
  if (markProblem !== undefined) log(`Error: the database did not note which objects are in the release: ${oneLine(markProblem)}. The release is complete. The next run tries it again.`);
  const code = bad.length || markProblem !== undefined ? 1 : 0;
  if (!changed && !marked.length && values.quiet) return code;
  if (!yes) log('Dry run: nothing is written. Add --yes to do it.');
  if (!changed) log('Nothing changed in the releases.');
  for (const key of lists) log(`${yes ? 'Written' : 'Would write'}: ${key}${key === HIDDEN_KEY ? ` (hidden now: ${hidden.join(', ') || 'none'})` : ''}`);
  if (saved) for (const line of savedLines(saved)) log(line);
  else if (changes) for (const line of ['Would make a new release:', ...changeLines(changes)]) log(line);
  if (marked.length) log(`${yes ? 'Noted' : 'Would note'} for the authors, in a release now: ${marked.join(', ')}`);
  for (const note of notes) log(`Note: ${note}`);
  return code;
}

export async function run(argv: string[], log: (line: string) => void = console.log): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { root: { type: 'string' }, base: { type: 'string' }, result: { type: 'string' }, json: { type: 'boolean' }, open: { type: 'boolean' }, release: { type: 'string' }, list: { type: 'string' }, object: { type: 'string', multiple: true }, country: { type: 'string', multiple: true }, kind: { type: 'string', multiple: true }, file: { type: 'string' }, reason: { type: 'string' }, storage: { type: 'boolean' }, yes: { type: 'boolean' }, accounts: { type: 'boolean' }, without: { type: 'string', multiple: true }, test: { type: 'boolean' }, production: { type: 'boolean' }, quiet: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    });
    const [command, ...ids] = positionals;
    if (!values.help && command === 'from-issue' && ids.length === 1) return await fromIssue(ids[0]!, values.open === true, log);
    if (!values.help && command === 'release' && ids.length === 1) {
      const root = values.root ?? OBJECTS_FOLDER;
      if (values.without && !values.accounts) throw new Error('--without needs --accounts');
      const own = await readObjects(root);
      const { objects: others, hidden } = values.accounts ? await approvedObjects(values.without, log) : { objects: [], hidden: [] };
      if (hidden.length) log(`Hidden on the site, so left out: ${hidden.join(', ')}`);
      const store = folderToChange(ids[0]!);
      // (first: it counts also when the release fails)
      if (values.accounts) await (await import('./publish.ts')).putHidden(store, hidden);
      for (const line of savedLines(await writeRelease(store, joined(own.filter(({ object }) => !hidden.includes(object.id)), others)))) log(line);
      if (!values.accounts) log('Note: without --accounts, nobody looks which objects are hidden on the site.');
      return 0;
    }
    if (!values.help && command === 'publish' && !ids.length) return await runPublish(values, log);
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
