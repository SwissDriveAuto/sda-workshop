/** Uploads and drafts with a real Postgres and a folder as storage. All people are made up, and the zips are hostile. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { zipSync, type Zippable } from 'fflate';
import { CONFIRMATION, CONFIRMATIONS } from './confirmation.ts';
import { inspectZip } from './inspect.ts';
import { ALL_DRAFTS, CLEANING, DRAFTS, RULES, UPLOAD } from './limits.ts';
import { accountOf, deleteAccount, setBlocked } from './profiles.ts';
import { openStorage, withTimeLimit, type DraftStore } from './storage.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser, type BrowserOptions } from './test-site.ts';
import { limited } from './time-limit.ts';
import { cleanStorage, cleanWaiting } from './uploads.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const bench: Record<string, Uint8Array> = { 'object.json': readFileSync(path.join(BENCH, 'object.json')), 'model.glb': readFileSync(path.join(BENCH, 'model.glb')) };
const packed = (more: Zippable = {}): Uint8Array => zipSync({ ...bench, ...more });
/** Another file each time, so that no two uploads are alike. */
const goodZip = (): Uint8Array => packed({ 'source/note.txt': randomBytes(20) });
const json = (change: object): Uint8Array => Buffer.from(JSON.stringify({ ...(JSON.parse(Buffer.from(bench['object.json']!).toString()) as object), ...change }));
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

describe('the check of a zip in its process', () => {
  const NAME = 'the file says what is wrong';
  const problems = async (zip: Uint8Array): Promise<string[]> => {
    const inspected = await inspectZip(zip);
    assert.ok(inspected, NAME);
    assert.equal(inspected.object, undefined, NAME);
    return inspected.report.problems.map((p) => p.rule);
  };
  /** Writes other text over a name in the zip, in both lists: a zip that no program would make. */
  const renamed = (from: string, to: string): Uint8Array => Buffer.from(Buffer.from(packed({ [from]: new Uint8Array(3) })).toString('latin1').replaceAll(from, to), 'latin1');

  test('a good one comes back with its files', async () => {
    const inspected = await inspectZip(packed({ 'source/make.py': Buffer.from('print()') }));
    assert.deepEqual(inspected?.report.problems, []);
    assert.equal(inspected?.object?.kind, 'bench');
    assert.deepEqual(inspected?.object?.files.map((f) => f.path).sort(), ['model.glb', 'object.json', 'source/make.py']);
    for (const file of inspected!.object!.files) assert.equal(file.sha256, sha256(file.bytes));
  });
  test('paths out of the folder, absolute ones and links', async () => {
    for (const name of ['source/../../../x', '/source/abcdefghij', 'source\\..\\..\\abcde', 'C:/source/abcdefg']) {
      const from = 'source/'.padEnd(name.length, 'q');
      assert.deepEqual(await problems(renamed(from, name)), ['path'], name);
    }
    // a link is a file with the attributes of one: its text is stored, and nobody follows it
    const link = zipSync({ ...bench, 'source/link': [Buffer.from('/etc/passwd'), { os: 3, attrs: (0o120777 << 16) >>> 0 }] });
    const inspected = await inspectZip(link);
    assert.equal(Buffer.from(inspected!.object!.files.find((f) => f.path === 'source/link')!.bytes).toString(), '/etc/passwd');
  });
  test('too much inside, also when the zip lies about it', async () => {
    const zeros = new Uint8Array(31 * 1024 * 1024);
    const bomb = packed({ 'source/zeros': [zeros, { level: 9 }] });
    assert.ok(bomb.length < 200_000);
    assert.deepEqual(await problems(bomb), ['zip-size']);
    const lying = Buffer.from(bomb);
    const real = Buffer.alloc(4);
    real.writeUInt32LE(zeros.length);
    for (let at = lying.indexOf(real); at >= 0; at = lying.indexOf(real)) lying.writeUInt32LE(100, at);
    assert.deepEqual((await problems(lying)).length, 1);
    assert.deepEqual(await problems(packed(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`source/${i}`, new Uint8Array(1)])))), ['zip-size']);
  });
  test('a zip in the zip is not opened, and does not belong there outside of source/', async () => {
    assert.deepEqual(await problems(packed({ 'more.zip': goodZip() })), ['files']);
    const inspected = await inspectZip(packed({ 'source/more.zip': goodZip() }));
    assert.equal(inspected?.object?.files.length, 3);
  });
  test('a model with counts that are not there, and rubbish', async () => {
    const glb = Buffer.from(bench['model.glb']!);
    const length = glb.readUInt32LE(12);
    const text = glb.subarray(20, 20 + length).toString();
    const wrong = Buffer.from(glb);
    wrong.write(text.replace(/"count":\s*\d+/, (found) => `"count":${'9'.repeat(found.length - 8)}`), 20);
    assert.deepEqual(await problems(zipSync({ ...bench, 'model.glb': wrong })), ['geometry']);
    for (const rubbish of [randomBytes(1000), new Uint8Array(1), Buffer.from('PK\x05\x06')]) assert.deepEqual(await problems(rubbish), ['zip']);
    assert.ok((await problems(zipSync({ ...bench, 'model.glb': randomBytes(5000) }))).includes('glb'));
    assert.deepEqual(await problems(zipSync({ ...bench, 'object.json': Buffer.from('['.repeat(60_000)) })), ['json', ...[]]);
  });
  test('a report stays short, and has only characters that the database takes', async () => {
    const inspected = await inspectZip(zipSync({ ...bench, 'object.json': json({ kind: `\0\ud800${'x'.repeat(5000)}`, licence: '\0' }) }));
    const text = JSON.stringify(inspected!.report);
    assert.ok(inspected!.report.problems.length > 0);
    assert.doesNotMatch(text, /\\u0000|\\ud800/);
    assert.ok(text.length < 5000);
  });
  test('what never ends or needs too much memory ends only its own process', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'workshop-inspect-'));
    const run = (code: string, ms = 20_000): ReturnType<typeof inspectZip> => {
      const file = path.join(folder, `${randomBytes(4).toString('hex')}.mjs`);
      writeFileSync(file, `import { readFileSync, writeFileSync } from 'node:fs'; process.once('message', (zip) => { ${code} });`);
      return inspectZip(new Uint8Array([7]), { ms, megabytes: 32 }, pathToFileURL(file));
    };
    try {
      const started = performance.now();
      assert.equal(await run('for (;;);', 500), undefined);
      assert.ok(performance.now() - started < 5000);
      assert.equal(await run('const all = []; for (;;) all.push(Array(1000).fill({}));'), undefined);
      assert.equal(await run('throw new Error()'), undefined);
      assert.equal(await inspectZip(new Uint8Array(1), { ms: 20_000, megabytes: 32 }, pathToFileURL(path.join(folder, 'none.mjs'))), undefined);
      assert.deepEqual(await run('process.send([zip[0], Object.keys(process.env).filter((name) => !name.startsWith("NODE_"))])'), [7, []], 'no setting of the server');
      for (const secret of ['`/proc/${process.ppid}/environ`', JSON.stringify(path.join(BENCH, 'object.json'))]) assert.equal(await run(`readFileSync(${secret}); process.send(1)`), undefined, 'it reads only its own code');
      const file = path.join(folder, 'written');
      assert.equal(await run(`writeFileSync(${JSON.stringify(file)}, ''); process.send(1)`), undefined, 'it cannot write');
      assert.equal(existsSync(file), false);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

test('the check ends by itself, too, when the server is gone', () => {
  assert.equal(limited(() => 7, 1000), 7);
  assert.throws(() => limited(() => { for (;;); }, 50), /timed out/);
});

test('a wording that was used does not change', () => {
  assert.equal(sha256(Buffer.from(JSON.stringify(CONFIRMATIONS[1]))), 'b38627d13848017315ca9973f3520e04472f4a3da11b281432771d4f6acc20ab');
  assert.ok(CONFIRMATIONS[CONFIRMATION]);
});

describe('uploads', { skip }, () => {
  const site = testSite();
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-uploads-'));
  let folder = '';
  let store: DraftStore;
  beforeEach(() => {
    folder = mkdtempSync(path.join(root, 'storage-'));
    store = openStorage({ folder }, 'for the addresses');
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  const files = (): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => !name.startsWith('.meta') && statSync(path.join(folder, name)).isFile()).sort();
  const person = async (email: string, options: BrowserOptions = {}): Promise<Browser> => {
    const browser = site.browser({ store, ...options });
    await browser.signIn(email);
    return browser;
  };
  const again = (who: Browser, options: BrowserOptions): Browser => Object.assign(site.browser({ store, ...options }), { cookie: who.cookie });
  const announce = (who: Browser, zip: Uint8Array, more: object = {}) => who.send('POST', '/api/uploads', { bytes: zip.length, sha256: sha256(zip), confirmation: CONFIRMATION, ...more });
  const put = (who: Browser, to: Record<string, unknown>, body: Uint8Array) => who.fetch(new Request(`${ORIGIN}${String(to.url)}`, { method: 'PUT', headers: to.headers as Record<string, string>, body: body as Uint8Array<ArrayBuffer> }));
  /** The whole way; the answer of the check. */
  async function upload(who: Browser, zip = goodZip(), more: object = {}) {
    const { status, body } = await announce(who, zip, more);
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal((await put(who, body, zip)).status, 200);
    return who.send('POST', '/api/uploads/check', { id: body.id });
  }
  const rows = async (table: string): Promise<number> => (await site.pool.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n;
  /** Every file in the storage is known, and every file of a version is there. */
  async function storageFits(): Promise<void> {
    const { rows: known } = await site.pool.query<{ key: string }>('select key from files');
    const { rows: going } = await site.pool.query<{ key: string }>('select key from removals');
    const there = files();
    for (const { key } of known) assert.ok(there.includes(key), `missing: ${key}`);
    const all = new Set([...known, ...going].map((row) => row.key));
    for (const key of there) assert.ok(all.has(key), `forgotten: ${key}`);
  }
  const later = (table: 'removals' | 'uploads', column: string): Promise<unknown> => site.pool.query(`update ${table} set ${column} = ${column} - interval '2 days'`);

  test('switched off, all of it is not found', async () => {
    const who = await person(P1, { store: undefined });
    for (const [method, address] of [['POST', '/api/uploads'], ['POST', '/api/uploads/check'], ['GET', '/api/drafts'], ['GET', '/api/draft'], ['DELETE', '/api/draft'], ['GET', '/api/files/waiting/a.zip'], ['PUT', '/api/files/waiting/a.zip']] as const) {
      const { status, body } = await who.send(method, address);
      assert.deepEqual([status, body], [404, { problem: 'not-found' }], `${method} ${address}`);
    }
  });

  test('a person uploads, makes a new version, and deletes the draft', async () => {
    const who = await person(P1);
    const { status, body } = await upload(who, packed({ 'source/Größe.py': Buffer.from('print()') }));
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual((body.report as { problems: unknown[] }).problems, []);
    const id = body.object as string;
    assert.match(files().join(), /^(drafts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(files\/\d+|model\.glb|object\.json),?){3}$/);

    const second = await upload(who, zipSync({ ...bench, 'object.json': json({ name: 'Another bench' }) }), { object: id });
    assert.equal(second.body.object, id);
    const { body: list } = await who.send('GET', '/api/drafts');
    const drafts = list.drafts as Record<string, unknown>[];
    assert.equal(drafts.length, 1);
    assert.deepEqual([drafts[0]!.name, drafts[0]!.version], ['Another bench', 2]);

    const { body: draft } = await who.send('GET', `/api/draft?id=${id}&version=1`);
    const model = (draft.files as { path: string; url: string; bytes: number }[]).find((f) => f.path === 'model.glb')!;
    assert.deepEqual((draft.files as { path: string }[]).map((f) => f.path).sort(), ['model.glb', 'object.json', 'source/Größe.py']);
    const answer = await who.fetch(new Request(`${ORIGIN}${model.url}`));
    assert.equal(answer.status, 200);
    assert.deepEqual([answer.headers.get('x-content-type-options'), answer.headers.get('content-type'), answer.headers.get('content-disposition')], ['nosniff', 'model/gltf-binary', 'attachment']);
    assert.equal(sha256(new Uint8Array(await answer.arrayBuffer())), sha256(bench['model.glb']!));
    assert.equal((await who.fetch(new Request(`${ORIGIN}${model.url.replace(/\?.*/, '')}`))).status, 403, 'only with the signature');

    const { rows: kept } = await site.pool.query('select confirmation, confirmed_at from versions');
    assert.equal(kept.length, 2);
    assert.ok(kept.every((v) => v.confirmation === CONFIRMATION && v.confirmed_at instanceof Date));
    await storageFits();

    assert.equal((await who.send('DELETE', '/api/draft', { id })).status, 200);
    await who.settled();
    assert.deepEqual(files(), []);
    assert.equal((await who.send('GET', `/api/draft?id=${id}`)).status, 404);
    assert.deepEqual(((await who.send('GET', '/api/drafts')).body.used as object), { drafts: 0, bytes: 0 });
  });

  test('a draft of somebody else is like one that does not exist', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const id = (await upload(one)).body.object as string;
    const { body: open } = await announce(one, goodZip());
    const nothing = '00000000-0000-4000-8000-000000000000';
    for (const who of [two, site.browser({ store })]) {
      const word = who === two ? [404, { problem: 'not-found' }] : [401, { problem: 'signed-out' }];
      for (const object of [id, nothing]) {
        const zip = goodZip();
        for (const answer of [await who.send('GET', `/api/draft?id=${object}`), await who.send('DELETE', '/api/draft', { id: object }), await announce(who, zip, { object }), await who.send('POST', '/api/uploads/check', { id: object === id ? open.id : nothing })]) assert.deepEqual([answer.status, answer.body], word);
      }
    }
    assert.deepEqual((await two.send('GET', '/api/drafts')).body.drafts, []);
    assert.equal((await one.send('GET', `/api/draft?id=${id}`)).status, 200);
    for (const wrong of ["x' or 1=1", '../..', '']) assert.equal((await one.send('GET', `/api/draft?id=${encodeURIComponent(wrong)}`)).status, 404);
    for (const wrong of ['0', '99999999999', '2', '-1', '1.5']) assert.equal((await one.send('GET', `/api/draft?id=${id}&version=${wrong}`)).status, 404, wrong);
  });

  test('an announcement without the right fields, or from another site, gets no address', async () => {
    const who = await person(P1);
    const zip = goodZip();
    for (const more of [{ bytes: 0 }, { bytes: 1.5 }, { bytes: '5' }, { bytes: 31 * 1024 * 1024 }, { sha256: 'abc' }, { sha256: sha256(zip).toUpperCase() }, { confirmation: undefined }, { confirmation: 99 }]) assert.equal((await announce(who, zip, more)).status, 400, JSON.stringify(more));
    assert.equal((await who.send('POST', '/api/uploads', { bytes: 5, sha256: sha256(zip), confirmation: 1 }, { origin: 'https://other.example.test' })).status, 403);
    assert.equal(await rows('uploads'), 0);
  });

  test('the address takes one file only, and the check before the file says so', async () => {
    const who = await person(P1);
    const zip = goodZip();
    const { body } = await announce(who, zip);
    const early = await who.send('POST', '/api/uploads/check', { id: body.id });
    assert.deepEqual([early.status, early.body.problem], [409, 'no-file']);
    assert.equal((await put(who, body, goodZip())).status, 400);
    assert.equal((await put(who, { ...body, url: String(body.url).replace('.zip', 'x.zip') }, zip)).status, 403);
    assert.equal((await put(who, body, zip)).status, 200);
    const [first, second] = [await who.send('POST', '/api/uploads/check', { id: body.id }), await who.send('POST', '/api/uploads/check', { id: body.id })];
    assert.equal(first.status, 200);
    assert.deepEqual(second.body, first.body, 'the same question gets the same answer');
    assert.equal(await rows('versions'), 1);
  });

  test('a storage that checks nothing: another size and another file are refused by the server', async () => {
    const who = await person(P1);
    let read = 0;
    const careless: DraftStore = { ...store, getBytes: (key, max) => (read++, store.getBytes(key, max)) };
    const zip = goodZip();
    for (const [other, reads] of [[Buffer.concat([zip, zip]), 0], [zip.toReversed(), 1]] as const) {
      const server = again(who, { store: careless });
      const { body } = await announce(server, zip);
      const { rows: found } = await site.pool.query<{ key: string }>('select key from uploads where id = $1', [body.id]);
      await store.put(found[0]!.key, other, { contentType: 'application/zip' });
      read = 0;
      const answer = await server.send('POST', '/api/uploads/check', { id: body.id });
      assert.equal(answer.status, 422);
      assert.equal(read, reads, 'the size is asked before the file is read');
    }
    assert.deepEqual(files(), []);
    assert.equal(await rows('versions'), 0);
  });

  test('a zip with a mistake is refused with a report, and is gone', async () => {
    const who = await person(P1);
    for (const zip of [zipSync({ 'object.json': bench['object.json']! }), randomBytes(500)]) {
      const { status, body } = await upload(who, zip);
      assert.equal(status, 422);
      assert.ok((body.report as { problems: unknown[] }).problems.length);
    }
    assert.deepEqual(files(), []);
    assert.equal(await rows('objects'), 0);
    const { status, body } = await upload(again(who, { inspect: async () => undefined }));
    assert.deepEqual([status, (body.report as { problems: { problem: string }[] }).problems[0]!.problem], [422, 'the check could not finish it']);
  });

  test('the limits hold for requests at the same moment', async () => {
    const who = await person(P1);
    const all = await Promise.all(Array.from({ length: 16 }, () => announce(who, goodZip())));
    const count = (status: number): number => all.filter((a) => a.status === status).length;
    assert.deepEqual([count(201), count(429)], [RULES.uploadsPerPerson[0].max, 6]);
    assert.ok(Number(all.find((a) => a.status === 429)!.headers.get('retry-after')) > 3000);

    const free = { ...RULES, uploadsPerPerson: [{ max: 1000, seconds: 60 }] };
    const drafts = await Promise.all(Array.from({ length: 16 }, () => announce(again(who, { rules: free }), goodZip())));
    assert.equal(drafts.filter((a) => a.status === 201).length, DRAFTS.objects - 10, 'those on their way count');
    assert.ok(drafts.some((a) => a.body.problem === 'drafts'));

    const other = again(await person(P2), { rules: free });
    const large = await Promise.all(Array.from({ length: 10 }, () => announce(other, goodZip(), { bytes: 30 * 1024 * 1024 })));
    assert.equal(large.filter((a) => a.status === 201).length, 6);
    assert.ok(large.some((a) => a.body.problem === 'space'));

    const stopped = await announce(again(await person(P2), { rules: { ...free, uploads: [{ max: 0, seconds: 86_400 }] } }), goodZip());
    assert.deepEqual([stopped.status, stopped.body.problem], [503, 'uploads']);
  });

  test('the space counts the unpacked files, and a version without room leaves nothing behind', async () => {
    const who = await person(P1);
    const { body } = await upload(who);
    await site.pool.query('update versions set bytes = $1', [DRAFTS.bytes - 5000]);
    const zip = packed({ 'source/zeros': new Uint8Array(100_000) });
    assert.ok(zip.length < 5000, 'the zip itself has room');
    let puts = 0;
    const counting = again(who, { store: { ...store, put: (...file) => (puts++, store.put(...file)) } });
    const { body: sent } = await announce(counting, zip, { object: body.object });
    await put(counting, sent, zip);
    const check = () => counting.send('POST', '/api/uploads/check', { id: sent.id });
    const full = await check();
    assert.equal(full.status, 422);
    assert.match(JSON.stringify(full.body.report), /do not fit/);
    assert.deepEqual((await check()).body, full.body, 'it is over, and not checked again');
    assert.equal(puts, 0, 'nothing is written first');
    assert.equal(files().length, 3);
    await storageFits();
  });

  /** A draft of `who` that says to have so many bytes. */
  const fill = async (who: Browser, bytes: number): Promise<string> => {
    const { body } = await upload(who);
    await site.pool.query('update versions set bytes = $2 where object_id = $1', [body.object, bytes]);
    return body.object as string;
  };

  test('all drafts together: people who announce at the same moment cannot pass the limit, and nothing was counted for the refused', async () => {
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => person(`many-${i}@example.test`, { ip: `192.0.2.${i + 1}` })));
    const large = 30 * 1024 * 1024;
    // room for three of them
    await fill(await person(P1), ALL_DRAFTS.bytes - 3 * large - 1000);
    const all = await Promise.all(people.map((who) => announce(who, goodZip(), { bytes: large })));
    const refused = all.filter((a) => a.status !== 201);
    assert.equal(refused.length, 5);
    for (const { status, body } of refused) assert.deepEqual([status, body.problem], [503, 'full']);
    assert.equal(await rows('uploads where bytes > 1000000'), 3);
    // only the first and the three that got an address
    assert.equal((await site.pool.query("select used from limits where key = 'uploads:86400'")).rows[0].used, 4);

    // an address that nobody used is over after a while
    await later('uploads', 'expires_at');
    assert.equal((await announce(people[0]!, goodZip(), { bytes: large })).status, 201);
  });

  test('all drafts together: the unpacked files count too, and an approved version takes nothing', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const id = await fill(one, ALL_DRAFTS.bytes - 5000);
    const zip = packed({ 'source/zeros': new Uint8Array(100_000) });
    assert.ok(zip.length < 5000);
    let puts = 0;
    const counting = again(two, { store: { ...store, put: (...file) => (puts++, store.put(...file)) } });
    const { status, body } = await upload(counting, zip);
    assert.equal(status, 422);
    assert.match(JSON.stringify(body.report), /no space left for new drafts/);
    assert.equal(puts, 0, 'nothing is written first');
    await storageFits();

    await site.pool.query("insert into reviews (version_id, object_id, slug, hash, state, decided_at) select id, object_id, 'made-up-bench', 'x', 'approved', now() from versions where object_id = $1", [id]);
    assert.equal((await upload(two, zip)).status, 200);
  });

  test('all drafts together: from 80 % on a line in the log, once a day, without a person in it', async () => {
    const who = await person(P1);
    const id = await fill(who, Math.floor(ALL_DRAFTS.bytes * 0.79));
    assert.equal((await announce(who, goodZip(), { object: id })).status, 409, 'the limit of the person is another one');
    const others = await Promise.all([P2, 'person-3@example.test'].map((email, i) => person(email, { ip: `192.0.2.${i + 5}` })));
    assert.equal((await announce(others[0]!, goodZip())).status, 201);
    assert.deepEqual(site.logs, []);
    await site.pool.query('update versions set bytes = $1', [Math.ceil(ALL_DRAFTS.bytes * 0.83)]);
    for (const other of others) assert.equal((await announce(other, goodZip())).status, 201);
    assert.deepEqual(site.logs, ['[uploads] all drafts together use 83 % of 20 GB']);
    await site.pool.query('update versions set bytes = $1', [ALL_DRAFTS.bytes]);
    for (const other of others) assert.equal((await announce(other, goodZip())).body.problem, 'full');
    assert.deepEqual(site.logs.slice(1), ['[uploads] all drafts together use 100 % of 20 GB. An upload was refused, because it did not fit']);
  });

  test('the space that another request takes during the check counts, and an upload that is over by then counts once', async () => {
    const who = await person(P1);
    const { body } = await upload(who);
    const during = (work: string, ...values: unknown[]): Browser => again(who, { inspect: async (zip) => (await site.pool.query(work, values), inspectZip(zip)) });
    // the zip is no longer on its way when its check ends: nothing may be subtracted for it
    await site.pool.query('update versions set bytes = $1', [DRAFTS.bytes - 100_000]);
    const zip = packed({ 'source/noise': randomBytes(60_000), 'source/zeros': new Uint8Array(50_000) });
    const late = await upload(during("update uploads set expires_at = now() - interval '2 hours' where state = 'open'"), zip, { object: body.object });
    assert.equal(late.status, 422);
    const taken = await upload(during('update versions set bytes = $1', DRAFTS.bytes), goodZip(), { object: body.object }).catch((error: unknown) => assert.fail(String(error)));
    assert.equal(taken.status, 422);
    assert.equal(await rows('versions'), 1);
  });

  test('an upload has a few checks only; one that did not begin does not count', async () => {
    const who = await person(P1);
    let checks = 0;
    const breaks = again(who, { inspect: async () => (checks++, Promise.reject(new Error())) });
    const zip = goodZip();
    const { body } = await announce(breaks, zip);
    const check = () => breaks.send('POST', '/api/uploads/check', { id: body.id });
    for (let i = 0; i < UPLOAD.checks + 2; i++) assert.equal((await check()).body.problem, 'no-file');
    await put(breaks, body, zip);
    for (let i = 0; i < UPLOAD.checks; i++) assert.equal((await check()).status, 500);
    assert.equal((await check()).status, 422);
    assert.equal((await check()).status, 422);
    assert.equal(checks, UPLOAD.checks);
    assert.deepEqual(files(), []);
  });

  test('one check at a time, and two at the same moment make one version', async () => {
    const who = await person(P1);
    const zip = goodZip();
    const { body } = await announce(who, zip);
    await put(who, body, zip);
    const both = await Promise.all([1, 2, 3].map(() => who.send('POST', '/api/uploads/check', { id: body.id })));
    assert.ok(both.some((a) => a.status === 200));
    assert.ok(both.every((a) => a.status === 200 || a.body.problem === 'busy'));
    assert.equal(await rows('versions'), 1);
    await storageFits();
  });

  test('the cleaning leaves a zip alone that is being checked, and takes one that nobody finished', async () => {
    const who = await person(P1);
    const clean = () => cleanStorage({ pool: site.pool, store });
    const zip = goodZip();
    const { body } = await announce(who, zip);
    await put(who, body, zip);
    await who.settled();
    // it would be time to delete it
    await site.pool.query("update removals set not_before = now() - interval '1 second'");
    const slow = again(who, { inspect: async (bytes) => (assert.deepEqual(await clean(), { removed: 0, failed: 0 }), inspectZip(bytes)) });
    assert.equal((await slow.send('POST', '/api/uploads/check', { id: body.id })).status, 200);
    await storageFits();

    const { body: left } = await announce(who, zip);
    await put(who, left, zip);
    await who.settled();
    await later('removals', 'not_before');
    await clean();
    assert.equal(files().filter((name) => name.startsWith('waiting/')).length, 0);
    assert.equal((await who.send('POST', '/api/uploads/check', { id: left.id })).status, 404);
    await later('uploads', 'expires_at');
    await clean();
    assert.equal(await rows('uploads'), 0);
    assert.equal(await rows('removals'), 0);
    await storageFits();
  });

  test('a storage that breaks: no half version, and what could not be deleted is tried again', async () => {
    const who = await person(P1);
    let puts = 0;
    const broken = again(who, { store: { ...store, put: async (...file) => (++puts > 2 ? Promise.reject(new Error('an address of the storage')) : store.put(...file)) } });
    const failed = await upload(broken);
    assert.deepEqual([failed.status, failed.body], [500, { problem: 'server' }]);
    assert.equal(await rows('versions'), 0);
    assert.doesNotMatch(site.logs.join(), /address of/);
    await storageFits();

    // a write that has no clear end can still come: its row stays for a while
    assert.deepEqual((await site.pool.query("select 1 from removals where key like 'drafts/%' and not_before < now() + interval '50 minutes'")).rows, []);
    await site.pool.query("update removals set not_before = now()");

    const refuses: DraftStore = { ...store, remove: () => Promise.reject(new Error()) };
    const { failed: refused } = await cleanStorage({ pool: site.pool, store: refuses });
    assert.ok(refused > 0);
    await storageFits();
    assert.deepEqual(await cleanStorage({ pool: site.pool, store }), { removed: 0, failed: 0 }, 'not at once');
    await later('removals', 'not_before');
    await cleanStorage({ pool: site.pool, store });
    assert.deepEqual(files(), []);
  });

  test('one write fails while others are on their way: they end first, no new one begins, and none is forgotten', async () => {
    const who = await person(P1);
    let [begun, ended] = [0, 0];
    const slow: DraftStore = {
      ...store,
      put: async (...file) => {
        if (++begun === 3) throw new Error();
        await sleep(50);
        await store.put(...file);
        ended++;
      },
    };
    const zip = packed(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`source/${i}`, randomBytes(10)])));
    assert.equal((await upload(again(who, { store: slow }), zip)).status, 500);
    assert.deepEqual([begun, ended], [6, 5], 'the answer comes after the last write');
    await storageFits();
    await later('removals', 'not_before');
    await cleanStorage({ pool: site.pool, store });
    await sleep(100);
    assert.deepEqual(files(), []);
  });

  test('a storage that does not answer: the sign-in works on, one cleaning runs, and it stops after a few files', async () => {
    const who = await person(P1);
    await site.pool.query("insert into removals (key, not_before) select 'waiting/' || n, now() from generate_series(1, 40) as n");
    let [waiting, most, asked] = [0, 0, 0];
    const silent = withTimeLimit({ ...store, remove: async () => { asked++; most = Math.max(most, ++waiting); await sleep(300); waiting--; } }, 100);
    const site2 = again(who, { store: silent, rules: { ...RULES, uploadsPerPerson: [{ max: 1000, seconds: 60 }] } });
    // more of them than the database has connections
    for (let i = 0; i < 10; i++) assert.equal((await announce(site2, goodZip())).status, 201);
    const started = performance.now();
    assert.equal((await site2.send('GET', '/api/me')).status, 200);
    assert.ok(performance.now() - started < 90, 'it does not wait for the storage');
    assert.equal(site.pool.waitingCount, 0);
    await site2.settled();
    assert.ok(asked >= CLEANING.failures && asked <= 2 * CLEANING.failures, String(asked));
    // a request that was given up goes on for a while
    assert.ok(most <= 4, String(most));
  });

  test('a zip that waits for more than a day goes, also when no table knows it, and nothing else', async () => {
    const who = await person(P1);
    assert.equal((await upload(who)).status, 200);
    const { body } = await announce(who, goodZip());
    await who.settled();
    const type = { contentType: 'application/zip' };
    for (const key of ['waiting/late.zip', 'waiting/new.zip', 'drafts/old', 'waitings/old']) await store.put(key, new Uint8Array(3), type);
    const old = new Date(Date.now() - 25 * 3600 * 1000);
    for (const key of files()) if (key !== 'waiting/new.zip') utimesSync(path.join(folder, key), old, old);
    const before = files();
    assert.deepEqual(await cleanWaiting(store), { removed: 1, failed: 0 });
    assert.deepEqual(files(), before.filter((key) => key !== 'waiting/late.zip'));
    assert.deepEqual(await cleanWaiting(store, { now: Date.now() + 26 * 3600 * 1000 }), { removed: 1, failed: 0 });
    assert.ok(!files().includes('waiting/new.zip'));
    assert.ok(body.id);
  });

  test('the address of the timer: only with its secret, and an error when the storage gives no list', async () => {
    const secret = 'made-up-secret-of-the-timer';
    const timer = again(await person(P1), { cleaning: { secret, store } });
    const ask = (to: Browser, authorization?: string, method = 'GET') => to.send(method, '/api/clean', undefined, authorization ? { authorization } : {});
    for (const wrong of [undefined, 'Bearer ', secret, `Bearer ${secret}x`, `bearer ${secret}`]) assert.deepEqual((await ask(timer, wrong)).body, { problem: 'not-found' }, wrong);
    assert.equal((await ask(timer, `Bearer ${secret}`, 'POST')).status, 404);
    assert.equal((await ask(await person(P2), `Bearer ${secret}`)).status, 404, 'without the setting');

    await store.put('waiting/late.zip', new Uint8Array(3), { contentType: 'application/zip' });
    const old = new Date(Date.now() - 25 * 3600 * 1000);
    utimesSync(path.join(folder, 'waiting/late.zip'), old, old);
    await site.pool.query("insert into removals (key, not_before) values ('drafts/over', now())");
    // twice at the same time, as a timer can do
    const answers = await Promise.all([1, 2].map(() => ask(timer, `Bearer ${secret}`)));
    assert.deepEqual(answers.map(({ status }) => status), [200, 200]);
    assert.ok(!files().includes('waiting/late.zip'));
    assert.equal(await rows('removals'), 0);

    const blind = again(timer, { cleaning: { secret, store: { ...store, list: () => Promise.reject(new Error()) } } });
    assert.equal((await ask(blind, `Bearer ${secret}`)).status, 500);
  });

  test('a cleaning that has no time left begins nothing', async () => {
    await site.pool.query("insert into removals (key, not_before) values ('drafts/over', now())");
    const never: DraftStore = { ...store, list: () => assert.fail(), remove: () => assert.fail() };
    assert.deepEqual(await cleanStorage({ pool: site.pool, store: never }, { until: 0 }), { removed: 0, failed: 0 });
    assert.deepEqual(await cleanWaiting(never, { until: 0 }), { removed: 0, failed: 0 });
    assert.equal(await rows('removals'), 1);
  });

  test('a file that must be deleted once more later, set during its deletion, stays in the list', async () => {
    const who = await person(P1);
    await announce(who, goodZip());
    await who.settled();
    await site.pool.query('update removals set not_before = now()');
    const meanwhile: DraftStore = { ...store, remove: async (key) => void (await site.pool.query("update removals set not_before = now() + interval '5 minutes', taken = null where key = $1", [key])) };
    assert.deepEqual(await cleanStorage({ pool: site.pool, store: meanwhile }), { removed: 1, failed: 0 });
    assert.equal(await rows('removals'), 1);
  });

  test('a draft or an account that is deleted during the check stays deleted', async () => {
    const who = await person(P1);
    const id = (await upload(who)).body.object as string;
    const during = (work: () => Promise<unknown>): Browser => again(who, { inspect: async (zip) => (await work(), inspectZip(zip)) });
    assert.equal((await upload(during(() => who.send('DELETE', '/api/draft', { id })), goodZip(), { object: id })).status, 404);
    assert.equal(await rows('versions'), 0);
    const { userId } = (await accountOf(site.pool, P1))!;
    assert.equal((await upload(during(() => deleteAccount(site.pool, SECRET, userId)))).status, 401);
    for (const table of ['profiles', 'objects', 'versions', 'uploads', 'files']) assert.equal(await rows(table), 0, table);
    await storageFits();
    await later('removals', 'not_before');
    await cleanStorage({ pool: site.pool, store });
    assert.deepEqual(files(), []);
  });

  test('a number stands for one version, also after the drafts of an approved object were deleted', async () => {
    const who = await person(P1);
    const id = (await upload(who)).body.object as string;
    const newest = async () => ((await who.send('GET', '/api/drafts')).body.drafts as { version: number }[])[0]!.version;
    await site.pool.query("insert into reviews (version_id, object_id, slug, hash, state, decided_at) select id, object_id, 'made-up-bench', 'x', 'approved', now() from versions");
    for (const next of [2, 3]) {
      await upload(who, goodZip(), { object: id });
      assert.equal(await newest(), next);
      assert.equal((await who.send('DELETE', '/api/draft', { id })).status, 200);
      assert.equal(await newest(), 1);
    }
  });

  test('a zip with a mistake whose draft is deleted during the check still gets its report', async () => {
    const who = await person(P1);
    const id = (await upload(who)).body.object as string;
    const during = again(who, { inspect: async (zip) => (await who.send('DELETE', '/api/draft', { id }), inspectZip(zip)) });
    const { status, body } = await upload(during, zipSync({ ...bench, 'object.json': json({ kind: 'x' }) }), { object: id });
    assert.deepEqual([status, (body.report as { problems: { rule: string }[] }).problems[0]!.rule], [422, 'kind']);
    await storageFits();
    assert.deepEqual(site.logs, []);
  });

  test('a deleted account takes its drafts with it, a blocked one cannot reach them', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    await upload(one);
    await upload(two);
    await announce(one, goodZip());
    await setBlocked(site.pool, (await accountOf(site.pool, P2))!.userId, true);
    assert.equal((await two.send('GET', '/api/drafts')).status, 401);
    assert.equal((await one.send('DELETE', '/api/me')).status, 200);
    await one.settled();
    assert.equal(files().length, 3, 'only those of the other person');
    assert.equal(await rows('objects'), 1);
    await storageFits();
  });
});
