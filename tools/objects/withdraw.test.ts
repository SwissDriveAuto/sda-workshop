import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkChoice } from '../../src/object-list.ts';
import { run } from './main.ts';
import { mergeWithdrawn, modelKey, parseWithdrawn, withdrawnBytes, WITHDRAWN_REASONS } from './release-format.ts';
import { folderSource, webSource } from './release-source.ts';
import { folderToChange, storageToChange, type ReleaseStore } from './release-store.ts';
import { compareReleases, downloadRelease, listReleases } from './release.ts';
import { allFiles, hash, newFolder, OBJECTS, readJson, release } from './test-release.ts';
import { planWithdrawal, withdraw } from './withdraw.ts';
import { applyWithdrawn, listWithdrawn } from './withdrawn.ts';

const REASON = WITHDRAWN_REASONS[0];
const DATE = '2026-01-31';
const exists = (file: string): Promise<boolean> => stat(file).then(() => true, () => false);
/** The hash of the model of an object in a release (default: the newest). */
async function modelOf(folder: string, id: string, releaseId?: string): Promise<string> {
  const index = await readJson(folder, `releases/${releaseId ?? (await readJson(folder, 'releases.json')).releases.at(-1).id}.json`);
  return index.objects.find((o: { id: string }) => o.id === id).files['model.glb'].sha256;
}
async function takeOut(store: ReleaseStore, id: string, { file, date = DATE, lines = [] }: { file?: string; date?: string; lines?: string[] } = {}): Promise<string[]> {
  await withdraw(store, await planWithdrawal(store, id, file), REASON, (line) => lines.push(line), date);
  return lines;
}
async function command(...args: string[]): Promise<[number, string]> {
  const lines: string[] = [];
  return [await run(args, (line) => lines.push(line)), lines.join('\n')];
}
/** Two releases: "a-bench" changes its model, "b-bench" keeps the first model of it, "c-fountain" stays the same in both. */
async function twoReleases(): Promise<{ folder: string; first: string; second: string; old: string; now: string; fountain: string }> {
  const folder = newFolder();
  const rest = { 'b-bench': { model: 'x' }, 'c-fountain': { ...OBJECTS['c-fountain'], model: 'f' } };
  const { id: first } = await release(folder, { 'a-bench': { model: 'x' }, ...rest });
  const { id: second } = await release(folder, { 'a-bench': { model: 'y' }, ...rest });
  return { folder, first, second, old: await modelOf(folder, 'a-bench', first), now: await modelOf(folder, 'a-bench'), fountain: await modelOf(folder, 'c-fountain') };
}
const entry = (sha256: string, objects: string[], more: object = {}) => ({ sha256, objects, date: DATE, reason: REASON, ...more });
const listText = (files: object[]): string => JSON.stringify({ format: 'ymyr-object-withdrawn', version: 1, files });

test('an object goes out of all releases, and only its models go', async () => {
  const { folder, old, now } = await twoReleases();
  const before = await allFiles(folder);
  await takeOut(folderToChange(folder), 'a-bench');
  const after = await allFiles(folder);
  const files = [entry(old, ['a-bench', 'b-bench']), entry(now, ['a-bench'])].sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
  assert.deepEqual(await readJson(folder, 'withdrawn.json'), { format: 'ymyr-object-withdrawn', version: 1, files });
  assert.equal((await readJson(folder, '.meta/withdrawn.json.json')).cacheControl, 'no-cache');
  // everything else is as it was: the lists of the releases, the indexes, the credits, the licence texts
  const gone = [old, now].flatMap((sha256) => [modelKey(sha256), `.meta/${modelKey(sha256)}.json`]);
  const kept = new Map([...before].filter(([file]) => !gone.includes(file)));
  after.delete('withdrawn.json');
  after.delete('.meta/withdrawn.json.json');
  assert.equal(kept.size, before.size - 4);
  assert.deepEqual(after, kept);
  assert.equal((await compareReleases(folderSource(folder))).changes.changed[0], 'a-bench');
});

test('without --yes nothing changes, and it says what would go', async () => {
  const { folder, first, second, old, now } = await twoReleases();
  const before = await allFiles(folder);
  const [code, text] = await command('withdraw', folder, 'a-bench');
  assert.equal(code, 0);
  for (const word of [modelKey(old), modelKey(now), `in 2 release(s): ${first.slice(0, 8)}, ${second.slice(0, 8)}`, `in 1 release(s): ${second.slice(0, 8)}`, 'also the model of: b-bench. They lose it too.', 'removed on request', 'Nothing was changed.']) assert.ok(text.includes(word), word);
  assert.deepEqual(await allFiles(folder), before);
});

test('again: nothing changes, also not the date and the reason', async () => {
  const { folder, now } = await twoReleases();
  assert.equal((await command('withdraw', folder, 'a-bench', '--file', now, '--reason', 'faulty file', '--yes'))[0], 0);
  const list = await listWithdrawn(folderSource(folder));
  assert.deepEqual(list.map(({ sha256, reason }) => [sha256, reason]), [[now, 'faulty file']]);
  const before = await allFiles(folder);
  assert.deepEqual(await takeOut(folderToChange(folder), 'a-bench', { file: now, date: '2027-01-01' }), []);
  assert.deepEqual(await allFiles(folder), before);
  const [code, text] = await command('withdraw', folder, 'a-bench', '--file', now);
  assert.equal(code, 0);
  assert.match(text, /already gone[\s\S]*on the list since .*: faulty file\. This stays\./);
  // the other version later: the entry of the first one stays as it is
  await takeOut(folderToChange(folder), 'a-bench', { date: '2027-01-01' });
  const both = await listWithdrawn(folderSource(folder));
  assert.equal(both.length, 2);
  assert.deepEqual(both.find(({ sha256 }) => sha256 === now), list[0]);
});

test('one version of two; the other object with the same model loses it too', async () => {
  const { folder, first, old, now, fountain } = await twoReleases();
  await takeOut(folderToChange(folder), 'a-bench', { file: old.slice(0, 8) });
  assert.deepEqual(await listWithdrawn(folderSource(folder)), [entry(old, ['a-bench', 'b-bench'])]);
  assert.deepEqual(await Promise.all([old, now, fountain].map((sha256) => exists(path.join(folder, modelKey(sha256))))), [false, true, true]);
  const to = newFolder();
  const newest = await downloadRelease(folderSource(folder), to);
  assert.deepEqual([newest.withdrawn, newest.objects], [['b-bench'], 2]);
  assert.deepEqual((await downloadRelease(folderSource(folder), newFolder(), { release: first })).withdrawn, ['a-bench', 'b-bench']);
});

test('what is not clear is refused before any change', async () => {
  const { folder, now } = await twoReleases();
  const before = await allFiles(folder);
  const cases: [string[], RegExp][] = [
    [[folder, 'nobody'], /no release in .* has an object "nobody"/],
    [[folder, '../../a-bench'], /not the id of an object/],
    [[folder, 'a-bench', '--file', now.slice(0, 7)], /at least the first 8 signs/],
    [[folder, 'a-bench', '--file', '../../../releases'], /at least the first 8 signs/],
    [[folder, 'a-bench', '--file', now.toUpperCase()], /at least the first 8 signs/],
    [[folder, 'a-bench', '--file', ''], /at least the first 8 signs/],
    [[folder, 'a-bench', '--file', '00000000'], /starts with 00000000/],
    [[folder, 'c-fountain', '--file', now], /no release has a model of "c-fountain"/],
    [[folder, 'a-bench', '--reason', 'asked by Person One'], /the reason is one of/],
    [[folder, 'a-bench', '--release', '12345678'], /no option --release/],
    [[newFolder(), 'a-bench'], /there is no release in/],
    [[folder], /^Usage/],
    [['--storage', folder, 'a-bench'], /^Usage/],
  ];
  for (const [args, reason] of cases) {
    const [code, text] = await command('withdraw', ...args, '--yes');
    assert.equal(code, 1, args.join(' '));
    assert.match(text.replace(/^Error: /, ''), reason);
  }
  assert.deepEqual(await allFiles(folder), before);
  // a start that two models have, in an index with invented hashes
  const store = folderToChange(newFolder());
  const index = await readJson(folder, `releases/${(await listReleases(folderSource(folder)))[0]!.id}.json`);
  const releases = [];
  for (const end of ['1', '2']) {
    index.objects[0].files['model.glb'].sha256 = '12345678'.padEnd(63, '0') + end;
    const text = new TextEncoder().encode(JSON.stringify(index));
    releases.push({ id: hash(text), changes: { new: [], changed: [], removed: [] } });
    await store.put(`releases/${hash(text)}.json`, text, { contentType: 'application/json' });
  }
  await store.put('releases.json', new TextEncoder().encode(JSON.stringify({ format: 'ymyr-object-releases', version: 1, releases })), { contentType: 'application/json' });
  await assert.rejects(planWithdrawal(store, 'a-bench', '12345678'), /more than one model/);
});

test('a release that cannot be read stops everything before the first change', async () => {
  for (const damage of [(file: string) => rm(file), (file: string) => writeFile(file, '{}')]) {
    const { folder, first } = await twoReleases();
    await damage(path.join(folder, 'releases', `${first}.json`));
    const before = await allFiles(folder);
    const [code, text] = await command('withdraw', folder, 'a-bench', '--yes');
    assert.equal(code, 1);
    assert.match(text, /the index of the release (is missing|has another hash)/);
    assert.deepEqual(await allFiles(folder), before);
  }
});

test('when the storage fails, the list comes first, and the next run finishes', async () => {
  const no = () => Promise.reject(new Error('no answer'));
  // (which call fails; what is on the list and still there after it)
  const cases: [string, (store: ReleaseStore) => Partial<ReleaseStore>, RegExp, number][] = [
    ['the list', () => ({ put: no }), /could not be written: no answer\. No file was deleted/, 2],
    ['the read back', (store) => ({ getBytes: async (key) => (key === 'withdrawn.json' ? new Uint8Array(1) : store.getBytes(key)) }), /reads back different\. No file was deleted/, 2],
    ['the first deletion', (store) => ({ remove: failOnce(store, 1) }), /1 withdrawn file\(s\) can still be there/, 1],
    ['the second deletion', (store) => ({ remove: failOnce(store, 2) }), /1 withdrawn file\(s\) can still be there/, 1],
    ['a deletion that does nothing', () => ({ remove: async () => {} }), /2 withdrawn file\(s\) can still be there/, 2],
  ];
  function failOnce(store: ReleaseStore, which: number) {
    let calls = 0;
    return (key: string) => (++calls === which ? no() : store.remove(key));
  }
  for (const [what, broken, reason, left] of cases) {
    const { folder, old, now } = await twoReleases();
    const store = folderToChange(folder);
    const lines: string[] = [];
    await assert.rejects(takeOut({ ...store, ...broken(store) }, 'a-bench', { lines }), reason, what);
    const there = async () => (await Promise.all([old, now].map((sha256) => exists(path.join(folder, modelKey(sha256)))))).filter(Boolean).length;
    assert.equal(await there(), left, what);
    if (what.includes('deletion')) {
      assert.equal(lines.filter((line) => line.startsWith('NOT deleted: files/')).length, left);
      assert.equal((await listWithdrawn(folderSource(folder))).length, 2);
      // what is left is shown, also from the withdrawal of another object
      assert.equal((await planWithdrawal(store, 'c-fountain')).leftovers.length, left);
      // and nobody takes it, although a file is still there
      assert.deepEqual((await downloadRelease(folderSource(folder), newFolder())).withdrawn, ['a-bench', 'b-bench']);
    }
    await takeOut(store, 'a-bench', { date: what.includes('deletion') ? '2027-01-01' : DATE });
    assert.equal(await there(), 0, what);
    assert.ok((await listWithdrawn(folderSource(folder))).every(({ date }) => date === DATE));
  }
});

test('a bad list is refused, never taken for an empty one', async () => {
  const good = entry('ab'.repeat(32), ['a-bench']);
  assert.deepEqual(parseWithdrawn(Buffer.from(listText([good]))), [good]);
  const cases: [string, RegExp][] = [
    ['', /not JSON/],
    ['{}', /not "ymyr-object-withdrawn" version 1/],
    [listText([good]).replace('"version":1', '"version":2'), /newer workshop/],
    [JSON.stringify({ format: 'ymyr-object-withdrawn', version: 1 }), /"files" is not a list/],
    [listText([entry('../../x', ['a-bench'])]), /not a SHA-256/],
    [listText([good, good]), /in it twice/],
    [listText([entry(good.sha256, [])]), /"objects" is empty/],
    [listText([entry(good.sha256, ['../x'])]), /not an id/],
    [listText([{ ...good, date: '2026-02-31' }]), /not a date/],
    [listText([{ ...good, date: '31.1.2026' }]), /not a date/],
    ...['', 'x'.repeat(201), 'two\nlines', 7, undefined].map((reason): [string, RegExp] => [listText([{ ...good, reason }]), /"reason" is not a text of one line/]),
    [listText(Array.from({ length: 10_001 }, () => good)), /at most 10000/],
  ];
  for (const [text, reason] of cases) assert.throws(() => parseWithdrawn(Buffer.from(text)), reason);
  // a reason of a newer version is read and kept as it is
  const newer = { ...good, reason: 'a reason of <b>later</b>' };
  assert.deepEqual(parseWithdrawn(withdrawnBytes(parseWithdrawn(Buffer.from(listText([newer]))))), [newer]);

  const { folder } = await twoReleases();
  const to = newFolder();
  await downloadRelease(folderSource(folder), to);
  await writeFile(path.join(folder, 'withdrawn.json'), '<html>');
  const before = [await allFiles(folder), await allFiles(to)];
  for (const args of [['withdraw', folder, 'a-bench', '--yes'], ['release', folder], ['download', folder, to], ['download', folder, newFolder()]]) {
    const [code, text] = await command(...args);
    assert.deepEqual([code, text], [1, 'Error: withdrawn.json is not valid: it is not JSON'], args[0]);
  }
  assert.deepEqual([await allFiles(folder), await allFiles(to)], before);
  // only "there is no such file" means that nothing is withdrawn
  const answers = (status: number) => webSource('https://example.test/', (async () => new Response('', { status })) as unknown as typeof fetch);
  assert.deepEqual(await listWithdrawn(answers(404)), []);
  for (const status of [403, 500]) await assert.rejects(downloadRelease(answers(status), newFolder()), new RegExp(`withdrawn\\.json answered ${status}`));
  await assert.rejects(listWithdrawn(folderSource('x', { head: async () => ({ size: 1 }), getBytes: async () => undefined })), /cannot be read/);
});

test('two lists together only get longer', () => {
  const [a, b] = ['aa'.repeat(32), 'bb'.repeat(32)];
  const own = [entry(b, ['z-bench'], { reason: 'faulty file' })];
  assert.deepEqual(mergeWithdrawn(own, [entry(b, ['a-bench'], { date: '2027-01-01' }), entry(a, ['c-bench'])]), [entry(a, ['c-bench']), entry(b, ['a-bench', 'z-bench'], { reason: 'faulty file' })]);
  assert.deepEqual(mergeWithdrawn(own, []), own);
});

test('a new release with a withdrawn model is refused and writes nothing', async () => {
  const { folder } = await twoReleases();
  await takeOut(folderToChange(folder), 'a-bench');
  const before = await allFiles(folder);
  // (also under another id)
  await assert.rejects(release(folder, { 'c-fountain': { model: 'f' }, 'd-bench': { model: 'x' }, 'e-bench': { model: 'y' } }), /the model of d-bench, e-bench is withdrawn/);
  assert.deepEqual(await allFiles(folder), before);
  assert.equal((await release(folder, { 'a-bench': { model: 'z' } })).added, true);
});

test('a download leaves out what is withdrawn, and takes it out of the folder', async () => {
  const { folder, first, second, old, now } = await twoReleases();
  const [has, own] = [newFolder(), newFolder()];
  for (const to of [has, own]) for (const id of [first, second]) await downloadRelease(folderSource(folder), to, { release: id });
  // this folder has a list of its own, with another object
  await takeOut(folderToChange(own), 'c-fountain', { date: '2025-01-01' });
  const fountains = await listWithdrawn(folderSource(own));
  await takeOut(folderToChange(folder), 'a-bench');

  const lines: string[] = [];
  const saved = await downloadRelease(folderSource(folder), has, { tell: (line) => lines.push(line) });
  assert.deepEqual([saved.withdrawn, saved.objects, saved.files], [['a-bench', 'b-bench'], 1, 2]);
  assert.notEqual(saved.id, second);
  assert.equal(lines.filter((line) => line.startsWith('Deleted, because it is withdrawn')).length, 2);
  assert.deepEqual(await readJson(has, 'withdrawn.json'), await readJson(folder, 'withdrawn.json'));
  for (const sha256 of [old, now]) assert.equal(await exists(path.join(has, modelKey(sha256))), false);
  const index = await readJson(has, `releases/${saved.id}.json`);
  assert.deepEqual(index.objects.map((o: { id: string }) => o.id), ['c-fountain']);
  assert.deepEqual((await compareReleases(folderSource(has))).changes.removed, ['a-bench', 'b-bench']);

  // with the whole id, into a new folder and by the command
  const [code, text] = await command('download', folder, newFolder(), '--release', first);
  assert.equal(code, 0);
  assert.match(text, /1 object\(s\)[\s\S]*Note: withdrawn by the workshop, so left out: a-bench, b-bench/);

  // nothing is left: the folder still gives up the files, and keeps its own longer list
  await assert.rejects(downloadRelease(folderSource(folder), own), /nothing is left to download: every object of the release is withdrawn \(a-bench, b-bench, c-fountain\)/);
  const list = await listWithdrawn(folderSource(own));
  assert.equal(list.length, 3);
  assert.deepEqual(list.filter(({ objects }) => objects.includes('c-fountain')), fountains);
  for (const sha256 of [old, now]) assert.equal(await exists(path.join(own, modelKey(sha256))), false);
  await assert.rejects(downloadRelease(folderSource(folder), newFolder(), { choice: checkChoice({ objects: ['a-bench'] }) }), /in your choice is withdrawn \(a-bench\)/);
});

test('when nothing is withdrawn, a release and a download are as before', async () => {
  const [plain, listed, to] = [newFolder(), newFolder(), newFolder()];
  await mkdir(listed);
  await writeFile(path.join(listed, 'withdrawn.json'), listText([entry('ab'.repeat(32), ['old-bench'])]));
  const { id } = await release(plain);
  assert.equal((await release(listed)).id, id);
  await downloadRelease(folderSource(plain), to);
  assert.deepEqual(await allFiles(to), await allFiles(plain));
  assert.equal(await exists(path.join(plain, 'withdrawn.json')), false);
  // an entry that is not of this release changes nothing either
  const from = newFolder();
  const saved = await downloadRelease(folderSource(listed), from);
  assert.deepEqual([saved.id, saved.withdrawn], [id, []]);
  assert.deepEqual(await applyWithdrawn(folderToChange(newFolder()), []), []);
});

// ---- the object storage, as a small server on this computer with invented keys ----

const KEYS = { id: 'KEYIDOFTHETEST', secret: 'secret-of-the-test' };
interface Answer {
  status: number;
  body: string;
}
/** `bad`: another answer than the right one. The files of the bucket are in a folder. */
async function fakeStorage(t: TestContext, folder: string, bad: (method: string, key: string) => Answer | undefined = () => undefined) {
  const local = folderToChange(folder);
  const asked: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url!, 'http://localhost');
    const answer = (status: number, text: string | Uint8Array = ''): void => void res.writeHead(status, { 'content-length': Buffer.byteLength(text) }).end(req.method === 'HEAD' ? undefined : text);
    const deletes = req.method === 'POST' && url.search === '?delete' && url.pathname === '/objects-test';
    const key = deletes ? /<Object><Key>([^<]+)<\/Key><\/Object>/.exec(body.toString())![1]! : url.pathname.replace('/objects-test/', '');
    asked.push(`${deletes ? 'DELETE' : req.method} ${key}`);
    const wrong = bad(deletes ? 'DELETE' : req.method!, key);
    if (wrong) return answer(wrong.status, wrong.body);
    if (!req.headers.authorization?.startsWith(`AWS4-HMAC-SHA256 Credential=${KEYS.id}/`)) return answer(403);
    if (deletes) {
      const signed = /SignedHeaders=([^,]+)/.exec(req.headers.authorization)![1]!.split(';');
      if (req.headers['content-md5'] !== createHash('md5').update(body).digest('base64') || !signed.includes('content-md5') || req.headers['x-amz-content-sha256'] !== hash(body)) return answer(400, '<Error><Code>BadDigest</Code></Error>');
      await local.remove(key);
      return answer(200, `<?xml version="1.0"?><DeleteResult><Deleted><Key>${key}</Key></Deleted></DeleteResult>`);
    }
    if (req.method === 'PUT') {
      await local.put(key, body, { contentType: req.headers['content-type']!, cacheControl: req.headers['cache-control']! });
      return answer(200);
    }
    const bytes = await local.getBytes(key);
    return bytes ? answer(200, bytes) : answer(404);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => void (server.closeAllConnections(), server.close()));
  const env = { S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, S3_BUCKET: 'objects-test', S3_PUBLISH_ACCESS_KEY_ID: KEYS.id, S3_PUBLISH_SECRET_ACCESS_KEY: KEYS.secret };
  return { env, asked };
}
const noSecret = (text: string): void => assert.doesNotMatch(text, new RegExp(`${KEYS.id}|${KEYS.secret}|Signature|127\\.0\\.0\\.1`));

test('in an object storage: the same files as in a folder', async (t) => {
  const { folder } = await twoReleases();
  const copy = newFolder();
  await cp(folder, copy, { recursive: true });
  const { env, asked } = await fakeStorage(t, folder);
  const store = storageToChange(env);
  await planWithdrawal(store, 'a-bench');
  assert.ok(asked.every((line) => /^(HEAD|GET) /.test(line)));
  asked.length = 0;
  const lines = await takeOut(store, 'a-bench');
  await takeOut(folderToChange(copy), 'a-bench');
  assert.deepEqual(await allFiles(folder), await allFiles(copy));
  const order = asked.filter((line) => /^(PUT|DELETE)|GET withdrawn/.test(line)).map((line) => line.split(' ')[0]);
  assert.deepEqual(order, ['PUT', 'GET', 'DELETE', 'DELETE']);
  noSecret(lines.join('\n'));
});

test('the command with --storage: an error for one key fails, says which, and shows no secret', async (t) => {
  const { folder, old, now } = await twoReleases();
  let fail = true;
  const leak = `<AWSAccessKeyId>${KEYS.id}</AWSAccessKeyId><StringToSign>Signature ${KEYS.secret}</StringToSign>`;
  const { env } = await fakeStorage(t, folder, (method, key) => (fail && method === 'DELETE' && key === modelKey(now) ? { status: 200, body: `<DeleteResult><Error><Key>${key}</Key><Code>AccessDenied</Code><Message>${leak}</Message></Error></DeleteResult>` } : undefined));
  const saved = { ...process.env };
  t.after(() => void (process.env = saved));
  process.env = { ...saved, STORAGE: '', S3_REGION: '', S3_FORCE_PATH_STYLE: 'true', ...env };
  const [code, text] = await command('withdraw', '--storage', 'a-bench', '--yes');
  assert.equal(code, 1);
  assert.match(text, new RegExp(`NOT deleted: ${modelKey(now)}: .*AccessDenied`));
  assert.match(text, /Error: 1 withdrawn file\(s\) can still be there/);
  noSecret(text);
  assert.deepEqual(await Promise.all([old, now].map((sha256) => exists(path.join(folder, modelKey(sha256))))), [false, true]);
  fail = false;
  assert.equal((await command('withdraw', '--storage', 'a-bench', '--yes'))[0], 0);
  assert.equal(await exists(path.join(folder, modelKey(now))), false);

  delete process.env.S3_PUBLISH_SECRET_ACCESS_KEY;
  assert.deepEqual(await command('withdraw', '--storage', 'a-bench'), [1, 'Error: S3_PUBLISH_SECRET_ACCESS_KEY is not set']);
  // a folder in place of a storage, by the same variables
  process.env = { ...saved, STORAGE: 'local', LOCAL_STORAGE_DIR: folder };
  assert.match((await command('withdraw', '--storage', 'a-bench'))[1], /already gone/);
});

test('no error of a storage repeats its answer or its address', async (t) => {
  const answer = { status: 403, body: `<Error><Code>InvalidAccessKeyId</Code><AWSAccessKeyId>${KEYS.id}</AWSAccessKeyId></Error>` };
  const { env } = await fakeStorage(t, newFolder(), () => answer);
  const store = storageToChange(env);
  for (const [call, reason] of [
    [() => store.getBytes('a.json'), /^GET a\.json: HTTP 403 InvalidAccessKeyId$/],
    [() => store.put('a.json', new Uint8Array(1), { contentType: 'application/json' }), /^PUT a\.json: HTTP 403 InvalidAccessKeyId$/],
    [() => store.remove('a.json'), /^DELETE a\.json: HTTP 403 InvalidAccessKeyId$/],
    // (a storage that refuses to say whether the list exists: stop)
    [() => planWithdrawal(store, 'a-bench'), /^HEAD withdrawn\.json: HTTP 403$/],
  ] as const) await assert.rejects(call(), (err: Error) => (assert.match(err.message, reason), noSecret(err.message), true));
  const inAddress = storageToChange({ ...env, S3_ENDPOINT: `http://name:${KEYS.secret}@127.0.0.1:1` });
  await assert.rejects(inAddress.head('a.json'), (err: Error) => (noSecret(err.message), true));
});

test('only a key of a release can be deleted', async () => {
  const folder = newFolder();
  const outside = `${folder}-outside.json`;
  await mkdir(folder);
  await writeFile(outside, '{}');
  for (const key of [`../${path.basename(outside)}`, '/etc/x', '.meta/x.json', 'files/../../x', '']) await assert.rejects(folderToChange(folder).remove(key), /invalid storage key/);
  assert.equal(await readFile(outside, 'utf8'), '{}');
});
