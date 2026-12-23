import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { test } from 'node:test';
import { commentBody, MARKER } from './comment.ts';
import { ARTIFACT, CHECK_WORKFLOW, report, type Api, type RunEvent } from './report.ts';
import { LIMITS, parseResult, RESULT_FORMAT, type CheckResult } from './result.ts';

const facts = { runUrl: 'https://example.test/run/1', workflowsChanged: false };
const result = (...problems: string[]): CheckResult => ({
  format: RESULT_FORMAT,
  version: 1,
  more: 0,
  objects: [{ folder: 'park-bench', more: 0, problems: problems.map((problem) => ({ where: 'object.json', problem, fix: 'Correct it.' })) }],
});

/** The lines in the code block, and everything else. */
function split(body: string): { code: string; rest: string } {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => /^`{3,}text$/.test(line));
  const fence = lines[start]!.replace('text', '');
  // a line of at least as many backticks closes a block
  const end = lines.findIndex((line, i) => i > start && new RegExp(`^ {0,3}${fence}\`*\\s*$`).test(line));
  assert.ok(start >= 0 && end > start);
  return { code: lines.slice(start + 1, end).join('\n'), rest: [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n') };
}

test('hostile text stays inside the code block', () => {
  const hostile = ['```', '``````\n# title', '@someone', '<img src=x onerror=alert(1)>', '[link](https://evil.example)', `${MARKER}`, 'a‮b'];
  const bad = result(...hostile);
  bad.objects[0]!.folder = '```\n@folder';
  bad.objects[0]!.problems[0]!.fix = '```';
  const body = commentBody(bad, facts);
  const { code, rest } = split(body);
  for (const word of ['@someone', '@folder', '<img', 'evil.example', '# title']) {
    assert.ok(code.includes(word), word);
    assert.ok(!rest.includes(word), word);
  }
  assert.doesNotMatch(body, /‮/);
  assert.ok(body.startsWith(MARKER));
});

test('very long text is cut to what a comment holds', () => {
  const long = result(...Array.from({ length: LIMITS.problems }, () => '`'.repeat(5000)));
  long.objects = Array.from({ length: LIMITS.objects }, () => long.objects[0]!);
  const body = commentBody(long, facts);
  assert.ok(body.length < 65_536 + 0, String(body.length));
  assert.match(split(body).code, /cut: run the check/);
});

test('a forged result is refused', () => {
  const good = result('wrong');
  assert.deepEqual(parseResult(JSON.stringify(good)), good);
  const forged: unknown[] = [
    'not json',
    [],
    { ...good, pull: 1 },
    { ...good, version: 2 },
    { ...good, more: -1 },
    { ...good, objects: Array.from({ length: LIMITS.objects + 1 }, () => good.objects[0]) },
    { ...good, objects: [{ ...good.objects[0], folder: 'x'.repeat(LIMITS.folder + 1) }] },
    { ...good, objects: [{ ...good.objects[0], problems: [{ where: 'a', problem: 'b' }] }] },
    { ...good, objects: [{ ...good.objects[0], problems: [{ where: 'a', problem: 'b', fix: 7 }] }] },
    { ...good, objects: [null] },
  ];
  for (const value of forged) assert.throws(() => parseResult(typeof value === 'string' ? value : JSON.stringify(value)), /not valid/, JSON.stringify(value).slice(0, 100));
  assert.throws(() => parseResult(' '.repeat(LIMITS.bytes + 1)), /not valid/);
});

const event = (more: Partial<RunEvent['workflow_run']> = {}): RunEvent => ({
  repository: { full_name: 'owner/workshop' },
  workflow_run: {
    id: 9,
    path: CHECK_WORKFLOW,
    event: 'pull_request',
    conclusion: 'failure',
    html_url: 'https://example.test/run/9',
    head_sha: 'abc',
    head_branch: 'x&state=closed',
    head_repository: { full_name: 'fork/workshop', owner: { login: 'fork' } },
    ...more,
  },
});

const pull = (number: number, sha = 'abc', head = 'fork/workshop') => ({ number, head: { sha, repo: { full_name: head } }, base: { repo: { full_name: 'owner/workshop' } } });

interface Fake {
  api: Api;
  calls: string[];
  written: { method: string; address: string; body: string }[];
}
function fake({ pulls = [pull(3)], file, size, comments = [] as object[], files = ['objects/park-bench/model.glb'] }: { pulls?: object[]; file?: unknown; size?: number; comments?: object[]; files?: string[] } = {}): Fake {
  const calls: string[] = [];
  const written: Fake['written'] = [];
  const zip = zipSync({ 'result.json': new TextEncoder().encode(typeof file === 'string' ? file : JSON.stringify(file ?? null)) });
  const api: Api = {
    json: async (method, address, body) => {
      calls.push(`${method} ${address}`);
      if (method !== 'GET') return written.push({ method, address, body: (body as { body: string }).body });
      if (address.includes('/artifacts?')) return { artifacts: file === undefined ? [] : [{ id: 5, name: ARTIFACT, expired: false, size_in_bytes: size ?? zip.byteLength }] };
      if (address.includes('/pulls?')) return pulls;
      if (address.includes('/comments')) return comments;
      if (address.includes('/files')) return files.map((filename) => ({ filename }));
      throw new Error(`unexpected ${address}`);
    },
    bytes: async (address) => {
      calls.push(`GET ${address}`);
      return zip;
    },
  };
  return { api, calls, written };
}

test('the comment goes to the pull request of the run, found by head repository and commit', async () => {
  const { api, calls, written } = fake({ file: result('wrong'), pulls: [pull(1, 'old'), pull(2, 'abc', 'other/workshop'), pull(3)] });
  await report(api, event());
  assert.ok(calls[0]!.startsWith('GET /repos/owner/workshop/pulls?state=open&head=fork%3Ax%26state%3Dclosed&'), calls[0]);
  assert.deepEqual(written.map((w) => `${w.method} ${w.address}`), ['POST /repos/owner/workshop/issues/3/comments']);
  assert.match(written[0]!.body, /do not pass yet[\s\S]*problem: object\.json: wrong/);
  assert.doesNotMatch(written[0]!.body, /Maintainers/);
});

test('only the comment of the bot with the marker is updated', async () => {
  const comments = [
    { id: 1, user: { login: 'someone' }, body: MARKER },
    { id: 2, user: { login: 'github-actions[bot]' }, body: 'another' },
    { id: 3, user: { login: 'github-actions[bot]' }, body: `${MARKER}\nold` },
  ];
  const { api, written } = fake({ file: result(), comments });
  await report(api, event({ conclusion: 'success' }));
  assert.deepEqual(written.map((w) => `${w.method} ${w.address}`), ['PATCH /repos/owner/workshop/issues/comments/3']);
  assert.match(written[0]!.body, /All changed objects pass/);
});

test('without changed objects nothing is written, but an older comment is updated', async () => {
  const none: CheckResult = { format: RESULT_FORMAT, version: 1, objects: [], more: 0 };
  const quiet = fake({ file: none });
  await report(quiet.api, event({ conclusion: 'success' }));
  assert.deepEqual(quiet.written, []);
  const older = fake({ file: none, comments: [{ id: 3, user: { login: 'github-actions[bot]' }, body: MARKER }] });
  await report(older.api, event({ conclusion: 'success' }));
  assert.match(older.written[0]!.body, /changes no object any more/);
});

test('a change of the workflows is said', async () => {
  const { api, written } = fake({ file: result(), files: ['.github/workflows/objects.yml'] });
  await report(api, event({ conclusion: 'success' }));
  assert.match(written[0]!.body, /Maintainers/);
});

test('other runs write nothing', async () => {
  for (const other of [{ path: '.github/workflows/other.yml' }, { event: 'push' }, { conclusion: 'cancelled' }, { head_sha: 'new' }, { head_repository: null }]) {
    const { api, written } = fake({ file: result('wrong') });
    await report(api, event(other));
    assert.deepEqual(written, [], JSON.stringify(other));
  }
  const without = fake();
  await report(without.api, event({ conclusion: 'success' }));
  assert.deepEqual(without.written, []);
});

test('a forged, too large or contradicting artifact writes nothing new and fails', async () => {
  const forged = [{ file: '{"objects":"@someone"}' }, { file: result(), size: LIMITS.bytes + 1 }, { file: 'x'.repeat(LIMITS.bytes + 1) }, { file: result() }, {}];
  for (const options of forged) {
    const { api, written } = fake(options);
    await assert.rejects(report(api, event()), /missing or not valid/);
    assert.deepEqual(written, []);
    const older = fake({ ...options, comments: [{ id: 3, user: { login: 'github-actions[bot]' }, body: MARKER }] });
    await assert.rejects(report(older.api, event()));
    assert.match(older.written[0]!.body, /could not be read/);
    assert.doesNotMatch(older.written[0]!.body, /@someone/);
  }
});
