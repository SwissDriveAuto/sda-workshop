import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkZip, KINDS, LICENCES, OBJECT_FIELDS, SOURCE_USES } from 'your-map-your-rules/tools/object-check';
import { renderGuide } from '../src/guide.ts';

const guide = renderGuide();
const folder = mkdtempSync(path.join(tmpdir(), 'ymyr-guide-'));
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

test('the guide has every kind with its limits, every licence and every field of the standard', () => {
  for (const [kind, { triangles, materials, images, imageSide, bytes }] of Object.entries(KINDS)) {
    const row = guide.split('\n').find((line) => line.startsWith(`| \`${kind}\` |`));
    assert.ok(row?.includes(`| ${triangles} | ${materials} | ${images} | ${imageSide} px |`), kind);
    assert.ok(guide.includes(`"${kind}": (${triangles}, ${materials}, ${bytes}),`), kind);
  }
  for (const id of Object.keys(LICENCES)) assert.ok(guide.includes(`| \`${id}\` |`), id);
  for (const word of [...OBJECT_FIELDS, ...SOURCE_USES]) assert.ok(guide.includes(`\`${word}\``), word);
});

test('the guide has no open slot, and only characters that survive every copy', () => {
  assert.doesNotMatch(guide, /\{\{|\}\}(?!,)/);
  assert.match(guide, /^[\n\x20-\x7e]*$/);
});
