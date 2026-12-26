import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { zipSync, type Zippable } from 'fflate';
import { checkFiles, type ObjectReport } from 'your-map-your-rules/tools/object-check';
import { inspectZip } from '../server/inspect.ts';
import { block, makeGlb } from '../tools/pictures/testing.ts';
import { encodePng } from '../tools/pictures/png.ts';
import { checkFile } from './check.ts';
import { OWN_LIMITS, withOwnRules } from './own-rules.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const model = readFileSync(path.join(BENCH, 'model.glb'));
const record = JSON.parse(readFileSync(path.join(BENCH, 'object.json'), 'utf8')) as object;
const files = (change: object = {}, more: Zippable = {}): Zippable => ({ 'object.json': Buffer.from(JSON.stringify({ ...record, ...change })), 'model.glb': model, ...more });

test('the example of the repository has no finding', () => {
  const { problems, notes } = withOwnRules(checkFiles(new Map(Object.entries(files()) as [string, Uint8Array][])));
  assert.deepEqual([problems, notes], [[], []]);
});

test('what a release cannot take is refused, in the browser and on the server', async () => {
  const deep = `${'['.repeat(3000)}${']'.repeat(3000)}`;
  const nested = JSON.stringify({ ...record, sources: [{ use: 'measure', title: 'x', more: 0 }] }).replace('"more":0', `"more":${deep}`);
  const cases: [string, Zippable][] = [
    ['licence', files({}, { 'LICENSE.txt': new Uint8Array(OWN_LIMITS.licenceText + 1).fill(65) })],
    ['json', files({}, { 'object.json': Buffer.from(nested) })],
    // so deep that no text can be made of it any more
    ['json', files({}, { 'object.json': Buffer.from(nested.replace(deep, `${'['.repeat(30_000)}${']'.repeat(30_000)}`)) })],
    ['author', files({ author: 'Person One <person-1@example.test>' })],
    ['name', files({ name: 'Bench of person-1@example.test' })],
  ];
  for (const [rule, content] of cases) {
    const zip = zipSync(content);
    const inspected = await inspectZip(zip);
    assert.equal(inspected?.object, undefined, rule);
    assert.deepEqual(inspected?.report.problems.map((p) => p.rule), [rule]);
    const inBrowser = await checkFile(new Blob([zip as Uint8Array<ArrayBuffer>]));
    assert.ok('problems' in inBrowser && !inBrowser.object);
    assert.deepEqual(inBrowser.problems, inspected?.report.problems);
  }
  assert.ok((await inspectZip(zipSync(files({ author: 'Person @ Home' }, { 'LICENSE.txt': new Uint8Array(OWN_LIMITS.licenceText).fill(65) }))))?.object);
});

test('a long hidden text without spaces is looked at in a moment', () => {
  const report = (text: string): ObjectReport => withOwnRules({ problems: [], notes: [], object: record, files: new Map([['model.glb', makeGlb([{ corners: block(1, 1, 1) }], [], { extras: { text } })]]) } as unknown as ObjectReport);
  const started = performance.now();
  assert.deepEqual(report('a'.repeat(100_000)).notes, []);
  assert.deepEqual(report('a.'.repeat(100_000)).notes, []);
  assert.match(report(`${'a'.repeat(100_000)}@example.test`).notes.map(({ problem }) => problem).join(), /e-mail address/);
  assert.ok(performance.now() - started < 1000);
});

test('hidden texts and photo data in a model give a note', () => {
  const png = encodePng({ width: 1, height: 1, data: Uint8Array.of(1, 2, 3, 255) });
  const report = (glb: Uint8Array): ObjectReport => withOwnRules({ problems: [], notes: [], object: record, files: new Map([['model.glb', glb]]) } as unknown as ObjectReport);
  const notes = (extra: object, bytes: Uint8Array = png): string[] => report(makeGlb([{ corners: block(1, 1, 1) }], [{ bytes, mimeType: 'image/png' }], extra)).notes.map(({ problem }) => problem);
  assert.deepEqual(notes({}), []);
  assert.deepEqual(notes({ asset: { version: '2.0', generator: 'A program 1.0' } }), []);
  assert.match(notes({ asset: { version: '2.0', copyright: 'Person One' } }).join(), /names its author/);
  assert.match(notes({ extras: { by: { mail: 'person-1@example.test' } } }).join(), /e-mail address/);
  for (const folder of ['C:\\Users\\person\\bench.blend', '/home/person/bench.blend', '//Users/person/bench.blend']) assert.match(notes({ extras: { from: folder } }).join(), /name of a folder/, folder);
  for (const mark of ['eXIf', 'Exif\0\0', 'XML:com.adobe.xmp']) assert.match(notes({}, Buffer.concat([png, Buffer.from(mark, 'latin1')])).join(), /data of a photo/, mark);
});
