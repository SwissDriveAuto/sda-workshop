import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileKey } from 'your-map-your-rules/tools/publish-format';
import { checkChoice } from '../../src/object-list.ts';
import { OBJECTS_FOLDER } from './check.ts';
import { readObjects } from './index.ts';
import { run } from './main.ts';
import { folderSource, webSource } from './release-source.ts';
import { compareReleases, downloadRelease, listReleases, writeRelease } from './release.ts';

const root = await mkdtemp(path.join(tmpdir(), 'ymyr-release-'));
after(() => rm(root, { recursive: true, force: true }));
let folders = 0;
const newFolder = (): string => path.join(root, String(folders++));

const bench = path.join(OBJECTS_FOLDER, 'park-bench');
const json = JSON.parse(await readFile(path.join(bench, 'object.json'), 'utf8'));
const PLACE = { map: 'lv95', at: [2600000, 1200000], heading: 90 };
/** Invented objects: benches, one that stands somewhere, one under a licence that needs its text. */
const OBJECTS: Record<string, object> = {
  'a-bench': {},
  'b-tower': { kind: 'landmark', real: true, place: PLACE, collision: 'none' },
  'c-fountain': { kind: 'fountain', author: 'Person \u202eOne', licence: 'MIT', sources: [{ use: 'model', title: 'Old fountain', author: 'Person Two', url: 'https://example.test/fountain', licence: 'MIT' }, { use: 'measure', title: 'My photos', author: { not: 'text' } }] },
};

async function objects(wanted: Record<string, object> = OBJECTS): Promise<string> {
  const folder = newFolder();
  for (const [id, fields] of Object.entries(wanted)) {
    await cp(bench, path.join(folder, id), { recursive: true });
    await writeFile(path.join(folder, id, 'object.json'), JSON.stringify({ ...json, id, ...fields }));
    if ('licence' in fields) await writeFile(path.join(folder, id, 'LICENSE.txt'), 'MIT License. Copyright Person Two');
  }
  return folder;
}
const release = async (to: string, wanted?: Record<string, object>) => writeRelease(to, await readObjects(await objects(wanted)));

async function allFiles(folder: string): Promise<Map<string, string>> {
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  return new Map(await Promise.all(files.sort().map(async (f) => [path.relative(folder, f), (await readFile(f)).toString('hex')] as const)));
}
const readJson = async (folder: string, key: string) => JSON.parse(await readFile(path.join(folder, key), 'utf8'));
const hash = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Replaces the newest index by a changed one, with its right hash: a release of somebody who means harm. */
async function forge(folder: string, change: (index: any) => void): Promise<void> {
  const list = await readJson(folder, 'releases.json');
  const last = list.releases.at(-1);
  const index = await readJson(folder, `releases/${last.id}.json`);
  change(index);
  const text = JSON.stringify(index);
  last.id = hash(text);
  await writeFile(path.join(folder, 'releases', `${last.id}.json`), text);
  await writeFile(path.join(folder, 'releases.json'), JSON.stringify(list));
}
/** Nothing of a refused release may be named by the folder. */
async function refused(from: string, reason: RegExp): Promise<void> {
  const to = newFolder();
  await assert.rejects(downloadRelease(folderSource(from), to), reason);
  assert.deepEqual(await listReleases(folderSource(to)), []);
}

test('the same objects give the same bytes, whatever the order and the look of their object.json', async () => {
  const [one, two] = [newFolder(), newFolder()];
  await release(one);
  const turned = await objects(Object.fromEntries(Object.entries(OBJECTS).reverse()));
  for (const id of Object.keys(OBJECTS)) {
    const file = path.join(turned, id, 'object.json');
    await writeFile(file, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(await readFile(file, 'utf8'))).reverse()), null, 4));
  }
  await writeRelease(two, (await readObjects(turned)).reverse());
  assert.deepEqual(await allFiles(one), await allFiles(two));
  // and once more into the same folder: nothing new
  const again = await release(one);
  assert.deepEqual([again.added, again.files], [false, 0]);
  assert.deepEqual(await allFiles(one), await allFiles(two));
});

test('places and credits are files of their own', async () => {
  const folder = newFolder();
  const { id } = await release(folder);
  const index = await readJson(folder, `releases/${id}.json`);
  assert.doesNotMatch(JSON.stringify(index), /2600000|"place"|source\//);
  assert.deepEqual(index.objects.map((o: { id: string }) => o.id), Object.keys(OBJECTS));
  const places = await readJson(folder, fileKey(index.places.sha256, 'places.json'));
  assert.equal(places.licence, 'ODbL-1.0');
  assert.deepEqual(places.places, [{ id: 'b-tower', country: 'ch', place: PLACE }]);
  const credits = await readFile(path.join(folder, fileKey(index.credits.sha256, 'credits.txt')), 'utf8');
  assert.match(credits, /\(c-fountain\)\n {2}Author: Person One\n {2}Licence: MIT .*\n {2}Text of the licence: files\/.*\.txt\n {2}Made from: Old fountain, Person Two, MIT .*, https:\/\/example\.test\/fountain\n {2}Measured with: My photos\n/);
  assert.match(credits, /Where the objects stand: .*ODbL/);
});

test('a new release says what is new, changed and removed, and the old one stays', async () => {
  const [from, to] = [newFolder(), newFolder()];
  const first = await release(from);
  await downloadRelease(folderSource(from), to);
  const { 'a-bench': _, ...rest } = OBJECTS;
  const second = await release(from, { ...rest, 'b-tower': { ...OBJECTS['b-tower'], place: { ...PLACE, heading: 91 } }, 'd-bench': {} });
  const changes = { new: ['d-bench'], changed: ['b-tower'], removed: ['a-bench'] };
  assert.deepEqual(second.changes, changes);
  assert.deepEqual((await listReleases(folderSource(from))).map((r) => r.id), [first.id, second.id]);
  assert.deepEqual(await compareReleases(folderSource(from)), { before: first.id, after: second.id, changes });
  assert.deepEqual((await compareReleases(folderSource(from), second.id.slice(0, 8), first.id)).changes, { new: ['a-bench'], changed: ['b-tower'], removed: ['d-bench'] });
  // the download: the models are there already, so only the places, the credits and the index are written
  const update = await downloadRelease(folderSource(from), to);
  assert.deepEqual([update.changes, update.files], [changes, 3]);
  assert.deepEqual(await allFiles(to), await allFiles(from));
  // back to the old one
  assert.equal((await downloadRelease(folderSource(from), to, { release: first.id })).id, first.id);
  assert.equal((await listReleases(folderSource(to))).at(-1)?.id, first.id);
});

test('a choice is a release of its own, with its own credits', async () => {
  const from = newFolder();
  await release(from);
  const chosen = async (fields: object) => {
    const to = newFolder();
    const saved = await downloadRelease(folderSource(from), to, { choice: checkChoice(fields) });
    const index = await readJson(to, `releases/${saved.id}.json`);
    const credits = await readFile(path.join(to, fileKey(index.credits.sha256, 'credits.txt')), 'utf8');
    return { ids: index.objects.map((o: { id: string }) => o.id), places: 'places' in index, credits, unknown: saved.unknown };
  };
  const swiss = await chosen({ countries: ['ch'] });
  assert.deepEqual([swiss.ids, swiss.places], [['b-tower'], true]);
  assert.doesNotMatch(swiss.credits, /a-bench|c-fountain/);
  const mixed = await chosen({ kinds: ['bench'], objects: ['c-fountain', 'gone'] });
  assert.deepEqual([mixed.ids, mixed.places, mixed.unknown], [['a-bench', 'c-fountain'], false, ['gone']]);
  await assert.rejects(chosen({ countries: ['it'] }), /no object of the release is in your choice/);
});

test('a wrong hash, a missing and a broken file are refused', async () => {
  const from = newFolder();
  const { id } = await release(from, { 'a-bench': {} });
  const model = path.join(from, fileKey((await readJson(from, `releases/${id}.json`)).objects[0].files['model.glb'].sha256, 'model.glb'));
  const good = await readFile(model);
  const bad = Buffer.from(good);
  bad[bad.length - 1]! ^= 1;
  await writeFile(model, bad);
  await refused(from, /model\.glb of a-bench is not the file that the release names: wrong size or hash/);
  await writeFile(model, Buffer.concat([good, bad]));
  await refused(from, /larger than/);
  await rm(model);
  await refused(from, /model\.glb of a-bench is missing/);
  await writeFile(model, good);
  await writeFile(path.join(from, 'releases', `${id}.json`), '{}');
  await refused(from, /another hash than its name/);

  // a damaged file in the own folder is fetched again
  const [source, to] = [newFolder(), newFolder()];
  await release(source, { 'a-bench': {} });
  await downloadRelease(folderSource(source), to);
  const own = path.join(to, path.relative(from, model));
  await writeFile(own, bad);
  assert.equal((await downloadRelease(folderSource(source), to)).files, 1);
  assert.deepEqual(await readFile(own), good);
});

test('an index with right hashes and bad contents is refused', async () => {
  const cases: [(index: any) => void, RegExp][] = [
    [(i) => (i.objects[0].id = '../../x'), /"id" is not an id/],
    [(i) => (i.objects[0].files['../x.glb'] = i.objects[0].files['model.glb']), /only model\.glb and LICENSE\.txt/],
    [(i) => (i.objects[0].files['model.glb'].sha256 = '../../../x'), /"sha256" is not a SHA-256/],
    [(i) => (i.objects[0].files['model.glb'].size = 1e12), /"size" is not a number of bytes/],
    [(i) => i.objects.push(i.objects[0]), /in it twice/],
    [(i) => (i.objects[0].place = PLACE), /do not belong into the index/],
    [(i) => (i.version = 2), /newer workshop/],
    [(i) => (i.objects = {}), /"objects" is not a list/],
    // these are for the standard
    [(i) => (i.objects[0].licence = 'none'), /a-bench does not pass the check of the object standard: .*licence/],
    [(i) => (i.objects[0].name = 'two\nlines'), /does not pass the check/],
    [(i) => (i.objects[0].size.width = 40), /does not pass the check/],
    [(i) => delete i.objects[0].sources, /does not pass the check/],
  ];
  for (const [change, reason] of cases) {
    const from = newFolder();
    await release(from, { 'a-bench': {} });
    await forge(from, change);
    await refused(from, reason);
  }
});

test('bad places and a bad list of releases are refused', async () => {
  const from = newFolder();
  await release(from);
  const placesOf = async (text: string) =>
    forge(from, (index) => {
      index.places = { sha256: hash(text), size: Buffer.byteLength(text) };
    });
  const place = async (places: object[]) => {
    const text = JSON.stringify({ format: 'ymyr-object-places', version: 1, places });
    const file = path.join(from, fileKey(hash(text), 'places.json'));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
    await placesOf(text);
  };
  await place([{ id: 'nobody', place: PLACE }]);
  await refused(from, /no object "nobody"/);
  await place([{ id: 'b-tower', country: '<b>', place: PLACE }]);
  await refused(from, /not a country/);
  await place([{ id: 'b-tower', place: { ...PLACE, at: [1, 2] } }]);
  await refused(from, /b-tower does not pass the check/);

  const list = path.join(from, 'releases.json');
  await writeFile(list, JSON.stringify({ format: 'ymyr-object-releases', version: 1, releases: [{ id: '../x', changes: {} }] }));
  await assert.rejects(downloadRelease(folderSource(from), newFolder()), /release 1: "id" is not a SHA-256/);
  await writeFile(list, '<html>');
  await assert.rejects(downloadRelease(folderSource(from), newFolder()), /releases\.json is not valid: it is not JSON/);
  await assert.rejects(downloadRelease(folderSource(newFolder()), newFolder()), /there is no release in/);
});

test('from an address only the changed files are fetched', async () => {
  const [from, to] = [newFolder(), newFolder()];
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    const body = await readFile(path.join(from, new URL(url).pathname.replace('/objects/', ''))).catch(() => undefined);
    return new Response(body ?? null, { status: body ? 200 : 404 });
  }) as unknown as typeof fetch;
  const source = webSource('https://example.test/objects', fetcher);
  await assert.rejects(downloadRelease(source, to), /there is no release/);
  await release(from, { 'a-bench': {} });
  asked.length = 0;
  await downloadRelease(source, to);
  assert.equal(asked.length, 4);
  assert.ok(asked.every((url) => url.startsWith('https://example.test/objects/')));
  asked.length = 0;
  await release(from, { 'a-bench': {}, 'b-tower': OBJECTS['b-tower']! });
  await downloadRelease(source, to);
  assert.ok(asked.every((url) => !url.endsWith('.glb')));
  assert.deepEqual(await allFiles(to), await allFiles(from));
});

test('an address must be plain, and a redirect or an error is not followed', async () => {
  for (const address of ['http://example.test/', 'ftp://example.test/', 'https://name:word@example.test/', 'https://example.test/?key=1']) assert.throws(() => webSource(address), /address of a release/);
  assert.equal(webSource('http://localhost:8000').name, 'http://localhost:8000/');
  const answer = (response: () => Response, limit = 10) => webSource('https://example.test/', (async () => response()) as unknown as typeof fetch).read('releases.json', limit);
  await assert.rejects(answer(() => new Response(null, { status: 302, headers: { location: 'https://other.test/' } })), /leads to another address/);
  await assert.rejects(answer(() => new Response('', { status: 500 })), /answered 500/);
  await assert.rejects(answer(() => new Response('x'.repeat(11))), /releases\.json is larger than/);
  await assert.rejects(answer(() => { throw new TypeError('fetch failed'); }), /cannot be reached: fetch failed/);
});

test('the commands', async () => {
  const [from, to, list] = [newFolder(), newFolder(), path.join(root, 'list.json')];
  const lines: string[] = [];
  const command = async (...args: string[]): Promise<[number, string]> => {
    lines.length = 0;
    return [await run(args, (line) => lines.push(line)), lines.join('\n')];
  };
  const [made, text] = await command('release', from, '--root', await objects());
  assert.equal(made, 0);
  assert.match(text, /^Release [0-9a-f]{64}\n.*3 object\(s\)[\s\S]*new: a-bench, b-tower, c-fountain/);
  await writeFile(list, JSON.stringify({ format: 'ymyr-object-list', version: 1, objects: ['a-bench', 'gone'] }));
  const [got, note] = await command('download', from, to, '--list', list);
  assert.equal(got, 0);
  assert.match(note, /1 object\(s\)[\s\S]*not in this release: gone/);
  assert.equal((await command('download', from, to, '--country', 'ch', '--kind', 'bench'))[0], 0);
  assert.match((await command('compare', to))[1], /new: b-tower/);
  assert.match((await command('download', from, to, '--list', list, '--kind', 'bench'))[1], /^Error: .*not both/);
  await writeFile(list, '[]');
  assert.deepEqual(await command('download', from, to, '--list', list), [1, 'Error: the list file is not valid: it is not a list of fields']);
  assert.match((await command('release', from, '--root', newFolder()))[1], /^Error: there is no object/);
  assert.equal((await command('download', from))[0], 1);
});
