/**
 * The pull request of an object from an issue. All words of strangers are in code blocks, where no mention, link,
 * picture, Markdown or closing word works.
 */
import { LOOK_YOURSELF, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { codeBlock } from './comment.ts';
import type { IssueForm } from './issue-form.ts';
import { oneLine } from './result.ts';

export interface Facts {
  issue: number;
  account: string;
  form: IssueForm;
  object: ObjectFile;
  /** The object that is on main now, for a better version. */
  old?: ObjectFile;
  files: ReadonlyMap<string, Uint8Array>;
  /** Files of the old folder that the new one does not have. */
  removed: readonly string[];
  zipBytes: number;
  sha256: string;
  warnings: readonly string[];
}

const MAX_LINES = 40;
/** A pull request holds 65536 characters, and there are at most four blocks. */
const MAX_BLOCK = 14_000;
const block = (all: readonly string[]): string => {
  const text = all.join('\n');
  return codeBlock(text.length > MAX_BLOCK ? [text.slice(0, MAX_BLOCK), '(cut: see the files of this pull request)'] : all);
};
const lines = (text: string): string[] => {
  const all = text ? text.split(/\r\n|\r|\n/) : ['(nothing)'];
  return [...all.slice(0, MAX_LINES).map((line) => `  ${oneLine(line)}`), ...(all.length > MAX_LINES ? ['  (cut: see the issue)'] : [])];
};
const size = ({ size: s }: ObjectFile): string => `${Number(s.width)} x ${Number(s.length)} x ${Number(s.height)} m (width x length x height)`;
const sources = ({ sources: list }: ObjectFile): string[] =>
  list.length
    ? list.slice(0, MAX_LINES).map((s) => `  ${oneLine([s.use, s.title, s.author, s.licence, s.url].filter(Boolean).join(' | '))}`)
    : ['  (none)'];

/** What is inside, one line each. No control characters. */
export function contents({ object, files, zipBytes, sha256 }: Facts): string[] {
  return [
    `id: ${object.id}`,
    `name: ${oneLine(object.name)}`,
    `kind: ${object.kind}`,
    `author: ${oneLine(object.author)}`,
    `licence: ${object.licence}`,
    `real: ${object.real ? 'yes' : 'no'}`,
    `size: ${size(object)}`,
    'sources:',
    ...sources(object),
    'files:',
    ...[...files].sort().map(([name, bytes]) => `  ${oneLine(name)} (${bytes.byteLength} bytes)`),
    `zip: ${zipBytes} bytes, sha256 ${sha256}`,
  ];
}

/** What a better version changes in author, licence, sources and size. */
export function changes({ object, old, removed }: Facts): string[] {
  if (!old) return [];
  const rows = [
    ['author', oneLine(old.author), oneLine(object.author)],
    ['licence', oneLine(old.licence), object.licence],
    ['size', size(old), size(object)],
    ['sources', sources(old).map((l) => l.trim()).join('; '), sources(object).map((l) => l.trim()).join('; ')],
  ];
  return [
    ...rows.map(([what, before, after]) => (before === after ? `${what}: no change` : `${what}: ${before} -> ${after}`)),
    ...(removed.length ? [`files that are no longer there: ${removed.map((f) => oneLine(f)).join(', ')}`] : []),
  ];
}

export const prTitle = ({ object, old }: Facts): string => `feat(objects): ${old ? 'new version of' : 'add'} ${object.id}`;

export function prBody(facts: Facts): string {
  const { issue, account, form, warnings, old } = facts;
  const blocks = [`Closes #${issue}`, `${old ? 'A better version of an object' : 'A new object'}, sent with issue #${issue}. Thank you for the work! The files are exactly those of the zip in the issue, after the check of the engine.`];
  if (warnings.length) blocks.push('## Warnings: look at these before you merge', block(warnings));
  blocks.push('## What is inside', block(contents(facts)));
  if (old) blocks.push('## Changes', block(changes(facts)));
  blocks.push(
    '## From the issue',
    block([`account: ${oneLine(account)}`, 'own work or sources, as written:', ...lines(form.fields.sources), ...(old ? ['what is better:', ...lines(form.fields.better)] : [])]),
    LOOK_YOURSELF,
  );
  return blocks.join('\n\n');
}
