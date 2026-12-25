import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkName } from '../server/names.ts';
import { problemText, PROBLEMS } from './account-text.ts';
import { en } from './i18n/en.ts';

const problem = (name: string, wait?: number): string => problemText({ ok: false, body: { problem: name }, wait });

test('each name that the server refuses has a text of its own', () => {
  for (const name of ['', '<b>', 'a@example.test', 'admin']) {
    const checked = checkName(name.padEnd(name ? 3 : 0, '<'));
    if ('problem' in checked) assert.ok(PROBLEMS[`name-${checked.problem}`], checked.problem);
  }
  assert.match(problem('name-length'), /2 to 40/);
});

test('every problem of the server has a text, or is one that the page itself cannot cause', () => {
  const type = /export type Problem =([^;]+);/.exec(readFileSync(path.join(import.meta.dirname, '..', 'server', 'http.ts'), 'utf8'))![1]!;
  const problems = [...type.matchAll(/'([a-z-]+)'/g)].map((match) => match[1]!);
  assert.ok(problems.length > 8);
  // the last ones are of the uploads, which have no page yet
  const others = ['not-found', 'method', 'origin', 'request', 'server', 'fresh', 'wait', 'uploads', 'drafts', 'space', 'no-file', 'busy'];
  for (const name of problems) assert.ok(name in PROBLEMS || others.includes(name), name);
  assert.equal(problem('constructor'), en.problemOther);
  assert.equal(problem('server'), en.problemOther);
});

test('the time to wait is in minutes or hours, never too short', () => {
  assert.equal(problem('wait', 60), en.problemWaitMinute);
  assert.match(problem('wait', 95), /in 2 minutes/);
  assert.match(problem('wait', 3599), /in 60 minutes/);
  assert.match(problem('wait', 86_000), /in 24 hours/);
});
