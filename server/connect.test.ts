/** The connection with a game, with a real Postgres, a folder as storage and a made-up game (`test-game.ts`). All people are made up. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { zipSync } from 'fflate';
import { CONFIRMATION } from './confirmation.ts';
import { deleteOld, RULES, type Rules } from './limits.ts';
import type { OwnObjectsAnswer } from './own-objects.ts';
import { accountOf, deleteAccount, profileOf, setBlocked } from './profiles.ts';
import type { Game } from './settings.ts';
import { openStorage, type DraftStore } from './storage.ts';
import { GAME, testGame, type Started } from './test-game.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser, type BrowserOptions } from './test-site.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const model = readFileSync(path.join(BENCH, 'model.glb'));
const record = JSON.parse(readFileSync(path.join(BENCH, 'object.json'), 'utf8')) as object;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
/** A round point on the map, no real thing. */
const placed = (id: string, east = 2650000): object => ({ ...record, id, name: `Object ${id}`, real: true, place: { map: 'lv95', at: [east, 1200000], heading: 90 } });
const zipOf = (object: object): Uint8Array => zipSync({ 'object.json': Buffer.from(JSON.stringify(object)), 'model.glb': model });

describe('the connection with a game', { skip }, () => {
  const site = testSite();
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-connect-'));
  let store: DraftStore;
  /** What the storage was asked for. */
  let asked: string[];
  beforeEach(() => {
    asked = [];
    const real = openStorage({ folder: mkdtempSync(path.join(root, 'storage-')) }, 'for the addresses');
    const noted = <A extends unknown[], T>(name: string, call: (...args: A) => T) => (...args: A): T => (asked.push(name), call(...args));
    store = { ...real, getBytes: noted('getBytes', real.getBytes), head: noted('head', real.head), presignGet: noted('presignGet', real.presignGet) };
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  const browser = (options: BrowserOptions = {}): Browser => site.browser({ store, games: [GAME], ...options });
  async function person(email: string, name?: string): Promise<Browser> {
    const who = browser();
    await who.signIn(email);
    if (name) assert.equal((await who.send('PUT', '/api/me/name', { name })).status, 200);
    return who;
  }
  const userId = async (email: string): Promise<string> => (await accountOf(site.pool, email))!.userId;
  /** The server of the game, at another network than the people. */
  const gameAt = (options: BrowserOptions = {}, game: Game = GAME, secret?: string) => testGame(ORIGIN, (request) => browser({ ip: '198.51.100.1', ...options }).fetch(request), game, secret);
  const game = gameAt();

  async function upload(who: Browser, object: object, to?: string): Promise<string> {
    const zip = zipOf(object);
    const { body } = await who.send('POST', '/api/uploads', { bytes: zip.length, sha256: sha256(zip), confirmation: CONFIRMATION, ...(to ? { object: to } : {}) });
    await who.fetch(new Request(`${ORIGIN}${String(body.url)}`, { method: 'PUT', headers: body.headers as Record<string, string>, body: zip as Uint8Array<ArrayBuffer> }));
    const checked = await who.send('POST', '/api/uploads/check', { id: body.id });
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    await who.settled();
    return String(checked.body.object);
  }

  const queryOf = (address: string): Record<string, string> => Object.fromEntries(new URL(address).searchParams);
  /** As the page does: asks what the game wants, and says yes. */
  async function yes(who: Browser, { address }: Pick<Started, 'address'>): Promise<string> {
    const shown = await who.send('GET', `/api/connect${new URL(address).search}`);
    assert.equal(shown.status, 200, JSON.stringify(shown.body));
    const answer = await who.send('POST', '/api/connect', { ...queryOf(address), person: (shown.body.person as { id: string }).id });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return String(answer.body.address);
  }
  async function connect(who: Browser, with_ = game): Promise<{ key: string; connection: string }> {
    const started = with_.start();
    const answer = await with_.back(await yes(who, started), started);
    const body = (await answer.json()) as { access_token: string; connection: string };
    assert.equal(answer.status, 200, JSON.stringify(body));
    return { key: body.access_token, connection: body.connection };
  }
  const read = async (key: string, etag?: string, with_ = game): Promise<{ status: number; etag: string; body: OwnObjectsAnswer; headers: Headers }> => {
    const answer = await with_.objects(key, etag);
    return { status: answer.status, etag: answer.headers.get('etag') ?? '', body: (answer.status === 304 ? undefined : await answer.json()) as OwnObjectsAnswer, headers: answer.headers };
  };
  const refusal = async (answer: Response): Promise<[number, unknown]> => [answer.status, await answer.json()];
  const GRANT = [400, { error: 'invalid_grant' }];
  const dead = async (key: string, why: string, with_ = game): Promise<void> => {
    const answer = await with_.objects(key);
    assert.deepEqual(await refusal(answer), [401, { error: 'invalid_token' }], why);
    assert.equal(answer.headers.get('www-authenticate'), 'Bearer error="invalid_token"');
  };
  const rows = async (table: string): Promise<number> => (await site.pool.query(`select 1 from ${table}`)).rowCount!;

  test('the whole way: the yes, the key, the objects with their files, and no word about the person', async () => {
    const author = await person(P1, 'Person One');
    const object = await upload(author, placed('made-up-bench'));
    await upload(author, { ...record, id: 'nowhere-bench' });
    const started = game.start('a state with & = + % ä /');
    const shown = await author.send('GET', `/api/connect${new URL(started.address).search}`);
    assert.equal(shown.body.game, 'Test Game');
    assert.equal((shown.body.person as { name: string }).name, 'Person One');
    const address = await yes(author, started);
    const url = new URL(address);
    assert.equal(url.origin + url.pathname, 'https://game.example.test/workshop/back');
    assert.deepEqual([...url.searchParams.keys()], ['from', 'code', 'state']);
    assert.equal(url.searchParams.get('state'), started.state);

    const answer = await game.back(address, started);
    const token = (await answer.json()) as Record<string, string>;
    assert.deepEqual(Object.keys(token).sort(), ['access_token', 'connection', 'scope', 'token_type']);
    assert.deepEqual([token.token_type, token.scope, answer.headers.get('cache-control')], ['Bearer', 'objects:read', 'private, no-store']);

    const { status, body, headers } = await read(token.access_token!);
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'private, no-store');
    const { files, hash, ...rest } = body.objects[0]!;
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(rest, { id: object, slug: 'made-up-bench', version: 1, state: 'draft', name: 'Object made-up-bench', kind: 'bench', size: (record as { size: object }).size, place: { map: 'lv95', at: [2650000, 1200000], heading: 90 } });
    assert.deepEqual([body.format, body.version, body.objects.length, body.withoutPlace, body.seconds], ['ymyr-own-objects', 1, 1, 1, 600]);
    assert.deepEqual(Object.keys(files), ['model.glb']);
    const file = new Uint8Array(await (await author.fetch(new Request(files['model.glb']!.url))).arrayBuffer());
    assert.deepEqual([sha256(file), file.length], [files['model.glb']!.sha256, files['model.glb']!.size]);

    const profile = (await profileOf(site.pool, await userId(P1))).id;
    const all = JSON.stringify([token, body, address]);
    for (const word of [P1, 'Person One', profile, await userId(P1), (record as { author: string }).author]) assert.ok(!all.includes(word), word);
    // and the database has neither the code nor the key
    const stored = JSON.stringify([(await site.pool.query('select * from connections')).rows, (await site.pool.query('select * from limits')).rows]);
    for (const secret of [token.access_token!, url.searchParams.get('code')!]) assert.ok(!stored.includes(secret));
  });

  test('the page: who is signed in, no yes without a session, from another site, or for an account that it did not show', async () => {
    const started = game.start();
    const visitor = browser();
    const search = new URL(started.address).search;
    const shown = await visitor.send('GET', `/api/connect${search}`);
    assert.deepEqual([shown.status, shown.body.person], [200, null]);
    const cancel = new URL(String(shown.body.cancel));
    assert.deepEqual([cancel.host, cancel.searchParams.get('error'), cancel.searchParams.get('state'), cancel.searchParams.has('code')], ['game.example.test', 'access_denied', started.state, false]);
    const asked = queryOf(started.address);
    assert.equal((await visitor.send('POST', '/api/connect', asked)).status, 401);
    const author = await person(P1);
    const me = ((await author.send('GET', `/api/connect${search}`)).body.person as { id: string; name: string });
    assert.equal(me.name, P1, 'without a public name, the own address, for the person alone');
    assert.deepEqual((await author.send('POST', '/api/connect', { ...asked, person: me.id }, { origin: 'https://game.example.test' })).body, { problem: 'origin' });
    const other = await person(P2);
    assert.equal((await other.send('POST', '/api/connect', { ...asked, person: me.id })).status, 401, 'another account since');
    assert.equal(await rows('connection_codes'), 0);
    // connected already: a yes is needed again
    await connect(author);
    assert.ok(!('address' in (await author.send('GET', `/api/connect${search}`)).body));
  });

  test('a request that is not right stays on the page and gives no address', async () => {
    const author = await person(P1);
    const good = queryOf(game.start().address);
    const { id } = (await author.send('GET', `/api/connect?${new URLSearchParams(good)}`)).body.person as { id: string };
    const wrong: Record<string, string>[] = [
      { client_id: 'other-game' }, { client_id: '' }, { redirect_uri: 'https://other.example.test/' }, { redirect_uri: `${GAME.redirect}&x=1` }, { redirect_uri: GAME.redirect.replace('https', 'http') },
      { response_type: 'token' }, { code_challenge_method: 'plain' }, { code_challenge: 'short' }, { state: 'x'.repeat(513) },
    ];
    for (const change of wrong) {
      const asked = { ...good, ...change };
      for (const answer of [await author.send('GET', `/api/connect?${new URLSearchParams(asked)}`), await author.send('POST', '/api/connect', { ...asked, person: id })]) assert.deepEqual([answer.status, answer.body], [400, { problem: 'connect' }], JSON.stringify(change));
    }
    for (const missing of ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method']) {
      const { [missing]: _, ...asked } = good;
      assert.equal((await author.send('GET', `/api/connect?${new URLSearchParams(asked)}`)).status, 400, missing);
    }
    assert.equal((await author.send('GET', `/api/connect?${new URLSearchParams(good)}&client_id=${GAME.id}`)).status, 400, 'twice');
    // without a state, none comes back: the game must refuse that itself
    const { state: _, ...without } = good;
    const answer = await author.send('POST', '/api/connect', { ...without, person: id });
    assert.deepEqual([...new URL(String(answer.body.address)).searchParams.keys()], ['from', 'code']);
  });

  test('a code needs the right game, secret, address and proof, and a wrong try uses it up', async () => {
    const author = await person(P1);
    const other: Game = { ...GAME, id: 'other-game' };
    const both = { games: [GAME, other] };
    for (const [why, more] of [['verifier', { code_verifier: 'x'.repeat(43) }], ['address', { redirect_uri: 'https://game.example.test/' }]] as const) {
      const started = game.start();
      const address = await yes(author, started);
      assert.deepEqual(await refusal(await game.back(address, started, more)), GRANT, why);
      assert.deepEqual(await refusal(await game.back(address, started)), GRANT, `${why}: used up`);
    }
    const started = game.start();
    const address = await yes(author, started);
    const wrongSecret = await gameAt({}, GAME, 'wrong').back(address, started);
    assert.match(wrongSecret.headers.get('www-authenticate')!, /^Basic /);
    assert.deepEqual(await refusal(wrongSecret), [401, { error: 'invalid_client' }]);
    assert.deepEqual(await refusal(await gameAt({}, other).back(address, started)), [401, { error: 'invalid_client' }], 'an unknown game');
    assert.deepEqual(await refusal(await gameAt(both, other).back(address, started)), GRANT, 'the code of another game');
    assert.deepEqual(await refusal(await game.back(address, started, { grant_type: 'password' })), [400, { error: 'unsupported_grant_type' }]);
    const code = new URL(address).searchParams.get('code')!;
    for (const fields of [{}, { grant_type: 'authorization_code' }, { grant_type: 'authorization_code', code }] as Record<string, string>[]) assert.deepEqual(await refusal(await game.post('/api/connect/token', fields)), [400, { error: 'invalid_request' }]);
    assert.deepEqual(await refusal(await browser().fetch(new Request(`${ORIGIN}/api/connect/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))), [400, { error: 'invalid_request' }]);
    assert.equal((await game.back(address, started)).status, 200, 'none of these used it up');
  });

  test('a code ends after 60 seconds, and with the next yes', async () => {
    const author = await person(P1);
    const started = game.start();
    const address = await yes(author, started);
    const { rows: codes } = await site.pool.query<{ seconds: number }>('select extract(epoch from ends_at - now())::float8 as seconds from connection_codes');
    assert.ok(codes[0]!.seconds > 50 && codes[0]!.seconds <= 60);
    await site.pool.query("update connection_codes set ends_at = now() - interval '1 second'");
    assert.deepEqual(await refusal(await game.back(address, started)), GRANT);
    const first = game.start();
    const old = await yes(author, first);
    await yes(author, game.start());
    assert.deepEqual(await refusal(await game.back(old, first)), GRANT);
    assert.equal(await rows('connections'), 0);
  });

  test('a code that is used twice ends the key, also at the same moment', async () => {
    const author = await person(P1);
    const started = game.start();
    const address = await yes(author, started);
    const { access_token: key } = (await (await game.back(address, started)).json()) as { access_token: string };
    assert.equal((await read(key)).status, 200);
    assert.deepEqual(await refusal(await gameAt({ games: [GAME, { ...GAME, id: 'other-game' }] }, { ...GAME, id: 'other-game' }).back(address, started)), GRANT);
    assert.equal((await read(key)).status, 200, 'another game ends nothing');
    assert.deepEqual(await refusal(await game.back(address, started)), GRANT);
    await dead(key, 'the code came twice');

    const second = game.start();
    const again = await yes(author, second);
    const answers = await Promise.all(Array.from({ length: 5 }, () => game.back(again, second)));
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 400, 400, 400, 400]);
    assert.equal(await rows('connections'), 0);
  });

  test('one key for a person and a game: a new one ends the old one, and only that', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const other: Game = { ...GAME, id: 'other-game' };
    const both = { games: [GAME, other] };
    const [first, theirs] = [await connect(one), await connect(two)];
    const elsewhere = gameAt(both, other);
    const started = elsewhere.start();
    const second = browser(both);
    second.cookie = one.cookie;
    const answer = (await (await elsewhere.back(await yes(second, started), started)).json()) as { access_token: string };
    const next = await connect(one);
    assert.notEqual(next.connection, first.connection);
    await dead(first.key, 'replaced');
    for (const key of [next.key, theirs.key]) assert.equal((await read(key)).status, 200);
    assert.equal((await read(answer.access_token, undefined, elsewhere)).status, 200);
  });

  test('objects of somebody else never appear', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const mine = await upload(one, placed('bench-one'));
    const theirs = await upload(two, placed('bench-two'));
    const [a, b] = [await connect(one), await connect(two)];
    assert.deepEqual((await read(a.key)).body.objects.map((o) => o.id), [mine]);
    assert.deepEqual((await read(b.key)).body.objects.map((o) => o.id), [theirs]);
    // the key opens nothing else, and a session does not open this
    for (const address of ['/api/me', '/api/drafts', `/api/draft?id=${mine}`, '/api/connections']) assert.ok(!JSON.stringify((await browser().send('GET', address, undefined, { authorization: `Bearer ${a.key}` })).body).includes(mine), address);
    assert.equal((await one.send('GET', '/api/connect/objects')).status, 401);
  });

  test('the person disconnects on the page, and nobody else can', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const { key, connection } = await connect(one);
    const list = (await one.send('GET', '/api/connections')).body.connections as Record<string, string>[];
    assert.deepEqual(list.map(({ id, game: name }) => [id, name]), [[connection, 'Test Game']]);
    assert.ok(Date.parse(list[0]!.createdAt!) && Date.parse(list[0]!.usedAt!));
    assert.ok(!JSON.stringify(list).includes(key));
    assert.deepEqual((await two.send('GET', '/api/connections')).body, { connections: [] });
    await two.send('DELETE', '/api/connections', { id: connection });
    assert.equal((await read(key)).status, 200);
    assert.equal((await browser().send('DELETE', '/api/connections', { id: connection })).status, 401);
    assert.equal((await one.send('DELETE', '/api/connections', { id: connection })).status, 200);
    await dead(key, 'disconnected');
    assert.deepEqual((await one.send('GET', '/api/connections')).body, { connections: [] });
  });

  test('the game gives its key back: only its own, and the answer does not tell if there was one', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const other: Game = { ...GAME, id: 'other-game' };
    assert.deepEqual(await refusal(await gameAt({ games: [GAME, other] }, other).revoke(key)), [200, {}]);
    assert.equal((await gameAt({}, GAME, 'wrong').revoke(key)).status, 401);
    assert.equal((await read(key)).status, 200);
    for (let i = 0; i < 2; i++) assert.deepEqual(await refusal(await game.revoke(key)), [200, {}]);
    await dead(key, 'given back');
    assert.deepEqual((await author.send('GET', '/api/connections')).body, { connections: [] });
  });

  test('blocked: no answer at once, also for a code on its way, and unblocked needs a new connection', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const started = game.start();
    const address = await yes(author, started);
    // whatever is stored
    await site.pool.query('update profiles set blocked = true');
    await dead(key, 'blocked');
    assert.deepEqual(await refusal(await game.back(address, started)), GRANT);
    await site.pool.query('update profiles set blocked = false');
    assert.equal((await read(key)).status, 200);

    await setBlocked(site.pool, await userId(P1), true);
    const blocked = await author.send('POST', '/api/connect', queryOf(started.address));
    assert.equal(blocked.status, 401);
    await setBlocked(site.pool, await userId(P1), false);
    await dead(key, 'unblocked');
    assert.deepEqual(await refusal(await game.back(address, started)), GRANT);
    assert.equal(await rows('connections'), 0);
    await author.signIn(P1);
    assert.equal((await read((await connect(author)).key)).status, 200);
  });

  test('a deleted account: no key and no code stay, also when approved objects do', async () => {
    const author = await person(P1);
    const object = await upload(author, placed('made-up-bench'));
    const { key } = await connect(author);
    await author.send('POST', '/api/draft/review', { id: object, version: 1 });
    await site.pool.query("update reviews set state = 'approved', decided_at = now()");
    await site.pool.query("update objects set slug = 'made-up-bench'");
    assert.equal((await read(key)).body.objects[0]!.state, 'approved');
    const started = game.start();
    const address = await yes(author, started);
    await deleteAccount(site.pool, SECRET, await userId(P1));
    assert.equal(await rows('profiles'), 1, 'the profile stays with the object');
    await dead(key, 'deleted');
    assert.deepEqual(await refusal(await game.back(address, started)), GRANT);
    for (const table of ['connections', 'connection_codes']) assert.equal(await rows(table), 0, table);
  });

  test('a game that is switched off: its key, its secret and its page do nothing', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const games = [{ ...GAME, enabled: false }];
    const off = gameAt({ games });
    await dead(key, 'switched off', off);
    assert.deepEqual(await refusal(await off.revoke(key)), [401, { error: 'invalid_client' }]);
    const page = browser({ games });
    page.cookie = author.cookie;
    assert.deepEqual((await page.send('GET', `/api/connect${new URL(game.start().address).search}`)).body, { problem: 'connect' });
    // the person still sees it, and can end it
    const [listed] = (await page.send('GET', '/api/connections')).body.connections as { id: string }[];
    await page.send('DELETE', '/api/connections', { id: listed!.id });
    assert.equal(await rows('connections'), 0);
  });

  test('180 days without use end a key; the use is written once a day', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const used = async (): Promise<number> => (await site.pool.query<{ at: Date }>('select used_at as at from connections')).rows[0]!.at.getTime();
    const ago = (time: string): Promise<unknown> => site.pool.query(`update connections set used_at = now() - $1::interval`, [time]);
    await ago('23 hours');
    const before = await used();
    await read(key);
    assert.equal(await used(), before);
    await ago('179 days');
    assert.equal((await read(key)).status, 200);
    assert.ok(Date.now() - (await used()) < 60_000);
    await deleteOld(site.pool);
    assert.equal(await rows('connections'), 1);
    await ago('181 days');
    await dead(key, 'not used for long');
    assert.deepEqual((await author.send('GET', '/api/connections')).body, { connections: [] });
    await deleteOld(site.pool);
    assert.equal(await rows('connections'), 0);
  });

  test('nothing new: 304 without the storage. A new place, a new state, a new object: a new etag', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const empty = await read(key);
    assert.deepEqual([empty.body.objects, empty.body.withoutPlace], [[], 0]);
    const object = await upload(author, placed('made-up-bench'));
    const first = await read(key, empty.etag);
    assert.equal(first.status, 200);
    asked.length = 0;
    for (const etag of [first.etag, first.etag.slice(2), `"other", ${first.etag}`]) {
      const same = await read(key, etag);
      assert.deepEqual([same.status, same.etag, same.headers.get('cache-control')], [304, first.etag, 'private, no-store']);
    }
    assert.deepEqual(asked, []);
    assert.equal((await read(key)).etag, first.etag, 'the addresses of the files do not count');
    assert.deepEqual(asked, ['presignGet'], 'and the place comes from the database');

    await upload(author, placed('made-up-bench', 2650100), object);
    const moved = await read(key, first.etag);
    assert.deepEqual([moved.status, moved.body.objects.length, moved.body.objects[0]!.version, moved.body.objects[0]!.place.at[0]], [200, 1, 2, 2650100]);
    await author.send('POST', '/api/draft/review', { id: object, version: 2 });
    const sent = await read(key, moved.etag);
    assert.deepEqual([sent.status, sent.body.objects[0]!.state], [200, 'in-review']);
    await author.send('DELETE', '/api/draft/review', { id: object });
    await author.send('DELETE', '/api/draft', { id: object });
    assert.equal((await read(key, sent.etag)).etag, empty.etag);
  });

  test('refused versions and hidden objects are out, a vehicle has no place to miss, and an old upload is read from the storage once', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const object = await upload(author, placed('made-up-bench'));
    await upload(author, placed('made-up-bench', 2650100), object);
    await author.send('POST', '/api/draft/review', { id: object, version: 2 });
    await site.pool.query("update reviews set state = 'refused', decided_at = now(), reason = 'x'");
    assert.deepEqual((await read(key)).body.objects.map((o) => [o.version, o.state]), [[1, 'draft']]);

    await site.pool.query('update versions set object = null');
    asked.length = 0;
    for (let i = 0; i < 2; i++) assert.equal((await read(key)).body.objects.length, 1);
    assert.deepEqual(asked.filter((name) => name === 'getBytes'), ['getBytes']);

    await site.pool.query("update objects set slug = 'made-up-bench'");
    await site.pool.query("insert into hidings (slug) values ('made-up-bench')");
    assert.deepEqual((await read(key)).body.objects, []);
    await site.pool.query('update hidings set shown_at = now()');
    await site.pool.query("update versions set kind = 'vehicle', object = (object::jsonb - 'place')::text");
    assert.deepEqual([(await read(key)).body.objects, (await read(key)).body.withoutPlace], [[], 0]);
  });

  test('at most 20 objects, the newest first', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    const object = await upload(author, placed('made-up-bench'));
    // copies in the tables: 22 more, each a minute older
    await site.pool.query(
      `with n as (select gen_random_uuid() as o, gen_random_uuid() as v, i from generate_series(1, 22) i),
         os as (insert into objects (id, profile_id) select n.o, x.profile_id from n, objects x where x.id = $1),
         vs as (insert into versions (id, object_id, number, name, kind, bytes, report, confirmation, confirmed_at, created_at, object) select n.v, n.o, 1, 'Copy ' || n.i, x.kind, x.bytes, x.report, x.confirmation, x.confirmed_at, x.created_at - n.i * interval '1 minute', x.object from n, versions x where x.object_id = $1)
       insert into files (version_id, path, key, bytes, sha256) select n.v, f.path, f.key || '-' || n.i, f.bytes, f.sha256 from n, files f`,
      [object],
    );
    const { body } = await read(key);
    assert.deepEqual(body.objects.map((o) => o.name), ['Object made-up-bench', ...Array.from({ length: 19 }, (_, i) => `Copy ${i + 1}`)]);
  });

  test('limits: the rhythm of a game passes, more waits, and wrong secrets do not stop the right one', async () => {
    const author = await person(P1);
    const { key } = await connect(author);
    // every 10 seconds for an hour, in two windows
    assert.ok(RULES.readsPerConnection.every(({ max, seconds }) => max > (2 * seconds) / 10));
    const rules: Rules = { ...RULES, readsPerConnection: [{ max: 2, seconds: 60 }], wrongSecretsPerNetwork: [{ max: 2, seconds: 3600 }], gamesPerNetwork: [{ max: 5, seconds: 3600 }], connectsPerPerson: [{ max: 1, seconds: 3600 }] };
    const strict = gameAt({ rules });
    for (const status of [200, 200]) assert.equal((await read(key, undefined, strict)).status, status);
    const wait = await strict.objects(key);
    assert.ok(Number(wait.headers.get('retry-after')) > 0);
    assert.deepEqual(await refusal(wait), [429, { error: 'temporarily_unavailable' }]);
    for (const status of [401, 401, 401, 401, 401, 429]) assert.equal((await strict.objects('A'.repeat(43))).status, status);

    const wrong = gameAt({ rules }, GAME, 'wrong');
    for (const status of [401, 401, 429]) assert.equal((await wrong.revoke('x')).status, status);
    // (the code of the connection above and the three wrong ones count too)
    for (const status of [200, 429]) assert.equal((await strict.revoke('x')).status, status, 'the right secret, until the limit of all');

    const clicks = browser({ rules });
    clicks.cookie = author.cookie;
    await yes(clicks, game.start());
    const { person: me } = (await clicks.send('GET', `/api/connect${new URL(game.start().address).search}`)).body as { person: { id: string } };
    assert.deepEqual((await clicks.send('POST', '/api/connect', { ...queryOf(game.start().address), person: me.id })).body, { problem: 'wait' });
  });

  test('no code, key, secret, address of a file or person in a log, also when the database breaks', async () => {
    const author = await person(P1, 'Person One');
    await upload(author, placed('made-up-bench'));
    const { key } = await connect(author);
    const started = game.start();
    const address = await yes(author, started);
    await site.pool.query('alter table connections rename to away');
    try {
      assert.deepEqual(await refusal(await game.objects(key)), [500, { error: 'server_error' }]);
      assert.deepEqual(await refusal(await game.back(address, started)), [500, { error: 'server_error' }]);
    } finally {
      await site.pool.query('alter table away rename to connections');
    }
    assert.equal(site.logs.length, 2);
    for (const line of site.logs) assert.match(line, /^\[accounts\] (GET|POST) \/api\/connect\/(objects|token): \w+ 42P01$/);
    assert.equal((await game.back(address, started)).status, 200, 'the error did not use up the code');
  });

  test('without the setting, or without the uploads, all of it is not found', async () => {
    for (const off of [site.browser({ store }), site.browser({ games: [GAME] })]) {
      for (const [method, address] of [['GET', '/api/connect'], ['POST', '/api/connect'], ['GET', '/api/connections'], ['DELETE', '/api/connections'], ['POST', '/api/connect/token'], ['POST', '/api/connect/revoke'], ['GET', '/api/connect/objects']] as const) assert.equal((await off.send(method, address)).status, 404, address);
    }
  });
});
