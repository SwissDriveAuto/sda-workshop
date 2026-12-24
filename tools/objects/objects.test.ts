import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { changedEntries, checkEntries, checkEntry, entries, OBJECTS_FOLDER, SIZE_NOTE, sizeNote } from './check.ts';
import { checkZip } from 'your-map-your-rules/tools/object-check';
import { readObjects, siteFiles, zipOf } from './index.ts';
import { run } from './main.ts';
import { LIMITS, parseResult, passed } from './result.ts';

const root = await mkdtemp(path.join(tmpdir(), 'workshop-objects-'));
after(() => rm(root, { recursive: true, force: true }));

let folders = 0;
const bench = path.join(OBJECTS_FOLDER, 'park-bench');
const json = JSON.parse(await readFile(path.join(bench, 'object.json'), 'utf8'));

/** A new objects folder with a copy of the park bench under each name, each with its own id. */
async function objects(...names: string[]): Promise<string> {
  const folder = path.join(root, String(folders++));
  await mkdir(folder);
  for (const name of names) await add(folder, name);
  return folder;
}
async function add(folder: string, name: string, fields: object = {}): Promise<void> {
  await cp(bench, path.join(folder, name), { recursive: true });
  await writeFile(path.join(folder, name, 'object.json'), JSON.stringify({ ...json, id: name, ...fields }));
}

const problemsOf = async (folder: string, name: string): Promise<string> =>
  (await checkEntry(folder, name)).problems.map((p) => `${p.where}: ${p.problem}. ${p.fix}`).join('\n');

test('the objects of the repository pass', async () => {
  const names = await entries(OBJECTS_FOLDER);
  assert.ok(names.includes('park-bench'));
  assert.deepEqual((await checkEntries(OBJECTS_FOLDER, names)).objects.flatMap((o) => o.problems), []);
});

test('a broken object fails and says how to correct it', async () => {
  const folder = await objects();
  await add(folder, 'bench-a', { licence: 'CC-BY-NC-4.0' });
  assert.match(await problemsOf(folder, 'bench-a'), /licence.*not a licence that fits.*For your own work use CC0-1\.0/s);
});

test('the folder must have the name of the id', async () => {
  const folder = await objects();
  await add(folder, 'bench-a', { id: 'bench-b' });
  assert.match(await problemsOf(folder, 'bench-a'), /the folder has the name "bench-a" and the object the id "bench-b"/);
});

test('only folders of objects are in objects/', async () => {
  const folder = await objects('bench-a');
  await writeFile(path.join(folder, 'index.json'), '{}');
  assert.match(await problemsOf(folder, 'index.json'), /only the folders of objects/);
  await writeFile(path.join(folder, 'bench-a', 'notes.txt'), 'x');
  assert.match(await problemsOf(folder, 'bench-a'), /notes\.txt: this file does not belong to an object/);
  assert.match(await problemsOf(folder, '../0'), /no such folder/);
  assert.match(await problemsOf(folder, 'missing'), /no such folder/);
});

test('no link is followed', async () => {
  const folder = await objects('bench-a');
  await symlink(path.join(folder, 'bench-a'), path.join(folder, 'linked'));
  assert.match(await problemsOf(folder, 'linked'), /it is a link/);
  await rm(path.join(folder, 'bench-a', 'model.glb'));
  await symlink(path.join(bench, 'model.glb'), path.join(folder, 'bench-a', 'model.glb'));
  assert.match(await problemsOf(folder, 'bench-a'), /model\.glb is a link/);
  const linked = path.join(root, 'linked-objects');
  await symlink(folder, linked);
  await assert.rejects(entries(linked), /a link is not allowed/);
});

test('too large and too many are refused before the files are read', async () => {
  const folder = await objects('bench-a', 'bench-b');
  // sparse: only the size is large
  await writeFile(path.join(folder, 'bench-a', 'source', 'large.bin'), '');
  await truncate(path.join(folder, 'bench-a', 'source', 'large.bin'), 5 * 1024 ** 3);
  assert.match(await problemsOf(folder, 'bench-a'), /larger than 30 MB/);
  for (let i = 0; i < 200; i++) await writeFile(path.join(folder, 'bench-b', 'source', `${i}.txt`), '');
  assert.match(await problemsOf(folder, 'bench-b'), /more than 200 files/);
  const result = await checkEntries(folder, Array.from({ length: LIMITS.objects + 3 }, () => 'missing'));
  assert.equal(result.objects.length, LIMITS.objects);
  assert.equal(result.more, 3);
  assert.equal(passed(result), false);
});

test('only new and changed entries are checked', async () => {
  const base = await objects('bench-a', 'bench-b', 'bench-c');
  const head = path.join(root, 'head');
  await cp(base, head, { recursive: true });
  await add(head, 'bench-new');
  await writeFile(path.join(head, 'bench-b', 'source', 'make.py'), 'changed');
  await rm(path.join(head, 'bench-c'), { recursive: true });
  await writeFile(path.join(head, 'stray'), '');
  assert.deepEqual(await changedEntries(base, head), ['bench-b', 'bench-new', 'stray']);
  assert.deepEqual(await changedEntries(base, base), []);
  await rename(path.join(head, 'bench-a', 'model.glb'), path.join(head, 'bench-a', 'other.glb'));
  assert.ok((await changedEntries(base, head)).includes('bench-a'));
});

test('the command writes a result that the comment workflow reads, and fails on problems', async () => {
  const folder = await objects('bench-a');
  const file = path.join(root, 'result.json');
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  assert.equal(await run(['check', '--root', folder, '--result', file], log), 0);
  assert.ok(lines.includes('OK: bench-a'));
  await add(folder, 'bench-b', { id: '##[error]\nx' });
  lines.length = 0;
  assert.equal(await run(['check', '--root', folder, '--result', file], log), 1);
  assert.doesNotMatch(lines.join('\n'), /##\[|^\s*::/m);
  assert.equal(passed(parseResult(await readFile(file, 'utf8'))), false);
  assert.equal(await run(['check', 'bench-a', '--root', folder], log), 0);
  assert.equal(await run(['nothing'], log), 1);
});

test('the index is sorted by id and complete', async () => {
  const folder = await objects('z-bench', 'a-bench');
  await add(folder, 'm-bench', { real: true, place: { map: 'lv95', at: [2600000, 1200000], heading: 90 } });
  const { files: out, pages } = await siteFiles(await readObjects(folder));
  const index = JSON.parse(out.get('objects/index.json') as string);
  assert.equal(index.format, 'ymyr-object-index');
  assert.equal(index.version, 1);
  assert.deepEqual(index.objects.map((o: { id: string }) => o.id), ['a-bench', 'm-bench', 'z-bench']);
  const [first, placed] = index.objects;
  const model = out.get('objects/a-bench/model.glb') as Uint8Array;
  assert.deepEqual(Object.keys(first), ['id', 'kind', 'name', 'size', 'author', 'licence', 'sources', 'real', 'files', 'sha256']);
  assert.equal(first.files['model.glb'], model.byteLength);
  assert.equal(first.sha256, createHash('sha256').update(model).digest('hex'));
  assert.deepEqual(placed.place.at, [2600000, 1200000]);
  assert.deepEqual([...out.keys()].filter((name) => name.startsWith('objects/a-bench/')), ['object.json', 'model.glb', 'picture.png', 'size.png', 'a-bench.zip'].map((name) => `objects/a-bench/${name}`));
  assert.equal(out.size, 1 + 3 * 5);
  assert.deepEqual(pages.map((page) => page.object.id), ['a-bench', 'm-bench', 'z-bench']);
  assert.equal(pages[0]?.zipBytes, (out.get('objects/a-bench/a-bench.zip') as Uint8Array).byteLength);
});

test('the zip has everything of the folder, passes the check and is always the same', async () => {
  const [checked] = await readObjects(OBJECTS_FOLDER, ['park-bench']);
  const zip = zipOf(checked!);
  const report = checkZip(zip);
  assert.deepEqual([report.problems, report.notes], [[], []]);
  assert.deepEqual([...report.files!.keys()].sort(), ['model.glb', 'object.json', 'source/make.py']);
  for (const [name, bytes] of report.files!) assert.deepEqual(Buffer.from(bytes), await readFile(path.join(bench, name)));
  assert.deepEqual(zipOf(checked!), zip);
});

test('the build stops at a folder that fails the check', async () => {
  const folder = await objects('bench-a');
  await writeFile(path.join(folder, 'stray.txt'), '');
  await assert.rejects(readObjects(folder), /stray\.txt: .*only the folders of objects/);
});

test('from 400 MB on there is a note about the size', () => {
  assert.equal(sizeNote(SIZE_NOTE - 1), undefined);
  assert.match(sizeNote(SIZE_NOTE) ?? '', /objects\/ has 400 MB.*500 MB/);
});
