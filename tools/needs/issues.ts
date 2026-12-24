/**
 * The open issues with the label "wish" or "improve" that a maintainer has shown, for the page "Needs work". The build reads them, never the
 * browser. Every text in them is from a stranger: here it becomes short plain text, known values and https links.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelKind } from 'your-map-your-rules/tools/object-check';
import { NEED_LABELS, SHOWN_LABEL, type Need } from '../../src/addresses.ts';
import { countryCode } from '../../src/country.ts';
import { foreign } from '../../src/html.ts';
import { t } from '../../src/i18n.ts';
import { isKindName, KIND_NAME, KIND_TEXT } from '../../src/kinds.ts';
import { LEVEL_TEXT, type Level, type NeedEntry, type NeedList } from '../../src/needs-page.ts';
import { readNeedForm } from '../objects/issue-form.ts';

const API = 'https://api.github.com/repos/SwissDriveAuto/sda-workshop/issues';
const PER_PAGE = 100;
/** A guard against a list without end. */
const MAX_PAGES = 30;
/** For all pages together. */
const TIMEOUT_MS = 20_000;

export const LIMITS = { name: 90, place: 80, size: 80, why: 300, links: 5, url: 500, body: 20_000 } as const;

/** One line of plain text: no control and no direction characters, and not longer than `max`. */
export function clean(value: string, max: number): string {
  const line = foreign(value.slice(0, max * 8).replace(/\s+/g, ' ')).replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}]/gu, '').trim();
  const signs = [...line];
  return signs.length > max ? `${signs.slice(0, max - 1).join('').trimEnd()}…` : line;
}

/** A link only with https, without user name and password, to a host with a dot. */
function httpsLink(address: string): URL | undefined {
  if (!address.startsWith('https://') || address.length > LIMITS.url) return undefined;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  return url.protocol === 'https:' && !url.username && !url.password && url.hostname.replace(/\.$/, '').includes('.') ? url : undefined;
}

/** Brackets and signs of the sentence around an address. A closing bracket that belongs to it stays. */
function trim(word: string): string {
  let address = word.replace(/^\(+/, '');
  const count = (sign: string): number => address.split(sign).length;
  while (/[.,;:!?*_]$/.test(address) || (address.endsWith(')') && count(')') > count('('))) address = address.slice(0, -1);
  return address;
}

/** The addresses in a text, each once, as far as they are allowed links. */
export function links(text: string): { url: string; host: string }[] {
  const found = new Map<string, string>();
  for (const word of text.slice(0, LIMITS.body).split(/[\s<>"'`[\]]+/)) {
    const url = httpsLink(trim(word));
    if (url) found.set(url.href, url.hostname);
    if (found.size === LIMITS.links) break;
  }
  return [...found].map(([url, host]) => ({ url, host }));
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.toLowerCase();
const kindOf = (value: string): ModelKind | undefined =>
  (Object.keys(KIND_TEXT) as ModelKind[]).find((kind) => [kind, t(KIND_TEXT[kind]), t(KIND_NAME[kind])].some((name) => same(value, name)));
const levelOf = (value: string): Level | undefined => (Object.keys(LEVEL_TEXT) as Level[]).find((level) => same(value, t(LEVEL_TEXT[level])));
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown): string => (typeof value === 'string' ? value : '');
/** A name must show something. */
const readable = (name: string): boolean => /[\p{L}\p{N}]/u.test(name);

/** One entry of the list of GitHub. Nothing: a pull request, a closed issue, one without both labels or without a name. */
export function entry(issue: unknown): NeedEntry | undefined {
  if (!record(issue) || issue.pull_request !== undefined || issue.state === 'closed') return undefined;
  const { number, labels, assignee, assignees } = issue;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1) return undefined;
  const names = new Set((Array.isArray(labels) ? labels : []).map((label: unknown) => (record(label) ? label.name : label)));
  const need: Need | undefined = NEED_LABELS.find((label) => names.has(label));
  if (!need || !names.has(SHOWN_LABEL)) return undefined;

  let form: ReturnType<typeof readNeedForm> | undefined;
  try {
    const body = string(issue.body);
    if (body.length <= LIMITS.body) form = readNeedForm(body);
  } catch {
    // not the text of the form: the title is enough
  }
  const title = clean(string(issue.title).replace(/^\s*(wish|needs work|improve)\s*:/i, ''), LIMITS.name);
  const what = clean(form?.what ?? '', LIMITS.name);
  const name = readable(what) ? what : title;
  if (!readable(name)) return undefined;

  const line = (value: string | undefined, max: number): string | undefined => clean(value ?? '', max) || undefined;
  const kind = form?.kind ?? '';
  return {
    number,
    need,
    name,
    taken: Boolean(assignee) || (Array.isArray(assignees) && assignees.length > 0),
    place: line(form?.place, LIMITS.place),
    country: countryCode(form?.country ?? ''),
    kind: isKindName(kind) ? kind : kindOf(kind),
    level: levelOf(form?.level ?? ''),
    size: line(form?.size, LIMITS.size),
    why: line(form?.why, LIMITS.why),
    sources: links(form?.sources ?? ''),
  };
}

export function entries(issues: readonly unknown[]): NeedEntry[] {
  const found = new Map<number, NeedEntry>();
  for (const issue of issues) {
    const one = entry(issue);
    if (one) found.set(one.number, one);
  }
  return [...found.values()];
}

/** Why the list is not there, in words that are our own. */
class Unread extends Error {}

/** All pages of the shown wishes and of the shown objects to improve. */
async function download(fetcher: typeof fetch, token: string | undefined, timeoutMs: number): Promise<unknown[]> {
  const signal = AbortSignal.timeout(timeoutMs);
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'sda-workshop-build', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const all: unknown[] = [];
  for (const label of NEED_LABELS) {
    for (let page = 1; ; page++) {
      if (page > MAX_PAGES) throw new Unread('the list has too many pages');
      const response = await fetcher(`${API}?state=open&labels=${label},${SHOWN_LABEL}&per_page=${PER_PAGE}&page=${page}`, { headers, signal, redirect: 'error' });
      if (!response.ok) throw new Unread(`GitHub answered ${response.status}${response.status === 403 || response.status === 429 ? ' (request limit?)' : ''}`);
      const items: unknown = await response.json();
      if (!Array.isArray(items)) throw new Unread('GitHub answered with no list');
      all.push(...items);
      if (items.length < PER_PAGE) break;
    }
  }
  return all;
}

export interface Source {
  /** `none`, or a file with the list as GitHub gives it. Else GitHub is asked. */
  from?: string | undefined;
  /** Where a relative path of `from` starts. */
  root: string;
  token?: string | undefined;
  fetch: typeof fetch;
  timeoutMs?: number;
}

/** Never fails: when the list cannot be read, the page says so, and `warning` says why. */
export async function readNeeds({ from, root, token, fetch: fetcher, timeoutMs = TIMEOUT_MS }: Source): Promise<NeedList> {
  if (from === 'none') return { entries: undefined };
  try {
    if (!from) return { entries: entries(await download(fetcher, token, timeoutMs)) };
    const list: unknown = JSON.parse(await readFile(path.resolve(root, from), 'utf8'));
    if (!Array.isArray(list)) throw new Unread('the file holds no list');
    return { entries: entries(list) };
  } catch (error) {
    // never the message of another error: it can hold the token
    const why = error instanceof Unread ? error.message : from ? 'the file could not be read' : 'no answer from GitHub';
    return { entries: undefined, warning: `the page "Needs work" has no list: ${why}` };
  }
}
