import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

// the module looks for the box of the 3D view
Object.assign(globalThis, { document: { querySelector: () => null, getElementById: () => null } });
const { lastPlace } = await import('./version-view.ts');

const real = globalThis.fetch;
afterEach(() => void (globalThis.fetch = real));

/** Answers in this order; an Error is a broken connection. */
function answers(...list: (object | number | Error)[]): void {
  globalThis.fetch = async () => {
    const next = list.shift();
    if (next instanceof Error || next === undefined) throw next ?? new Error('one question too many');
    return typeof next === 'number' ? Response.json({}, { status: next }) : Response.json(next);
  };
}

test('the place of the version before: there, none, or not known', async () => {
  const draft = { files: [{ path: 'object.json', bytes: 1, url: 'https://storage.example.test/object.json' }] };
  const place = { map: 'lv95', at: [2600000, 1200000], heading: 0 };
  answers(draft, { place });
  assert.deepEqual(await lastPlace('o1'), place);
  answers(draft, {});
  assert.equal(await lastPlace('o1'), null);
  for (const broken of [[new Error('gone')], [500], [draft, new Error('gone')], [draft, 503]]) {
    answers(...broken);
    assert.equal(await lastPlace('o1'), undefined);
  }
});
