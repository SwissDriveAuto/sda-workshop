import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkZip, KINDS, LICENCES, OBJECT_FIELDS, SOURCE_USES } from 'your-map-your-rules/tools/object-check';
import { OFFERED_KINDS } from '../src/kinds.ts';
import { renderGuide } from '../src/guide.ts';

const guide = renderGuide();
const folder = mkdtempSync(path.join(tmpdir(), 'workshop-guide-'));
after(() => rmSync(folder, { recursive: true, force: true }));

// a computer without Python can work on the site; GitHub must always run the example
const python = spawnSync('python3', ['--version']).status === 0;
const skip = !python && !process.env.CI && 'python3 is not installed';

test('the example of the guide makes a zip that passes the check', { skip }, () => {
  const script = /```python\n([\s\S]*?)\n```/.exec(guide)?.[1];
  assert.ok(script);
  writeFileSync(path.join(folder, 'make.py'), script);
  const run = spawnSync('python3', ['make.py'], { cwd: folder, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /ready: park-bench\.zip/);

  const { problems, notes, object, files } = checkZip(readFileSync(path.join(folder, 'park-bench.zip')));
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, []);
  assert.equal(object?.id, 'park-bench');
  assert.deepEqual([...(files?.keys() ?? [])].sort(), ['model.glb', 'object.json', 'source/make.py']);
});

// The first object of the workshop is the example, as the script makes it. After a change of the script or of the
// standard, make it again: run the script of the guide and unpack its zip into objects/.
test('objects/park-bench is what the example of the guide makes', { skip }, () => {
  const { files } = checkZip(readFileSync(path.join(folder, 'park-bench.zip')));
  const stored = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
  const names = readdirSync(stored, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  assert.equal(names.length, files?.size);
  for (const [name, bytes] of files ?? []) assert.ok(readFileSync(path.join(stored, name)).equals(bytes), name);
});

test('the guide has every kind with its limits, every licence and every field of the standard', () => {
  for (const [kind, { triangles, materials, images, imageSide, bytes }] of OFFERED_KINDS.map((kind) => [kind, KINDS[kind]] as const)) {
    const row = guide.split('\n').find((line) => line.startsWith(`| \`${kind}\` |`));
    assert.ok(row?.includes(`| ${triangles} | ${materials} | ${images} | ${imageSide} px |`), kind);
    assert.ok(guide.includes(`"${kind}": (${triangles}, ${materials}, ${bytes}),`), kind);
  }
  for (const id of Object.keys(LICENCES)) assert.ok(guide.includes(`| \`${id}\` `), id);
  assert.doesNotMatch(guide, /vehicle/, 'it stands nowhere: not for the workshop');
  for (const word of [...OBJECT_FIELDS.filter((field) => field !== 'vehicle'), ...SOURCE_USES]) assert.ok(guide.includes(`\`${word}\``), word);
});

test('the guide has no open slot, and only characters that survive every copy', () => {
  assert.doesNotMatch(guide, /\{\{|\}\}(?!,)/);
  assert.match(guide, /^[\n\x20-\x7e]*$/);
});
