import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { forgetZip, keepZip, keptZip } from './kept-zip.ts';

/** What the module needs of the cache of a browser. */
let stored: Response | undefined;
beforeEach(() => {
  stored = undefined;
  Object.assign(globalThis, {
    caches: {
      open: async () => ({ put: async (_: string, answer: Response) => void (stored = answer) }),
      match: async () => stored?.clone(),
      delete: async () => Boolean(((stored = undefined), true)),
    },
  });
});

test('the zip is there until it is forgotten', async () => {
  assert.equal(await keptZip(), undefined);
  await keepZip(new Blob(['a zip']));
  assert.equal(await (await keptZip())!.text(), 'a zip');
  await forgetZip();
  assert.equal(await keptZip(), undefined);
});

test('after an hour it is gone', async (context) => {
  await keepZip(new Blob(['a zip']));
  context.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61 * 60 * 1000 });
  assert.equal(await keptZip(), undefined);
  assert.equal(stored, undefined);
});

test('a browser that keeps nothing is no error', async () => {
  Object.assign(globalThis, { caches: undefined });
  assert.equal(await keptZip(), undefined);
});
