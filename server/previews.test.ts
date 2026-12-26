/** The link to a game with a real Postgres and a folder as storage: who can switch it on, what it opens, and when it ends. All people are made up. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { zipSync } from 'fflate';
import { checkFiles } from 'your-map-your-rules/tools/object-check';
import { CONFIRMATION } from './confirmation.ts';
import { PREVIEW_SECONDS, RULES } from './limits.ts';
import { accountOf, deleteAccount, profileOf, setBlocked, setRole } from './profiles.ts';
import { openStorage, type DraftStore } from './storage.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser, type BrowserOptions } from './test-site.ts';
import { cleanStorage } from './uploads.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const model = readFileSync(path.join(BENCH, 'model.glb'));
const record = JSON.parse(readFileSync(path.join(BENCH, 'object.json'), 'utf8')) as object;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
// a round point on the map, no real thing
const PLACED = { ...record, id: 'made-up-bench', name: 'A <b>bench</b>', real: true, place: { map: 'lv95', at: [2650000, 1200000], heading: 90 } };
const zipOf = (object: object = PLACED, more: Record<string, Uint8Array> = {}): Uint8Array => zipSync({ 'object.json': Buffer.from(JSON.stringify(object)), 'model.glb': model, 'source/note.txt': Buffer.from('a note'), ...more });
const M1 = 'moderator-1@example.test';
const DEAD = [404, { problem: 'not-found' }];

interface Shown {
  on: boolean;
  link: string;
  endsAt: string;
  game?: string;
}
interface Opened {
  state: string;
  object: { id: string };
  files: Record<string, { sha256: string; size: number; url: string }>;
}

describe('the link to a game', { skip }, () => {
  const site = testSite();
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-previews-'));
  let store: DraftStore;
  beforeEach(() => void (store = openStorage({ folder: mkdtempSync(path.join(root, 'storage-')) }, 'for the addresses')));
  after(() => rmSync(root, { recursive: true, force: true }));

  const userId = async (email: string): Promise<string> => (await accountOf(site.pool, email))!.userId;
  async function person(email: string, options: BrowserOptions = {}): Promise<Browser> {
    const browser = site.browser({ store, ...options });
    await browser.signIn(email);
    if (email === M1) await setRole(site.pool, (await profileOf(site.pool, await userId(email))).id, 'reviewer', null);
    return browser;
  }
  async function draft(who: Browser, zip = zipOf(), object?: string): Promise<string> {
    const { body } = await who.send('POST', '/api/uploads', { bytes: zip.length, sha256: sha256(zip), confirmation: CONFIRMATION, ...(object ? { object } : {}) });
    await who.fetch(new Request(`${ORIGIN}${String(body.url)}`, { method: 'PUT', headers: body.headers as Record<string, string>, body: zip as Uint8Array<ArrayBuffer> }));
    const checked = await who.send('POST', '/api/uploads/check', { id: body.id });
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    await who.settled();
    return String(checked.body.object);
  }
  const link = (who: Browser, method: string, subject: Record<string, string | number>) =>
    who.send(method, `/api/preview-link${method === 'GET' ? `?${new URLSearchParams(Object.entries(subject).map(([name, value]) => [name, String(value)]))}` : ''}`, subject);
  async function switchOn(who: Browser, subject: Record<string, string | number>): Promise<Shown> {
    const answer = await link(who, 'POST', subject);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return answer.body as unknown as Shown;
  }
  const keyOf = (shown: Shown): string => new URL(shown.link).hash.slice(1);
  /** As a game does: from another site, without a cookie. */
  const ask = (key?: string, method = 'GET', options: BrowserOptions = {}): Promise<Response> =>
    site.browser({ store, ...options }).fetch(new Request(`${ORIGIN}/api/preview`, { method, headers: { origin: 'https://game.example.test', ...(key === undefined ? {} : { authorization: `Bearer ${key}` }) } }));
  const open = async (key?: string): Promise<[number, unknown]> => {
    const answer = await ask(key);
    return [answer.status, await answer.json()];
  };
  async function submitted(author: Browser, moderator: Browser, object: string, version = 1): Promise<string> {
    assert.equal((await author.send('POST', '/api/draft/review', { id: object, version })).status, 200);
    return ((await moderator.send('GET', '/api/reviews')).body.waiting as { id: string }[]).at(-1)!.id;
  }
  async function decide(moderator: Browser, review: string, decision: string): Promise<void> {
    const { hash } = (await moderator.send('GET', `/api/review?id=${review}`)).body;
    assert.equal((await moderator.send('POST', '/api/review', { id: review, hash, decision, reason: 'A made-up reason.' })).status, 200);
    await moderator.settled();
  }

  test('the author switches it on, a game reads the version, and the link stays the same until it is off', async () => {
    const author = await person(P1);
    const record = { ...PLACED, licence: 'MIT', sources: [{ use: 'model', title: 'A made-up bench', author: 'Person One', url: 'https://example.test/bench', licence: 'MIT' }] };
    const object = await draft(author, zipOf(record, { 'LICENSE.txt': Buffer.from('MIT. Person One') }));
    const subject = { object, version: 1 };
    assert.deepEqual((await link(author, 'GET', subject)).body, { on: false });
    const [shown, again] = await Promise.all([switchOn(author, subject), switchOn(author, subject)]);
    assert.deepEqual(again, shown, 'two at the same moment');
    assert.deepEqual((await link(author, 'GET', subject)).body, shown);
    assert.ok(shown.link.startsWith(`${ORIGIN}/api/preview#`));
    assert.ok(!('game' in shown), 'no game in the settings');
    assert.ok(Math.abs(Date.parse(shown.endsAt) - Date.now() - PREVIEW_SECONDS * 1000) < 60_000);
    assert.ok(Buffer.from(keyOf(shown), 'base64url').length * 8 >= 128);

    const [status, body] = await open(keyOf(shown));
    assert.equal(status, 200);
    const { files, ...rest } = body as Opened;
    assert.deepEqual(rest, { format: 'ymyr-object-preview', version: 1, state: 'draft', object: record, seconds: 600 });
    assert.deepEqual(Object.keys(files).sort(), ['LICENSE.txt', 'model.glb'], 'nothing of source/');
    assert.deepEqual([files['model.glb']!.sha256, files['model.glb']!.size], [sha256(model), model.length]);
    const read = new Map<string, Uint8Array>([['object.json', Buffer.from(JSON.stringify(rest.object))]]);
    for (const [name, file] of Object.entries(files)) {
      const bytes = new Uint8Array(await (await author.fetch(new Request(file.url))).arrayBuffer());
      assert.deepEqual([sha256(bytes), bytes.length], [file.sha256, file.size], name);
      read.set(name, bytes);
    }
    assert.deepEqual(checkFiles(read).problems, [], 'enough for the check of the standard');

    assert.deepEqual((await link(author, 'DELETE', subject)).body, { on: false });
    assert.deepEqual(await open(keyOf(shown)), DEAD);
    const fresh = await switchOn(author, subject);
    assert.notEqual(fresh.link, shown.link);
    assert.deepEqual(await open(keyOf(shown)), DEAD, 'the old one stays off');
    assert.equal((await open(keyOf(fresh)))[0], 200);
  });

  test('a moderator gets the same link for the version in review, and only for that', async () => {
    const [author, moderator, other] = [await person(P1), await person(M1), await person(P2)];
    const object = await draft(author);
    const mine = await switchOn(author, { object, version: 1 });
    assert.equal((await link(moderator, 'POST', { object, version: 1 })).status, 404, 'a draft of somebody else');
    const review = await submitted(author, moderator, object);
    assert.deepEqual((await link(moderator, 'GET', { review })).body, mine);
    assert.deepEqual(await switchOn(moderator, { review }), mine);
    assert.equal(((await open(keyOf(mine)))[1] as Opened).state, 'in-review');
    for (const method of ['GET', 'POST', 'DELETE']) {
      for (const subject of [{ review }, { object, version: 1 }] as Record<string, string | number>[]) {
        assert.equal((await link(other, method, subject)).status, 404, method);
        assert.equal((await link(site.browser({ store }), method, subject)).status, 401, method);
      }
      // the author has the own object for it, not the review
      assert.equal((await link(author, method, { review })).status, 404, method);
    }
    assert.equal((await open(keyOf(mine)))[0], 200, 'nobody else could switch it off');
    assert.equal((await link(moderator, 'DELETE', { review })).status, 200);
    assert.deepEqual(await open(keyOf(mine)), DEAD);
    await author.send('DELETE', '/api/draft/review', { id: object });
    assert.equal((await link(moderator, 'POST', { review })).status, 404, 'it does not wait any more');
  });

  test('a key opens one version: no other one, and nothing else of the person', async () => {
    const author = await person(P1);
    const object = await draft(author);
    await draft(author, zipOf({ ...PLACED, name: 'Second version' }), object);
    const another = await draft(author, zipOf({ ...PLACED, id: 'other-bench' }));
    const key = keyOf(await switchOn(author, { object, version: 1 }));
    const [, body] = await open(key);
    assert.equal((body as { object: { name: string } }).object.name, PLACED.name);
    const text = JSON.stringify(body);
    // (the addresses of the files hold the id of the object, which opens nothing)
    for (const secret of [another, 'Second version', 'other-bench', '@', 'note.txt']) assert.ok(!text.includes(secret), secret);
    assert.deepEqual((await link(author, 'GET', { object, version: 2 })).body, { on: false });
    const headers = { authorization: `Bearer ${key}` };
    for (const address of [`/api/draft?id=${object}`, '/api/drafts', '/api/reviews', `/api/preview-link?object=${object}&version=1`]) assert.equal((await site.browser({ store }).send('GET', address, undefined, headers)).status, 401, address);
    for (const [subject, status] of [[{ object, version: 3 }, 404], [{ object }, 400], [{ object, version: 'x' }, 400], [{ object: 'x', version: 1 }, 404], [{}, 400]] as const) assert.equal((await link(author, 'POST', subject)).status, status, JSON.stringify(subject));
  });

  test('unknown, over, off, refused, blocked and deleted: the same answer', async () => {
    const [author, moderator] = [await person(P1), await person(M1)];
    const known = await ask('A'.repeat(43));
    const headers = [...known.headers];
    for (const wrong of [undefined, '', 'x', 'A'.repeat(44), "' or true --"]) assert.deepEqual(await open(wrong), DEAD, wrong);
    const dead = async (key: string, why: string): Promise<void> => {
      const answer = await ask(key);
      assert.deepEqual([[answer.status, await answer.json()], [...answer.headers]], [DEAD, headers], why);
    };
    const rows = async (): Promise<number> => (await site.pool.query('select 1 from previews')).rowCount!;

    const object = await draft(author);
    const subject = { object, version: 1 };
    let key = keyOf(await switchOn(author, subject));
    await cleanStorage({ pool: site.pool, store });
    assert.equal(await rows(), 1, 'the cleaning leaves one that works');
    await site.pool.query("update previews set ends_at = now() - interval '1 second'");
    await dead(key, 'over');
    assert.deepEqual((await link(author, 'GET', subject)).body, { on: false });
    const second = keyOf(await switchOn(author, subject));
    assert.notEqual(second, key);
    await dead(key, 'over, and a new one is there');

    await setBlocked(site.pool, await userId(P1), true);
    await dead(second, 'blocked');
    await cleanStorage({ pool: site.pool, store });
    assert.equal(await rows(), 0, 'the cleaning takes it');
    await setBlocked(site.pool, await userId(P1), false);
    await author.signIn(P1);

    key = keyOf(await switchOn(author, subject));
    await decide(moderator, await submitted(author, moderator, object), 'refused');
    await dead(key, 'refused');
    const refused = await link(author, 'POST', subject);
    assert.deepEqual([refused.status, refused.body.problem], [409, 'decided']);

    await draft(author, zipOf(), object);
    key = keyOf(await switchOn(author, { object, version: 2 }));
    await author.send('DELETE', '/api/draft', { id: object });
    await dead(key, 'the draft is deleted');

    // an approved version stays when the account goes, its link does not
    const [kept, gone] = [await draft(author), await draft(author, zipOf({ ...PLACED, id: 'gone-bench' }))];
    const keys = [keyOf(await switchOn(author, { object: kept, version: 1 })), keyOf(await switchOn(author, { object: gone, version: 1 }))];
    await decide(moderator, await submitted(author, moderator, kept), 'approved');
    assert.equal(((await open(keys[0]))[1] as Opened).state, 'approved');
    await site.pool.query("insert into hidings (slug) values ('made-up-bench')");
    await dead(keys[0]!, 'hidden');
    await link(author, 'DELETE', { object: kept, version: 1 });
    assert.equal((await link(author, 'POST', { object: kept, version: 1 })).status, 404, 'no link that opens nothing');
    assert.equal(await rows(), 1);
    await site.pool.query('update hidings set shown_at = now()');
    keys[0] = keyOf(await switchOn(author, { object: kept, version: 1 }));
    assert.equal((await open(keys[0]))[0], 200);
    await deleteAccount(site.pool, SECRET, await userId(P1));
    for (const each of keys) await dead(each, 'the account is deleted');
  });

  test('without a place there is no link', async () => {
    const author = await person(P1);
    const answer = await link(author, 'POST', { object: await draft(author, zipOf({ ...record, id: 'made-up-bench' })), version: 1 });
    assert.deepEqual([answer.status, answer.body], [409, { problem: 'no-place' }]);
    assert.equal((await site.pool.query('select 1 from previews')).rowCount, 0);
  });

  test('the key is not in the database and in no log, and the address of the game has it behind the #', async () => {
    const author = await person(P1, { gameUrl: 'https://game.example.test/?map=a' });
    const object = await draft(author);
    const shown = await switchOn(author, { object, version: 1 });
    const key = keyOf(shown);
    const game = new URL(shown.game!);
    assert.equal(game.origin + game.pathname + game.search, 'https://game.example.test/?map=a');
    assert.equal(new URLSearchParams(game.hash.slice(1)).get('preview'), shown.link);
    for (const address of [shown.link, shown.game!]) assert.ok(!address.split('#')[0]!.includes(key));
    const { rows } = await site.pool.query('select * from previews');
    assert.ok(!JSON.stringify(rows).includes(key));

    await site.pool.query('alter table files rename to files_away');
    try {
      const answer = await ask(key);
      assert.deepEqual([answer.status, await answer.json()], [500, { problem: 'server' }]);
    } finally {
      await site.pool.query('alter table files_away rename to files');
    }
    assert.match(site.logs.join(), /GET \/api\/preview:/);
    assert.ok(!site.logs.join().includes(key));
    const { rows: counters } = await site.pool.query('select * from limits');
    assert.ok(!JSON.stringify(counters).includes(key));
  });

  test('every page may read this answer, and no other one of the server', async () => {
    const author = await person(P1);
    const object = await draft(author);
    const key = keyOf(await switchOn(author, { object, version: 1 }));
    const cors = (answer: { headers: Headers }): string[] => [...answer.headers.keys()].filter((name) => name.startsWith('access-control-'));
    const before = await ask(undefined, 'OPTIONS');
    assert.deepEqual([before.status, before.headers.get('access-control-allow-origin'), before.headers.get('access-control-allow-methods'), before.headers.get('access-control-allow-headers')], [204, '*', 'GET', 'authorization']);
    for (const each of [key, 'x']) {
      const answer = await ask(each);
      assert.equal(answer.headers.get('access-control-allow-origin'), '*');
      assert.equal(answer.headers.get('cache-control'), 'private, no-store');
      assert.ok(!answer.headers.has('access-control-allow-credentials') && !answer.headers.has('set-cookie'));
    }
    const file = ((await open(key))[1] as Opened).files['model.glb']!.url;
    assert.deepEqual(cors(await author.fetch(new Request(file, { headers: { origin: 'https://game.example.test' } }))), []);
    for (const address of ['/api/me', '/api/drafts', `/api/draft?id=${object}`, `/api/preview-link?object=${object}&version=1`, '/api/nothing']) {
      assert.deepEqual(cors(await author.send('GET', address, undefined, { origin: 'https://game.example.test' })), [], address);
      const asked = await author.fetch(new Request(`${ORIGIN}${address}`, { method: 'OPTIONS', headers: { origin: 'https://game.example.test', 'access-control-request-method': 'GET' } }));
      assert.ok([404, 405].includes(asked.status) && !cors(asked).length, address);
    }
    assert.equal((await ask(key, 'POST')).status, 405);
  });

  test('a limit for each network and for all together, which wrong keys do not use up', async () => {
    const author = await person(P1);
    const key = keyOf(await switchOn(author, { object: await draft(author), version: 1 }));
    const rules = { ...RULES, previewsPerNetwork: [{ max: 3, seconds: 3600 }], previews: [{ max: 2, seconds: 86_400 }] };
    const from = async (ip: string, each: string): Promise<number> => (await ask(each, 'GET', { ip, rules })).status;
    for (const status of [404, 404, 404, 429]) assert.equal(await from('192.0.2.7', 'A'.repeat(43)), status);
    for (const status of [200, 200, 429]) assert.equal(await from('192.0.2.8', key), status);
    const full = await ask(key, 'GET', { ip: '192.0.2.9', rules });
    assert.deepEqual([full.status, full.headers.get('access-control-allow-origin'), full.headers.get('access-control-expose-headers')], [429, '*', 'retry-after']);
    assert.ok(Number(full.headers.get('retry-after')) > 3600);
  });

  test('the links of one person do not use up those of all others', async () => {
    const [one, two] = [await person(P1), await person(P2)];
    const [first, second] = [keyOf(await switchOn(one, { object: await draft(one), version: 1 })), keyOf(await switchOn(one, { object: await draft(one), version: 1 }))];
    const other = keyOf(await switchOn(two, { object: await draft(two), version: 1 }));
    const rules = { ...RULES, previewsPerPerson: [{ max: 2, seconds: 86_400 }], previews: [{ max: 3, seconds: 86_400 }] };
    const statuses: number[] = [];
    for (const key of [first, second, first, second, other, other]) statuses.push((await ask(key, 'GET', { rules })).status);
    assert.deepEqual(statuses, [200, 200, 429, 429, 200, 429], 'a refused request does not count for all');
  });

  test('switched off with the uploads', async () => {
    const off = site.browser();
    for (const [method, address] of [['GET', '/api/preview'], ['GET', '/api/preview-link'], ['POST', '/api/preview-link'], ['DELETE', '/api/preview-link']] as const) assert.equal((await off.send(method, address)).status, 404);
    assert.equal((await off.fetch(new Request(`${ORIGIN}/api/preview`, { method: 'OPTIONS' }))).status, 404);
  });
});
