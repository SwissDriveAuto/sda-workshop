import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { zipSync, type Zippable } from 'fflate';
import { OBJECTS_FOLDER } from './check.ts';
import { safeTarget } from './branch.ts';
import { download, zipLink } from './download.ts';
import { fromIssue, runProgram, type Outside } from './from-issue.ts';
import { CONFIRMATIONS, FIELDS, REAL_NO, REAL_YES, readForm } from './issue-form.ts';
import { run } from './main.ts';

const temp = await mkdtemp(path.join(tmpdir(), 'workshop-issue-'));
after(() => rm(temp, { recursive: true, force: true }));

// a maintainer's computer with settings that change files and run programs: none of it may touch the files of a stranger
const marker = path.join(temp, 'ran');
const hooks = path.join(temp, 'hooks');
await mkdir(hooks);
for (const hook of ['pre-commit', 'commit-msg', 'post-commit', 'post-checkout', 'pre-push', 'reference-transaction', 'post-index-change']) {
  await writeFile(path.join(hooks, hook), `#!/bin/sh\necho ${hook} >> '${marker}'\n`);
  await chmod(path.join(hooks, hook), 0o755);
}
await writeFile(path.join(temp, 'attributes'), '* text eol=lf filter=mark\n');
await writeFile(
  path.join(temp, 'gitconfig'),
  `[user]\n\tname = Person One\n\temail = person-1@example.test\n[core]\n\tautocrlf = true\n\thooksPath = ${hooks}\n\tattributesFile = ${path.join(temp, 'attributes')}\n[filter "mark"]\n\tclean = "echo clean >> '${marker}'; cat"\n\tsmudge = cat\n[commit]\n\tgpgSign = true\n`,
);
const environment = { GIT_CONFIG_GLOBAL: path.join(temp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
Object.assign(process.env, environment);

const bench = path.join(OBJECTS_FOLDER, 'park-bench');
const benchJson = JSON.parse(await readFile(path.join(bench, 'object.json'), 'utf8'));
const model = await readFile(path.join(bench, 'model.glb'));
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A synthetic object from the example, as a zip. `extra`: more files in its folder. */
function zipOfObject(id: string, fields: object = {}, extra: Record<string, string> = {}): Uint8Array {
  const json = { ...benchJson, id, author: 'Person One', real: true, ...fields };
  const files: Zippable = { [`${id}/object.json`]: encode(JSON.stringify(json)), [`${id}/model.glb`]: model };
  for (const [name, text] of Object.entries(extra)) files[`${id}/${name}`] = encode(text);
  return zipSync(files);
}

const LINK = 'https://github.com/user-attachments/files/123/red-bench.zip';
const SIGNED = 'https://objects.githubusercontent.com/github-production-repository-file-x/1/123?X-Signature=secret';

interface Answers {
  id?: string;
  better?: string;
  zip?: string;
  credit?: string;
  licence?: string;
  sources?: string;
  real?: string;
  confirm?: readonly string[];
}
function issueText(answers: Answers = {}): string {
  const values: Answers = { zip: `[red-bench.zip](${LINK})`, credit: 'Person One', licence: 'CC0 1.0', sources: 'my own work', real: REAL_YES, confirm: CONFIRMATIONS, ...answers };
  return Object.entries(FIELDS)
    .flatMap(([field, label]) => {
      const value = values[field as keyof Answers];
      if (value === undefined) return [];
      return [`### ${label}`, Array.isArray(value) ? value.map((text) => `- [X] ${text}`).join('\n') : (value as string)];
    })
    .join('\n\n');
}

let worlds = 0;
/** A repository on "GitHub" (a bare one), the maintainer's clone of it, and a fake GitHub for the rest. */
async function world() {
  const home = path.join(temp, String(worlds++));
  const [origin, root] = [path.join(home, 'origin.git'), path.join(home, 'clone')];
  await mkdir(home);
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', '-c', 'core.attributesFile=/dev/null', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(temp, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(temp, 'clone', '--quiet', origin, root);
  // the other side of a push is GitHub: the hooks of this computer are not its hooks
  git(origin, 'config', 'core.hooksPath', '/dev/null');
  await mkdir(path.join(root, 'objects', 'old-bench', 'source'), { recursive: true });
  await writeFile(path.join(root, 'objects', 'old-bench', 'object.json'), JSON.stringify({ ...benchJson, id: 'old-bench', author: 'Person Two' }));
  await writeFile(path.join(root, 'objects', 'old-bench', 'model.glb'), model);
  await writeFile(path.join(root, 'objects', 'old-bench', 'source', 'make.py'), 'print(1)\n');
  await writeFile(path.join(root, 'README.md'), 'x\n');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'first');
  git(root, 'push', '--quiet', 'origin', 'HEAD:main');

  const state = {
    zip: zipOfObject('red-bench'),
    issue: { number: 7, state: 'OPEN', url: 'https://github.com/SwissDriveAuto/sda-workshop/issues/7', body: issueText(), author: { login: 'person-1' } },
    pulls: [] as { url: string; state: string; isCrossRepository: boolean }[],
    calls: [] as { program: string; args: readonly string[]; input?: string }[],
    requests: [] as { url: string; init: RequestInit }[],
    lines: [] as string[],
  };
  const outside: Outside = {
    root,
    timeoutMs: 5000,
    run: async (program, args, options) => {
      state.calls.push({ program, args, ...(typeof options.input === 'string' ? { input: options.input } : {}) });
      if (program === 'git') return runProgram(program, args, options);
      if (args[0] === 'issue') return Buffer.from(JSON.stringify(state.issue));
      if (args[1] === 'list') return Buffer.from(JSON.stringify(state.pulls));
      state.pulls.push({ url: 'https://github.com/SwissDriveAuto/sda-workshop/pull/8', state: 'OPEN', isCrossRepository: false });
      return Buffer.from('https://github.com/SwissDriveAuto/sda-workshop/pull/8\n');
    },
    fetch: async (url, init) => {
      state.requests.push({ url: String(url), init: init! });
      return String(url) === LINK ? new Response(null, { status: 302, headers: { location: SIGNED } }) : new Response(state.zip as Uint8Array<ArrayBuffer>);
    },
  };
  const go = (open = false, number = '7'): Promise<number> => fromIssue(number, open, (line) => state.lines.push(line), outside);
  const branches = (cwd = root): string => git(cwd, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads/object');
  const show = (file: string): Buffer => execFileSync('git', ['cat-file', 'blob', file], { cwd: root });
  return { home, origin, root, state, outside, git, go, branches, show, output: () => state.lines.join('\n') };
}

const BRANCH = 'object/red-bench-7';

test('prepares one commit with the checked bytes and sends nothing', async () => {
  const w = await world();
  w.state.zip = zipOfObject('red-bench', {}, { 'source/make.py': 'a\r\nb\r\n' });
  const [head, status] = [w.git(w.root, 'rev-parse', 'HEAD'), w.git(w.root, 'status', '--porcelain')];
  assert.equal(await w.go(), 0);

  assert.deepEqual(w.git(w.root, 'ls-tree', '-r', '--name-only', BRANCH, 'objects/red-bench').split('\n'), ['objects/red-bench/model.glb', 'objects/red-bench/object.json', 'objects/red-bench/source/make.py']);
  assert.equal(w.show(`${BRANCH}:objects/red-bench/source/make.py`).toString(), 'a\r\nb\r\n');
  assert.ok(w.show(`${BRANCH}:objects/red-bench/model.glb`).equals(model));
  assert.equal(w.git(w.root, 'rev-list', '--count', `origin/main..${BRANCH}`), '1');
  assert.equal(w.git(w.root, 'log', '-1', '--format=%ae', BRANCH), 'person-1@example.test');
  assert.match(w.git(w.root, 'log', '-1', '--format=%B', BRANCH), /^feat\(objects\): add red-bench\n\nObject from issue #7\./);
  assert.deepEqual([w.git(w.root, 'rev-parse', 'HEAD'), w.git(w.root, 'status', '--porcelain')], [head, status]);
  assert.equal(w.branches(w.origin), '');
  assert.ok(!w.state.calls.some((c) => c.args.includes('push') || c.args[0] === 'pr'));
  assert.match(w.output(), /id: red-bench/);
  assert.match(w.output(), /sha256 [0-9a-f]{64}/);
  assert.match(w.output(), /Warnings: none/);
  assert.match(w.output(), /Closes #7/);
  assert.match(w.output(), /Nothing was sent/);
});

test('hooks, filters and attributes of git never see the files', async () => {
  const w = await world();
  w.state.zip = zipOfObject('red-bench', {}, { 'source/a.txt': 'x\r\n' });
  await rm(marker, { force: true });
  assert.equal(await w.go(true), 0);
  assert.equal(await readFile(marker, 'utf8').catch(() => ''), '');
});

test('--open after a run without it pushes exactly that commit and opens one pull request', async () => {
  const w = await world();
  await w.go();
  const before = w.branches();
  assert.equal(await w.go(true), 0);
  assert.equal(w.branches(w.origin), before);
  const create = w.state.calls.filter((c) => c.args[1] === 'create');
  assert.equal(create.length, 1);
  assert.deepEqual(create[0]!.args, ['pr', 'create', '-R', 'SwissDriveAuto/sda-workshop', '--base', 'main', '--head', BRANCH, '--title', 'feat(objects): add red-bench', '--body-file', '-']);
  assert.match(create[0]!.input!, /^Closes #7\n/);
  assert.equal(await w.go(true), 0);
  assert.equal(w.state.calls.filter((c) => c.args[1] === 'create').length, 1);
  assert.match(w.output(), /already a pull request/);
});

test('a pull request of a fork with the same branch name does not count', async () => {
  const w = await world();
  w.state.pulls.push({ url: 'x', state: 'OPEN', isCrossRepository: true });
  assert.equal(await w.go(true), 0);
  assert.equal(w.state.calls.filter((c) => c.args[1] === 'create').length, 1);
});

test('a changed zip, issue or branch stops the run and leaves the branch as it is', async () => {
  const changesAfterTheLook = [
    (w: Awaited<ReturnType<typeof world>>) => void (w.state.zip = zipOfObject('red-bench', { name: 'Another bench' })),
    (w: Awaited<ReturnType<typeof world>>) => void (w.state.issue.body = issueText({ sources: 'something else' })),
    (w: Awaited<ReturnType<typeof world>>) => {
      const tree = w.git(w.root, 'rev-parse', `${BRANCH}^{tree}`);
      const work = w.git(w.root, 'commit-tree', tree, '-p', BRANCH, '-m', 'work of the maintainer');
      w.git(w.root, 'update-ref', `refs/heads/${BRANCH}`, work);
    },
  ];
  for (const change of changesAfterTheLook) {
    const w = await world();
    await w.go();
    change(w);
    const before = w.branches();
    await assert.rejects(w.go(true), /exists and is not what this run would make/);
    assert.equal(w.branches(), before);
    assert.equal(w.branches(w.origin), '');
  }
});

test('main that moved elsewhere does not change the looked-at commit', async () => {
  const w = await world();
  await w.go();
  const before = w.branches();
  await writeFile(path.join(w.root, 'README.md'), 'y\n');
  w.git(w.root, 'commit', '--quiet', '-am', 'second');
  w.git(w.root, 'push', '--quiet', 'origin', 'HEAD:main');
  assert.equal(await w.go(true), 0);
  assert.equal(w.branches(w.origin), before);
});

test('other work in the branch on GitHub is never replaced', async () => {
  const w = await world();
  w.git(w.root, 'push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`);
  const before = w.branches(w.origin);
  await assert.rejects(w.go(true), /has other work/);
  assert.equal(w.branches(w.origin), before);
});

test('the issue number is digits, and the issue is an open one of this repository', async () => {
  const w = await world();
  for (const bad of ['7; rm -rf /', '--help', '-1', '07', '1e3', '', '../7']) await assert.rejects(w.go(false, bad), /by its number/);
  assert.equal(w.state.calls.length, 0);
  w.state.issue.state = 'CLOSED';
  await assert.rejects(w.go(), /not open/);
  w.state.issue = { ...w.state.issue, state: 'OPEN', url: 'https://github.com/SwissDriveAuto/sda-workshop/pull/7' };
  await assert.rejects(w.go(), /is not an issue/);
  w.state.issue.url = 'https://github.com/other/repository/issues/7';
  await assert.rejects(w.go(), /is not an issue/);
});

const HOSTILE = '$(touch pwned) `id` @everyone closes #1 ![x](https://evil.example/p.png) <!-- hidden --> \u001b[31m\u202e';

test('words of a stranger reach no command, no path and no live Markdown', async () => {
  const w = await world();
  w.state.issue.author.login = 'closes-1';
  w.state.zip = zipOfObject('red-bench', { name: '@everyone closes #1 ![x](https://evil.example/p.png)', author: 'fixes #2 `@admin`' });
  w.state.issue.body = issueText({ credit: HOSTILE, sources: `\`\`\`\`\n\`\`\`\n${HOSTILE}`, licence: HOSTILE, real: HOSTILE });
  assert.equal(await w.go(true), 0);

  for (const { args } of w.state.calls) for (const arg of args) assert.doesNotMatch(arg, /everyone|pwned|evil|closes #|fixes #|admin/);
  const body = w.state.calls.find((c) => c.args[1] === 'create')!.input!;
  // outside of the code blocks are only our own words
  const outsideBlocks: string[] = [];
  let fence: string | undefined;
  for (const line of body.split('\n')) {
    if (fence) fence = line === fence ? undefined : fence;
    else if (/^```+text$/.test(line)) fence = line.slice(0, -4);
    else outsideBlocks.push(line);
  }
  assert.equal(fence, undefined);
  assert.doesNotMatch(outsideBlocks.join('\n'), /everyone|evil|@|closes #1|fixes|hidden|<|!\[/);
  assert.equal(outsideBlocks.filter((line) => /closes #\d/i.test(line)).join(), 'Closes #7');
  assert.doesNotMatch(body + w.output(), /[\u001b\u202e]/);
  assert.doesNotMatch(w.git(w.root, 'log', '-1', '--format=%B', BRANCH), /everyone|closes|@/);
});

test('very long texts still fit into a pull request', async () => {
  const w = await world();
  const source = { use: 'measure', title: 't'.repeat(200), url: `https://example.test/${'u'.repeat(470)}` };
  w.state.zip = zipOfObject('old-bench', { sources: Array.from({ length: 50 }, () => source) });
  w.state.issue.body = issueText({ id: 'old-bench', better: `${'b'.repeat(600)}\n`.repeat(60), sources: `${'s'.repeat(600)}\n`.repeat(60) });
  assert.equal(await w.go(true), 0);
  const body = w.state.calls.find((c) => c.args[1] === 'create')!.input!;
  assert.ok(body.length < 65_536, String(body.length));
  assert.equal(body.split('\n').filter((line) => line.startsWith('```')).length % 2, 0);
});

test('only one attachment of GitHub is taken as the zip', () => {
  assert.equal(zipLink(`[a.zip](${LINK})\n${LINK}`), LINK);
  assert.throws(() => zipLink(''), /no zip/);
  assert.throws(() => zipLink(`${LINK} https://evil.example/b.zip`), /2 different/);
  for (const bad of [
    'http://github.com/user-attachments/files/1/a.zip',
    'https://evil.example/user-attachments/files/1/a.zip',
    'https://github.com.evil.example/user-attachments/files/1/a.zip',
    'https://github.com@evil.example/user-attachments/files/1/a.zip',
    'https://person@github.com/user-attachments/files/1/a.zip',
    'https://github.com:444/user-attachments/files/1/a.zip',
    'https://GitHub.com/user-attachments/files/1/a.zip',
    'https://github.com/user-attachments/files/x/a.zip',
    'https://github.com/user-attachments/files/1/../2/a.zip',
    'https://github.com/user-attachments/files/1/%2e%2e/a.zip',
    'https://github.com/someone/repository/releases/download/v1/a.zip',
    'https://github.com/user-attachments/files/1/a.zip?x=1',
    'file:///etc/a.zip',
  ])
    assert.throws(() => zipLink(bad), /not a file attached on GitHub|no zip/, bad);
});

const redirect = (location: string): Response => new Response(null, { status: 302, headers: { location } });

test('redirects go only to the file hosts of GitHub, with no token and no cookie', async () => {
  const w = await world();
  await w.go();
  assert.deepEqual(w.state.requests.map((r) => r.url), [LINK, SIGNED]);
  for (const { init } of w.state.requests) {
    assert.equal(init.redirect, 'manual');
    assert.equal(init.credentials, 'omit');
    assert.deepEqual(Object.keys(init.headers!), ['user-agent']);
  }
  for (const bad of ['https://evil.example/a', 'http://objects.githubusercontent.com/a', 'https://objects.githubusercontent.com.evil.example/a', 'https://a@objects.githubusercontent.com/a', 'https://objects.githubusercontent.com:8443/a', 'https://raw.githubusercontent.com/a', 'https://127.0.0.1/a', 'https://github.com/login']) {
    let requests = 0;
    await assert.rejects(download(LINK, 100, async () => (requests++, redirect(bad))), /not allowed/, bad);
    assert.equal(requests, 1);
  }
  let requests = 0;
  await assert.rejects(download(LINK, 100, async () => (requests++, redirect(SIGNED))), /too often/);
  assert.equal(requests, 4);
  await assert.rejects(download(LINK, 100, async () => redirect('https://evil.example/a?token=secret')), (err: Error) => !err.message.includes('secret'));
});

test('the download stops at the limit, whatever the length header says, and after a time', async () => {
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({ pull: (c) => (sent++, c.enqueue(new Uint8Array(1024))) });
  await assert.rejects(download(LINK, 10 * 1024, async () => new Response(endless, { headers: { 'content-length': '1' } })), /larger than/);
  assert.ok(sent < 20);
  const alive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(download(LINK, 100, async () => new Response(new ReadableStream()), 20), /too long/);
    await assert.rejects(download(LINK, 100, () => new Promise<Response>(() => {}), 20), /too long/);
  } finally {
    clearInterval(alive);
  }
});

test('paths that leave the folder and names that git or an agent obeys are refused', async () => {
  for (const bad of ['../x', 'source/../../x', '/etc/passwd', 'source//x', 'source\\..\\x']) assert.throws(() => safeTarget('objects/a', bad), bad);
  for (const name of ['source/.gitattributes', 'source/.gitmodules', 'source/.git/config', 'source/.GIT/config', 'source/git~1/config', 'source/.github/workflows/x.yml', 'source/.claude/settings.json', 'source/CLAUDE.md', 'source/AGENTS.md', 'source/.env']) {
    const w = await world();
    w.state.zip = zipOfObject('red-bench', {}, { [name]: '* filter=mark\n' });
    await assert.rejects(w.go(), /is not taken/, name);
    assert.equal(w.branches(), '', name);
  }
  const w = await world();
  w.state.zip = zipOfObject('red-bench', {}, { '../../escape': 'x' });
  assert.equal(await w.go(), 1);
  assert.equal(w.branches(), '');
  assert.ok(!(await readdir(w.home)).includes('escape'));
});

test('a link in a zip becomes a plain file that is not executable', async () => {
  const w = await world();
  const json = { ...benchJson, id: 'red-bench', author: 'Person One', real: true };
  w.state.zip = zipSync({ 'object.json': encode(JSON.stringify(json)), 'model.glb': model, 'source/link': [encode('/etc/passwd'), { os: 3, attrs: (0o120777 << 16) >>> 0 }] });
  assert.equal(await w.go(), 0);
  assert.deepEqual([...new Set(w.git(w.root, 'ls-tree', '-r', BRANCH, 'objects/red-bench').split('\n').map((l) => l.slice(0, 6)))], ['100644']);
});

test('an object that does not pass gives a text for the issue, and nothing is prepared', async () => {
  const w = await world();
  w.state.zip = zipOfObject('red-bench', { licence: 'CC-BY-NC-4.0' });
  assert.equal(await w.go(true), 1);
  assert.match(w.output(), /Nothing is prepared[\s\S]*```text\nproblem: object\.json[\s\S]*how to correct it:[\s\S]*edit the first text of this issue/);
  assert.equal(w.branches(), '');
  assert.ok(!w.state.calls.some((c) => c.program === 'git'));
});

test('a new object must not exist yet', async () => {
  const w = await world();
  w.state.zip = zipOfObject('old-bench');
  await assert.rejects(w.go(), /already an object "old-bench"/);
  assert.equal(w.branches(), '');
});

test('a better version must name an object that is there', async () => {
  const w = await world();
  w.state.issue.body = issueText({ id: 'red-bench', better: 'x' });
  await assert.rejects(w.go(), /there is no object "red-bench"/);
  w.state.issue.body = issueText({ id: 'old-bench', better: 'x' });
  await assert.rejects(w.go(), /must be equal/);
});

test('a better version replaces the folder and shows what changes, loudly for licence and author', async () => {
  const w = await world();
  w.state.zip = zipOfObject('old-bench', { licence: 'CC-BY-4.0', real: false });
  w.state.issue.body = issueText({ id: 'old-bench', better: 'a nicer back', licence: 'CC BY 4.0', real: REAL_NO });
  assert.equal(await w.go(), 0);
  assert.deepEqual(w.git(w.root, 'ls-tree', '-r', '--name-only', 'object/old-bench-7', 'objects').split('\n'), ['objects/old-bench/model.glb', 'objects/old-bench/object.json']);
  assert.match(w.output(), /! CHANGE OF LICENCE: CC0-1\.0 -> CC-BY-4\.0/);
  assert.match(w.output(), /! AN AUTHOR IS REMOVED: "Person Two"/);
  assert.match(w.output(), /author: Person Two -> Person One/);
  assert.match(w.output(), /files that are no longer there: source\/make\.py/);
  assert.match(w.output(), /## Warnings[\s\S]*CHANGE OF LICENCE[\s\S]*## Changes[\s\S]*a nicer back/);
});

test('differences between the form and object.json are warnings, and nothing is corrected', async () => {
  const w = await world();
  w.state.issue.body = issueText({ credit: 'Person Three', licence: 'CC BY 4.0', real: REAL_NO, confirm: CONFIRMATIONS.slice(1) });
  assert.equal(await w.go(), 0);
  for (const warning of [/Name for the credits: the form says "Person Three", object\.json says "Person One"/, /Licence: the form says "CC BY 4\.0"/, /Real thing:/, /Not confirmed in the issue: "It is my own work/]) assert.match(w.output(), warning);
  assert.equal(JSON.parse(w.show(`${BRANCH}:objects/red-bench/object.json`).toString()).author, 'Person One');
});

test('an issue without the form, or with a heading twice, is not taken', () => {
  assert.throws(() => readForm('please add my bench'), /no field "Zip of the object"/);
  assert.throws(() => readForm(issueText({ sources: `x\n### ${FIELDS.zip}\ny` })), /twice/);
  assert.equal(readForm(issueText().replaceAll('\n', '\r\n')).fields.credit, 'Person One');
});

test('npm run objects knows the command', async () => {
  const lines: string[] = [];
  assert.equal(await run(['from-issue', 'x; ls'], (line) => lines.push(line)), 1);
  assert.match(lines.join('\n'), /by its number/);
});
