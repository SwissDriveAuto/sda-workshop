/**
 * `from-issue <number>`: makes the branch of an object that somebody sent with an issue form, and with `open` its pull
 * request. Without `open` nothing leaves this computer. See the README, "Objects from an issue".
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { checkZip, LICENCES, OBJECT_JSON, PACKAGE_LIMITS, type Finding, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { withOwnRules } from '../../src/own-rules.ts';
import { objectFolder, Repository, safeTarget, type Runner } from './branch.ts';
import { codeBlock } from './comment.ts';
import { download, TIMEOUT_MS, zipLink } from './download.ts';
import { FIELDS, readForm, REAL_NO, REAL_YES, type IssueForm } from './issue-form.ts';
import { changes, contents, prBody, prTitle, type Facts } from './pr-text.ts';
import { LIMITS, oneLine } from './result.ts';

export const REPOSITORY = 'SwissDriveAuto/sda-workshop';

/** What reaches outside this process; the tests replace it. */
export interface Outside {
  root: string;
  run: Runner;
  fetch: typeof fetch;
  timeoutMs: number;
}

export const runProgram: Runner = (program, args, { cwd, input, env }) =>
  new Promise((resolve, reject) => {
    const child = execFile(program, [...args], { cwd, env: { ...process.env, ...env }, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(`${program} failed: ${oneLine(stderr.toString().trim() || err.message)}`)) : resolve(stdout),
    );
    child.stdin!.on('error', () => {});
    child.stdin!.end(input);
  });

const OUTSIDE: Outside = { root: path.join(import.meta.dirname, '..', '..'), run: runProgram, fetch, timeoutMs: TIMEOUT_MS };

interface Issue {
  number: number;
  state: string;
  url: string;
  body: string;
  account: string;
}

async function readIssue({ run, root }: Outside, number: number): Promise<Issue> {
  const json = JSON.parse((await run('gh', ['issue', 'view', String(number), '-R', REPOSITORY, '--json', 'number,state,url,body,author'], { cwd: root })).toString());
  // gh also shows pull requests here
  if (json.number !== number || json.url !== `https://github.com/${REPOSITORY}/issues/${number}`) throw new Error(`#${number} is not an issue of ${REPOSITORY}`);
  if (json.state !== 'OPEN') throw new Error(`issue #${number} is not open`);
  return { number, state: json.state, url: json.url, body: String(json.body ?? ''), account: String(json.author?.login ?? 'unknown') };
}

/** A text for the maintainer to paste into the issue, when the object does not pass. */
function answer(problems: readonly Finding[]): string {
  const found = problems.slice(0, LIMITS.problems * 2).flatMap((p) => [`problem: ${oneLine(p.where)}: ${oneLine(p.problem)}`, `how to correct it: ${oneLine(p.fix)}`]);
  if (problems.length > LIMITS.problems * 2) found.push(`and ${problems.length - LIMITS.problems * 2} more problem(s)`);
  return [
    'Thank you for your object! The automatic check found something to correct. You can copy the box below into your AI: it makes a new zip.',
    codeBlock(found),
    `Then edit the first text of this issue (the "…" menu, "Edit"): remove the old zip link in "${FIELDS.zip}" and drag the new zip there. A zip in a comment is not read.`,
  ].join('\n\n');
}

/** Differences between what the form says and what the files say. Nothing is corrected. */
function compare(form: IssueForm, object: ObjectFile, old: ObjectFile | undefined): string[] {
  const warnings: string[] = [];
  const ask = 'Ask the writer which is right: a new zip, or a corrected issue.';
  const { credit, licence, real } = form.fields;
  if (credit !== object.author) warnings.push(`Name for the credits: the form says "${oneLine(credit)}", object.json says "${oneLine(object.author)}". ${ask}`);
  const name = LICENCES[object.licence]?.name;
  if (licence !== name) warnings.push(`Licence: the form says "${oneLine(licence)}", object.json says "${name}". ${ask}`);
  if (real !== (object.real ? REAL_YES : REAL_NO)) warnings.push(`Real thing: the form says "${oneLine(real)}", object.json says real = ${object.real}. ${ask}`);
  if (!object.real) warnings.push('The object is invented. The workshop takes real things only (docs/WORKFLOW.md).');
  for (const text of form.unticked) warnings.push(`Not confirmed in the issue: "${text}" Do not merge without it.`);
  if (old && old.licence !== object.licence) warnings.push(`CHANGE OF LICENCE: ${oneLine(old.licence)} -> ${object.licence}. Only the authors of the earlier version can allow this.`);
  if (old && !object.author.includes(old.author)) warnings.push(`AN AUTHOR IS REMOVED: "${oneLine(old.author)}" is not in the new author "${oneLine(object.author)}". All authors stay in the credits (docs/WORKFLOW.md).`);
  return warnings;
}

export async function fromIssue(argument: string, open: boolean, log: (line: string) => void, outside: Outside = OUTSIDE): Promise<number> {
  if (!/^[1-9]\d{0,8}$/.test(argument)) throw new Error('name the issue by its number, for example: npm run objects -- from-issue 12');
  const number = Number(argument);
  const issue = await readIssue(outside, number);
  const form = readForm(issue.body);
  const zip = await download(zipLink(form.fields.zip), PACKAGE_LIMITS.bytes, outside.fetch, outside.timeoutMs);
  const report = withOwnRules(checkZip(zip));
  const { object, files } = report;
  if (!object || !files || report.problems.length) {
    log('The object does not pass the check. Nothing is prepared. Answer in the issue, for example with this text:\n');
    log(answer(report.problems));
    return 1;
  }
  const { id } = object;
  // the check of the engine says the same; the id becomes a path and a branch name, so look once more
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || id.length > 64) throw new Error('the id of the object is not allowed');
  const home = objectFolder(id);
  for (const name of files.keys()) safeTarget(home, name);

  const repository = new Repository(outside.run, outside.root);
  const base = await repository.fetchMain();
  const existing = await repository.files(base, home);
  let old: ObjectFile | undefined;
  if (form.kind === 'new' && existing.size) throw new Error(`there is already an object "${id}". For a better version, the writer uses the form "Better version of an object"; for another object, a zip with another id.`);
  if (form.kind === 'better') {
    if (form.fields.id !== id) throw new Error(`the form names the object "${oneLine(form.fields.id, 100)}", but the zip has the id "${id}". They must be equal.`);
    if (!existing.size) throw new Error(`there is no object "${id}" on main. A new object uses the form "New object".`);
    old = JSON.parse((await repository.read(base, `${home}/${OBJECT_JSON}`)).toString()) as ObjectFile;
  }
  const removed = [...existing.keys()].map((file) => file.slice(home.length + 1)).filter((file) => !files.has(file));
  const sha256 = createHash('sha256').update(zip).digest('hex');
  const facts: Facts = { issue: number, account: issue.account, form, object, ...(old ? { old } : {}), files, removed, zipBytes: zip.byteLength, sha256, warnings: compare(form, object, old) };

  const [title, body] = [prTitle(facts), prBody(facts)];
  const branch = `object/${id}-${number}`;
  // only our own words and the checked id: GitHub obeys mentions and closing words in a commit message
  const message = `${title}\n\nObject from issue #${number}.\n\nZip-SHA256: ${sha256}\nText-SHA256: ${createHash('sha256').update(body).digest('hex')}\n`;

  let commit = await repository.branchCommit(branch);
  const made = commit === undefined;
  if (commit === undefined) {
    const tree = await repository.tree(base, id, files);
    commit = await repository.commit(base, tree, message, id, files);
    if (old && !(await repository.changes(commit)).length) throw new Error('the zip is the same as the object on main: there is nothing to change');
    await repository.createBranch(branch, commit);
  } else {
    // the branch of an earlier run: it is taken only when it is exactly what this run would make
    const same =
      (await repository.message(commit)) === message &&
      (await repository.onTopOf(commit, base)) &&
      (await repository.changes(commit)).every((file) => file.startsWith(`${home}/`)) &&
      (await repository.verify(commit, id, files).then(() => true, () => false));
    if (!same) {
      throw new Error(
        `the branch ${branch} exists and is not what this run would make: the issue, the zip or main changed since, or somebody worked on the branch. It is left as it is. Look at it (git log -p ${branch}); to start again, delete it yourself (git branch -D ${branch}) and run the command without --open.`,
      );
    }
  }

  log(`${made ? 'Made' : 'Found, unchanged'}: branch ${branch}, one commit ${commit.slice(0, 10)}, from issue #${number} of ${oneLine(issue.account)}.`);
  log(`\n${old ? 'A better version of an object' : 'A new object'}:`);
  for (const line of contents(facts)) log(`  ${line}`);
  if (old) for (const line of ['\nChanges:', ...changes(facts).map((l) => `  ${l}`)]) log(line);
  log(`\nWarnings: ${facts.warnings.length || 'none'}`);
  for (const warning of facts.warnings) log(`  ! ${warning}`);
  for (const note of report.notes) log(`  note: ${oneLine(note.where)}: ${oneLine(note.problem)}`);

  if (!open) {
    log(`\nPull request title: ${title}\nPull request text:\n\n${body}\n`);
    log(`Nothing was sent. To look at the object: git worktree add .worktrees/${id} ${branch}`);
    log(`To push the branch and open this pull request: npm run objects -- from-issue ${number} --open`);
    return 0;
  }
  const remote = await repository.remoteCommit(branch);
  if (remote && remote !== commit) throw new Error(`the branch ${branch} on GitHub has other work. Nothing was sent.`);
  const pulls = JSON.parse((await outside.run('gh', ['pr', 'list', '-R', REPOSITORY, '--head', branch, '--state', 'all', '--json', 'url,state,isCrossRepository'], { cwd: outside.root })).toString()) as { url: string; state: string; isCrossRepository: boolean }[];
  // a fork can have a branch with the same name: that is not ours
  const own = pulls.filter((p) => !p.isCrossRepository);
  const pull = own.find((p) => p.state === 'OPEN') ?? own[0];
  if (pull) {
    log(`\nThere is already a pull request (${oneLine(pull.state)}): ${oneLine(pull.url)}. Nothing was sent.`);
    return pull.state === 'OPEN' && remote ? 0 : 1;
  }
  if (!remote) await repository.push(commit, branch);
  const url = await outside.run('gh', ['pr', 'create', '-R', REPOSITORY, '--base', 'main', '--head', branch, '--title', title, '--body-file', '-'], { cwd: outside.root, input: body });
  log(`\nOpened: ${oneLine(url.toString().trim())}`);
  return 0;
}
