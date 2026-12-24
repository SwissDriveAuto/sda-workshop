/**
 * The privileged half of the check of a pull request: it runs from the default branch, reads the result file of the
 * other workflow as data of a stranger, and writes one comment. It takes the pull request from the event of GitHub,
 * never from the file. No packages and no engine: see result.ts.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { commentBody, MARKER } from './comment.ts';
import { LIMITS, parseResult, passed, RESULT_FILE, type CheckResult } from './result.ts';

export const CHECK_WORKFLOW = '.github/workflows/objects.yml';
export const ARTIFACT = 'object-check-result';
const BOT = 'github-actions[bot]';
const PAGE = 100;
const MAX_PAGES = 30;

export interface Api {
  json(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<any>;
  /** A download that stops with an error above `limit` bytes. */
  bytes(path: string, limit: number): Promise<Uint8Array>;
}

/** The `workflow_run` event, as far as it is used. */
export interface RunEvent {
  repository: { full_name: string };
  workflow_run: {
    id: number;
    path: string;
    event: string;
    conclusion: string;
    html_url: string;
    head_sha: string;
    head_branch: string;
    head_repository: { full_name: string; owner: { login: string } } | null;
  };
}

/** All items of a list, page by page; `complete` is false when there are more than are read. */
async function pages(api: Api, address: string): Promise<{ items: any[]; complete: boolean }> {
  const items: any[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const some: any[] = await api.json('GET', `${address}${address.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`);
    items.push(...some);
    if (some.length < PAGE) return { items, complete: true };
  }
  return { items, complete: false };
}

/** The open pull requests whose head is the commit of the run. For a fork the event names none, so they are looked up. */
export async function findPullRequests(api: Api, { repository, workflow_run: run }: RunEvent): Promise<number[]> {
  const head = run.head_repository;
  if (!head) return [];
  const query = new URLSearchParams({ state: 'open', head: `${head.owner.login}:${run.head_branch}` });
  const { items } = await pages(api, `/repos/${repository.full_name}/pulls?${query}`);
  return items
    .filter((pull) => pull.head.sha === run.head_sha && pull.head.repo?.full_name === head.full_name && pull.base.repo.full_name === repository.full_name)
    .map((pull) => pull.number as number);
}

async function unzipResult(zip: Uint8Array): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'workshop-result-'));
  try {
    const file = path.join(folder, 'artifact.zip');
    await writeFile(file, zip);
    // one file, to memory, and not more than the limit: nothing of the zip is written to disk
    return (await promisify(execFile)('unzip', ['-p', file, RESULT_FILE], { maxBuffer: LIMITS.bytes })).stdout;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** The result of the run; undefined when it left none. Throws when it is not as the check writes it. */
export async function readResult(api: Api, repository: string, run: number): Promise<CheckResult | undefined> {
  const { artifacts } = await api.json('GET', `/repos/${repository}/actions/runs/${run}/artifacts?name=${ARTIFACT}`);
  const artifact = artifacts.find((a: any) => a.name === ARTIFACT && !a.expired);
  if (!artifact) return undefined;
  if (artifact.size_in_bytes > LIMITS.bytes) throw new Error('the artifact is too large');
  return parseResult(await unzipResult(await api.bytes(`/repos/${repository}/actions/artifacts/${Number(artifact.id)}/zip`, LIMITS.bytes)));
}

/** Writes or updates the one comment of each pull request of the run. */
export async function report(api: Api, event: RunEvent): Promise<string> {
  const { repository, workflow_run: run } = event;
  const repo = repository.full_name;
  if (run.path.split('@')[0] !== CHECK_WORKFLOW || run.event !== 'pull_request' || !['success', 'failure'].includes(run.conclusion)) return 'not a run of the object check';
  const pulls = await findPullRequests(api, event);
  if (!pulls.length) return 'no open pull request has this commit as its head';

  let result: CheckResult | undefined;
  let unreadable = false;
  try {
    result = await readResult(api, repo, run.id);
    // a passed run without a result has nothing to say (the base had no check yet)
    if (!result && run.conclusion === 'success') return 'the run left no result';
    unreadable = !result || passed(result) !== (run.conclusion === 'success');
  } catch {
    unreadable = true;
  }
  if (unreadable) result = undefined;

  for (const number of pulls) {
    const { items } = await pages(api, `/repos/${repo}/issues/${number}/comments`);
    const old = items.find((c) => c.user?.login === BOT && c.body?.startsWith(MARKER));
    // nothing to say on a pull request without objects, unless an older comment says something else
    if (!old && (!result || (!result.objects.length && !result.more))) continue;
    const files = await pages(api, `/repos/${repo}/pulls/${number}/files`);
    const workflowsChanged = !files.complete || files.items.some((f) => [f.filename, f.previous_filename].some((name) => name?.startsWith('.github/')));
    const body = commentBody(result, { runUrl: run.html_url, workflowsChanged });
    if (old) await api.json('PATCH', `/repos/${repo}/issues/comments/${old.id}`, { body });
    else await api.json('POST', `/repos/${repo}/issues/${number}/comments`, { body });
  }
  if (unreadable) throw new Error('the result of the run is missing or not valid');
  return 'done';
}
