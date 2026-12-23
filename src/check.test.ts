import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { PACKAGE_LIMITS } from 'your-map-your-rules/tools/object-check';
import { checkFile } from './check.ts';

test('a broken zip gives a problem', async () => {
  for (const content of ['', 'not a zip', readFileSync(path.join(import.meta.dirname, 'check.ts'))]) {
    const answer = await checkFile(new Blob([content]));
    assert.ok('problems' in answer);
    assert.equal(answer.problems[0]?.rule, 'zip');
    assert.equal(answer.object, undefined);
  }
});

test('a file that is too large is not read', async () => {
  const large = { size: PACKAGE_LIMITS.bytes + 1, arrayBuffer: () => assert.fail('it was read') } as unknown as Blob;
  assert.deepEqual(await checkFile(large), { largest: PACKAGE_LIMITS.bytes });
});

test('a folder or a file that is gone is an answer, not a crash', async () => {
  const gone = { size: 1, arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as Blob;
  assert.deepEqual(await checkFile(gone), { error: 'unreadable' });
});
