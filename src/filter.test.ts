import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fits, type Entry, type Wanted } from './filter.ts';

const ENTRIES: Record<string, Entry> = {
  bench: { name: 'Holzbänkli', author: 'Person One', kind: 'bench', country: '' },
  tower: { name: 'Old tower (1 < 2)', author: 'Zoë', kind: 'landmark', country: 'ch' },
  fountain: { name: 'Stone fountain', author: 'Person Two', kind: 'fountain', country: 'ch' },
};
const found = (wanted: Partial<Wanted>): string[] => Object.keys(ENTRIES).filter((id) => fits(ENTRIES[id]!, { words: '', ...wanted }));

test('without words and filters everything is there', () => {
  assert.deepEqual(found({}), ['bench', 'tower', 'fountain']);
  assert.deepEqual(found({ words: '  ' }), ['bench', 'tower', 'fountain']);
});

test('the search looks at name and author, without capital letters, accents and order', () => {
  assert.deepEqual(found({ words: 'BANKLI' }), ['bench']);
  assert.deepEqual(found({ words: 'zoe' }), ['tower']);
  assert.deepEqual(found({ words: 'person' }), ['bench', 'fountain']);
  assert.deepEqual(found({ words: ' two  STONE ' }), ['fountain']);
  assert.deepEqual(found({ words: '1 < 2)' }), ['tower']);
  assert.deepEqual(found({ words: 'person tower' }), []);
  // the kind is a filter, not a word
  assert.deepEqual(found({ words: 'landmark' }), []);
});

test('kind and country, also no country, and all together', () => {
  assert.deepEqual(found({ kind: 'bench' }), ['bench']);
  assert.deepEqual(found({ country: 'ch' }), ['tower', 'fountain']);
  assert.deepEqual(found({ country: '' }), ['bench']);
  assert.deepEqual(found({ words: 'person', kind: 'fountain', country: 'ch' }), ['fountain']);
  assert.deepEqual(found({ kind: 'bench', country: 'ch' }), []);
});
