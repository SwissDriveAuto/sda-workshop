import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL, chooser, LIST_FORMAT, LIST_LIMITS, parseList } from './object-list.ts';

const list = (fields: object): Uint8Array => new TextEncoder().encode(JSON.stringify({ format: LIST_FORMAT, version: 1, ...fields }));

test('a list names objects, countries and kinds, or all', () => {
  assert.deepEqual(parseList(list({ objects: 'all' })), ALL);
  const takes = chooser(parseList(list({ objects: ['park-bench'], countries: ['ch'], kinds: ['fountain'] })));
  assert.equal(takes({ id: 'park-bench', kind: 'bench' }), true);
  assert.equal(takes({ id: 'tower', kind: 'landmark', country: 'ch' }), true);
  assert.equal(takes({ id: 'old-fountain', kind: 'fountain' }), true);
  assert.equal(takes({ id: 'tower', kind: 'landmark' }), false);
  assert.equal(chooser(ALL)({ id: 'tower', kind: 'landmark' }), true);
});

test('a bad list is refused with the reason', () => {
  const refused = (bytes: Uint8Array, reason: RegExp) => assert.throws(() => parseList(bytes), reason);
  refused(new TextEncoder().encode('{'), /not JSON/);
  refused(new TextEncoder().encode('null'), /not a list of fields/);
  refused(new Uint8Array(LIST_LIMITS.bytes + 1), /larger than 1 MB/);
  refused(list({ format: 'other', objects: 'all' }), /"format" must be/);
  refused(list({ version: 2, objects: 'all' }), /"version" 1/);
  refused(list({}), /names no object/);
  refused(list({ objects: [] }), /names no object/);
  refused(list({ objects: 'all', kinds: ['bench'] }), /"all" already has/);
  refused(list({ objects: 'park-bench' }), /not a list of at most/);
  refused(list({ objects: ['park-bench', '../x'] }), /entry 2 is not the id/);
  refused(list({ objects: ['https://example.test/'] }), /entry 1 is not the id/);
  refused(list({ countries: ['Switzerland'] }), /not a country/);
  refused(list({ kinds: [1] }), /not a kind/);
  refused(list({ objects: Array(LIST_LIMITS.entries + 1).fill('a') }), /at most 10000/);
  // an address has no field
  refused(list({ objects: 'all', url: 'https://example.test/' }), /may only have the fields/);
  refused(new TextEncoder().encode(`{"format":"${LIST_FORMAT}","version":1,"objects":"all","__proto__":{}}`), /may only have the fields/);
});
