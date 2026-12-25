import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { checkZip, PACKAGE_LIMITS, type ObjectFile, type ObjectPlace } from 'your-map-your-rules/tools/object-check';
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

test('a good object without a place takes over the place of the version before, and keeps an own one', async () => {
  const folder = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
  const files = new Map(['object.json', 'model.glb'].map((name) => [name, new Uint8Array(readFileSync(path.join(folder, name)))]));
  const zip = (change: Partial<ObjectFile> = {}): Blob => {
    const object = JSON.parse(new TextDecoder().decode(files.get('object.json'))) as ObjectFile;
    return new Blob([zipSync({ 'object.json': strToU8(JSON.stringify({ ...object, ...change })), 'model.glb': files.get('model.glb')! })]);
  };
  const place = { map: 'lv95', at: [2600000, 1200000], heading: 85, height: 500 } as const;
  const placeIn = async (blob: Blob, before?: ObjectPlace) => {
    const answer = await checkFile(blob, before);
    assert.ok('problems' in answer);
    return answer.placed && checkZip(answer.placed).object?.place;
  };
  assert.deepEqual(await placeIn(zip(), place), place);
  assert.equal(await placeIn(zip()), undefined);
  assert.equal(await placeIn(zip({ real: true, place: { map: 'lv95', at: [2600010, 1200000], heading: 0 } }), place), undefined);
  // a place that the check refuses for this object, and an object with a problem
  assert.equal(await placeIn(zip(), { ...place, height: 1e6 }), undefined);
  assert.equal(await placeIn(zip({ licence: 'none' }), place), undefined);
});
