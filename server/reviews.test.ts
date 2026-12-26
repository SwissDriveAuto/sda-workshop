/** The review with a real Postgres and a folder as storage: every change of state, and who may do it. All people are made up. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { zipSync } from 'fflate';
import { REVIEW_LENGTH } from '../src/name-length.ts';
import { run as objectsCommand } from '../tools/objects/main.ts';
import { publish } from '../tools/objects/publish.ts';
import { folderToChange, type ReleaseStore } from '../tools/objects/release-store.ts';
import { compareReleases, downloadRelease, joined, listReleases, writeRelease } from '../tools/objects/release.ts';
import { planWithdrawal, withdraw } from '../tools/objects/withdraw.ts';
import { readApproved } from '../tools/objects/approved.ts';
import { openSource } from '../tools/objects/release-source.ts';
import { CONFIRMATION } from './confirmation.ts';
import { DRAFTS, DRAWING, RULES } from './limits.ts';
import { openDatabase } from './db.ts';
import { decisionMail } from './mail.ts';
import { migrate, readMigrations } from './migrate.ts';
import { accountOf, deleteAccount, profileOf, setBlocked, setRole, type Role } from './profiles.ts';
import { drawAlone } from '../tools/pictures/object.ts';
import { ownVersionText } from '../src/review-text.ts';
import { PICTURE } from '../src/picture-size.ts';
import { drawPicture, keepPicture } from './pictures.ts';
import { hiddenObjects } from './reports.ts';
import { readReason, versionHash } from './reviews.ts';
import { openStorage, type DraftStore } from './storage.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser } from './test-site.ts';
import { cleanStorage } from './uploads.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const model = readFileSync(path.join(BENCH, 'model.glb'));
const record = JSON.parse(readFileSync(path.join(BENCH, 'object.json'), 'utf8')) as object;
const benchZip = (change: object = {}): Uint8Array => zipSync({ 'object.json': Buffer.from(JSON.stringify({ ...record, id: 'made-up-bench', ...change })), 'model.glb': model, 'source/note.txt': randomBytes(20) });
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const M1 = 'moderator-1@example.test';
const M2 = 'moderator-2@example.test';

test('the hash of a version names every file, in any order', () => {
  const [a, b] = [{ path: 'a', sha256: '1' }, { path: 'b', sha256: '2' }];
  assert.equal(versionHash([a, b]), versionHash([b, a]));
  for (const other of [[a], [a, { ...b, sha256: '3' }], [a, { ...b, path: 'c' }]]) assert.notEqual(versionHash(other), versionHash([a, b]));
});

test('the text for the author', () => {
  assert.equal(readReason('  Too high.\r\nMake it 1 m.\u0000\u202e '), 'Too high.\nMake it 1 m.');
  for (const none of ['', ' \n ', undefined, 7, 'x'.repeat(REVIEW_LENGTH + 1)]) assert.equal(readReason(none), undefined);
});

describe('reviews', { skip }, () => {
  const site = testSite();
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-reviews-'));
  let folder = '';
  let store: DraftStore;
  beforeEach(() => {
    folder = mkdtempSync(path.join(root, 'storage-'));
    store = openStorage({ folder }, 'for the addresses');
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  const profile = async (email: string) => profileOf(site.pool, (await accountOf(site.pool, email))!.userId);
  async function person(email: string, role: Role = 'contributor', options: Parameters<typeof site.browser>[0] = {}): Promise<Browser> {
    const browser = site.browser({ store, ...options });
    await browser.signIn(email);
    if (role !== 'contributor') await setRole(site.pool, (await profile(email)).id, role, null);
    site.mails = [];
    return browser;
  }
  /** A new draft, or a new version of `object`. */
  async function draft(who: Browser, zip = benchZip(), object?: string): Promise<string> {
    const { body, status } = await who.send('POST', '/api/uploads', { bytes: zip.length, sha256: sha256(zip), confirmation: CONFIRMATION, ...(object ? { object } : {}) });
    assert.equal(status, 201, JSON.stringify(body));
    await who.fetch(new Request(`${ORIGIN}${String(body.url)}`, { method: 'PUT', headers: body.headers as Record<string, string>, body: zip as Uint8Array<ArrayBuffer> }));
    const checked = await who.send('POST', '/api/uploads/check', { id: body.id });
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    await who.settled();
    return String(checked.body.object);
  }
  const submit = (who: Browser, id: string, version = 1) => who.send('POST', '/api/draft/review', { id, version });
  const waiting = async (who: Browser) => (await who.send('GET', '/api/reviews')).body.waiting as { id: string; own: boolean; update: boolean; number: number; name: string }[];
  const look = async (who: Browser, id: string) => (await who.send('GET', `/api/review?id=${id}`)).body as { hash: string; mayDecide: boolean; before: object[]; files: { path: string; url: string }[] };
  const decideAs = async (who: Browser, id: string, decision: string, reason?: string, hash?: string) => who.send('POST', '/api/review', { id, decision, reason, hash: hash ?? (await look(who, id)).hash });
  /** They are off until a moderator switches them on. */
  const reviewMailsOn = () => site.pool.query('update profiles set wants_review_mails = true');
  const answer = ({ status, body }: { status: number; body: Record<string, unknown> }) => [status, body.problem];
  const stateOf = async (who: Browser, id: string) => ((await who.send('GET', '/api/drafts')).body.drafts as { id: string; state: string | null; approved: number | null }[]).find((d) => d.id === id);
  /** Sent and approved. */
  async function approved(who: Browser, by: Browser, zip = benchZip(), object?: string, version = 1): Promise<string> {
    const id = await draft(who, zip, object);
    assert.deepEqual(answer(await submit(who, id, version)), [200, undefined]);
    assert.deepEqual(answer(await decideAs(by, (await waiting(by)).at(-1)!.id, 'approved')), [200, undefined]);
    await by.settled();
    return id;
  }
  const files = (): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => !name.startsWith('.meta') && statSync(path.join(folder, name)).isFile()).sort();

  test('from the draft to the release: the author, a moderator, and what each sees', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const id = await draft(author);
    assert.deepEqual([(await stateOf(author, id))!.state, (await stateOf(author, id))!.approved], [null, null]);
    assert.deepEqual(await waiting(moderator), [], 'nobody sees a draft');

    assert.equal((await submit(author, id)).status, 200);
    assert.equal((await stateOf(author, id))!.state, 'in-review');
    const [one] = await waiting(moderator);
    assert.deepEqual([one!.own, one!.update, one!.number], [false, false, 1]);
    const seen = await look(moderator, one!.id);
    assert.equal(seen.mayDecide, true);
    assert.deepEqual(seen.files.map((f) => f.path), ['model.glb', 'object.json', 'source/note.txt']);
    assert.equal((await moderator.fetch(new Request(`${ORIGIN}${seen.files[0]!.url}`))).status, 200);
    assert.ok(!JSON.stringify([one, seen]).includes('@'), 'no address');

    assert.equal((await decideAs(moderator, one!.id, 'approved')).status, 200);
    await moderator.settled();
    const after = await stateOf(author, id);
    assert.deepEqual([after!.state, after!.approved], ['approved', 1]);
    assert.deepEqual(await waiting(moderator), []);
    const [mail] = site.mails;
    assert.equal(mail!.to, P1);
    assert.match(mail!.text, /is approved/);
    assert.ok(mail!.text.includes(`${ORIGIN}/my-objects.html#${id}`));
    assert.ok(!mail!.text.includes(M1));

    const { objects, notes } = await readApproved(site.pool, store);
    assert.deepEqual([objects.map((o) => o.object.id), notes], [['made-up-bench'], []]);
  });

  test('needs changes and refused have a text for the author, and the next version has a review of its own', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const id = await draft(author);
    await submit(author, id);
    const first = (await waiting(moderator))[0]!.id;
    for (const none of [undefined, ' ', 'x'.repeat(REVIEW_LENGTH + 1)]) assert.deepEqual(answer(await decideAs(moderator, first, 'needs-changes', none)), [400, 'review-text']);
    assert.deepEqual(answer(await decideAs(moderator, first, 'approve')), [400, 'request']);
    assert.equal((await decideAs(moderator, first, 'needs-changes', 'Too high.\n<b>1 m</b>, please.')).status, 200);
    await moderator.settled();
    assert.match(site.mails[0]!.text, /needs changes[^]*\n> Too high\.\n> <b>1 m<\/b>, please\.\n/);
    const shown = (await author.send('GET', `/api/draft?id=${id}`)).body;
    assert.deepEqual([shown.state, shown.reason], ['needs-changes', 'Too high.\n<b>1 m</b>, please.']);
    assert.deepEqual(answer(await submit(author, id)), [409, 'reviewed'], 'a decision counts for its version');

    await draft(author, benchZip(), id);
    assert.equal((await stateOf(author, id))!.state, null);
    assert.deepEqual(answer(await submit(author, id, 1)), [409, 'newer']);
    assert.equal((await submit(author, id, 2)).status, 200);
    const second = (await waiting(moderator))[0]!;
    assert.deepEqual((await look(moderator, second.id)).before, [{ number: 1, state: 'needs-changes', reason: 'Too high.\n<b>1 m</b>, please.' }]);
    assert.equal((await decideAs(moderator, second.id, 'refused', 'It is a private house.')).status, 200);
    assert.equal((await stateOf(author, id))!.state, 'refused');
    assert.deepEqual((await readApproved(site.pool, store)).objects, []);
  });

  test('the author takes it back, as long as nobody has decided', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const id = await draft(author);
    const back = (who: Browser) => who.send('DELETE', '/api/draft/review', { id });
    assert.deepEqual(answer(await back(author)), [409, 'decided']);
    await submit(author, id);
    assert.deepEqual(answer(await submit(author, id)), [409, 'reviewed']);
    const review = (await waiting(moderator))[0]!.id;
    const { hash } = await look(moderator, review);
    assert.deepEqual(answer(await back(moderator)), [404, 'not-found']);
    assert.equal((await back(author)).status, 200);
    assert.equal((await stateOf(author, id))!.state, null);
    assert.deepEqual(answer(await decideAs(moderator, review, 'approved', undefined, hash)), [404, 'not-found']);

    // a newer version waits for its turn
    await submit(author, id);
    await draft(author, benchZip(), id);
    assert.deepEqual(answer(await submit(author, id, 2)), [409, 'in-review']);
    await back(author);
    assert.equal((await submit(author, id, 2)).status, 200);
    await decideAs(moderator, (await waiting(moderator))[0]!.id, 'approved');
    assert.deepEqual(answer(await back(author)), [409, 'decided']);
  });

  test('who may not: signed out, a contributor, somebody who lost the role, and a blocked one', async () => {
    const [author, other, moderator] = [await person(P1), await person(P2), await person(M1, 'reviewer')];
    const id = await draft(author);
    await submit(author, id);
    const review = (await waiting(moderator))[0]!.id;
    const { hash } = await look(moderator, review);
    const tries = [['GET', '/api/reviews'], ['GET', `/api/review?id=${review}`], ['POST', '/api/review']] as const;
    const body = { id: review, hash, decision: 'approved' };
    for (const [method, address] of tries) {
      assert.deepEqual(answer(await site.browser({ store }).send(method, address, body)), [401, 'signed-out']);
      for (const who of [other, author]) assert.deepEqual(answer(await who.send(method, address, body)), [404, 'not-found'], address);
    }
    assert.deepEqual(answer(await submit(other, id)), [404, 'not-found'], 'the draft of somebody else');
    assert.deepEqual(answer(await site.browser({ store }).send('POST', '/api/draft/review', { id, version: 1 })), [401, 'signed-out']);
    assert.deepEqual(answer(await decideAs(moderator, review, 'approved', undefined, 'f'.repeat(64))), [404, 'not-found'], 'other files than those that were seen');

    await setRole(site.pool, (await profile(M1)).id, 'contributor', null);
    assert.deepEqual(answer(await moderator.send('POST', '/api/review', body)), [404, 'not-found']);
    await setRole(site.pool, (await profile(M1)).id, 'reviewer', null);
    // what a blocked person sent does not wait any more
    await setBlocked(site.pool, (await accountOf(site.pool, P1))!.userId, true);
    assert.deepEqual(await waiting(moderator), []);
    assert.deepEqual(answer(await moderator.send('POST', '/api/review', body)), [404, 'not-found']);
    await setBlocked(site.pool, (await accountOf(site.pool, P1))!.userId, false);
    await setBlocked(site.pool, (await accountOf(site.pool, M1))!.userId, true);
    assert.deepEqual(answer(await moderator.send('POST', '/api/review', body)), [401, 'signed-out']);
    await author.signIn(P1);
    assert.equal((await stateOf(author, id))!.state, 'in-review');
  });

  test('block on the page of a review: for a maintainer, with the effect of the command, and back', async () => {
    const [author, reviewer, maintainer] = [await person(P1), await person(M2, 'reviewer'), await person(M1, 'maintainer')];
    await draft(author, benchZip({ id: 'secret-draft', name: 'Nobody sees this name' }));
    const id = await draft(author);
    await submit(author, id);
    const review = (await waiting(maintainer))[0]!.id;
    const see = async (who: Browser) => (await who.send('GET', `/api/review?id=${review}`)).body as { block?: string };
    const blocked = async (who: Browser) => (await who.send('GET', '/api/reviews')).body.blocked as { id: string; name: string | null; objects: string[]; waiting: number }[] | undefined;
    const account = (await profile(P1)).id;
    assert.deepEqual([(await see(maintainer)).block, (await see(reviewer)).block], [account, undefined]);
    assert.deepEqual([await blocked(maintainer), await blocked(reviewer)], [[], undefined]);
    assert.deepEqual(answer(await reviewer.send('POST', '/api/block', { account, blocked: true })), [404, 'not-found']);

    assert.equal((await maintainer.send('POST', '/api/block', { account, blocked: true })).status, 200);
    assert.deepEqual(await waiting(maintainer), [], 'out of the queue');
    assert.equal((await maintainer.send('GET', `/api/review?id=${review}`)).status, 404);
    assert.equal((await author.send('GET', '/api/drafts')).status, 401);
    const [one, ...more] = (await blocked(maintainer))!;
    assert.deepEqual([one!.id, one!.name, one!.waiting, more.length], [account, null, 1, 0]);
    assert.equal(one!.objects.length, 1);
    const said = JSON.stringify((await maintainer.send('GET', '/api/reviews')).body);
    assert.ok(!said.includes('@') && !said.includes('Nobody sees'), 'no address, and no draft');

    assert.equal((await maintainer.send('POST', '/api/block', { account, blocked: false })).status, 200);
    assert.deepEqual([(await waiting(maintainer)).map((r) => r.id), await blocked(maintainer)], [[review], []]);
    const { rows } = await site.pool.query('select blocked, changed_by from block_changes order by id');
    const by = (await profile(M1)).id;
    assert.deepEqual(rows, [{ blocked: true, changed_by: by }, { blocked: false, changed_by: by }]);
  });

  test('block: a reviewer too, but never a maintainer and never the own account', async () => {
    const [first, second, reviewer] = [await person(M1, 'maintainer'), await person(M2, 'maintainer'), await person(P1, 'reviewer')];
    const see = async (who: Browser) => {
      const id = await draft(who, benchZip({ id: `bench-${randomBytes(3).toString('hex')}` }));
      await submit(who, id);
      const { rows } = await site.pool.query<{ id: string }>('select id from reviews where object_id = $1', [id]);
      return (await first.send('GET', `/api/review?id=${rows[0]!.id}`)).body.block;
    };
    assert.deepEqual([await see(first), await see(second)], [undefined, undefined]);
    for (const email of [M1, M2]) assert.deepEqual(answer(await first.send('POST', '/api/block', { account: (await profile(email)).id, blocked: true })), [403, 'maintainer']);
    const account = await see(reviewer);
    assert.equal(account, (await profile(P1)).id);
    assert.equal((await first.send('POST', '/api/block', { account, blocked: true })).status, 200);
    assert.equal((await reviewer.send('GET', '/api/reviews')).status, 401);
  });

  test('switched off with the uploads', async () => {
    const off = site.browser();
    for (const [method, address] of [['GET', '/api/reviews'], ['GET', '/api/review'], ['POST', '/api/review'], ['POST', '/api/draft/review'], ['DELETE', '/api/draft/review']] as const) assert.equal((await off.send(method, address)).status, 404);
  });

  test('nobody decides about an own object, except the only maintainer', async () => {
    const own = async (who: Browser): Promise<string> => {
      const id = await draft(who, benchZip({ id: `bench-${randomBytes(3).toString('hex')}` }));
      await submit(who, id);
      return (await waiting(who)).find((r) => r.own)!.id;
    };
    const reviewer = await person(M1, 'reviewer');
    const mine = await own(reviewer);
    assert.equal((await look(reviewer, mine)).mayDecide, false);
    for (const decision of ['approved', 'needs-changes', 'refused']) assert.deepEqual(answer(await decideAs(reviewer, mine, decision, 'x')), [403, 'own'], 'also without any maintainer');

    const first = await person(P1, 'maintainer');
    const theirs = await own(first);
    await setRole(site.pool, (await profile(M1)).id, 'maintainer', null);
    assert.equal((await look(first, theirs)).mayDecide, false);
    assert.deepEqual(answer(await decideAs(first, theirs, 'approved')), [403, 'own']);
    // one who is blocked cannot decide, so the other one is alone again
    await setBlocked(site.pool, (await accountOf(site.pool, M1))!.userId, true);
    assert.equal((await look(first, theirs)).mayDecide, true);
    assert.equal((await decideAs(first, theirs, 'approved')).status, 200);
  });

  test('two moderators at the same time: the first decision counts, and the second one hears it', async () => {
    const [author, one, two] = [await person(P1), await person(M1, 'reviewer'), await person(M2, 'maintainer')];
    const id = await draft(author);
    await submit(author, id);
    const review = (await waiting(one))[0]!.id;
    const answers = await Promise.all([decideAs(one, review, 'approved'), decideAs(two, review, 'refused', 'No.')]);
    assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(answers.find(({ status }) => status === 409)!.body.problem, 'decided');
    await Promise.all([one.settled(), two.settled()]);
    assert.equal(site.mails.length, 1);
    assert.equal((await stateOf(author, id))!.state, answers[0]!.status === 200 ? 'approved' : 'refused');
  });

  test('an approved object keeps its id, and no other object gets it', async () => {
    const [author, other, moderator] = [await person(P1), await person(P2), await person(M1, 'reviewer')];
    // both wait with the same id
    const [id, twin] = [await draft(author), await draft(other)];
    await submit(author, id);
    await submit(other, twin);
    const [first, second] = await waiting(moderator);
    assert.equal((await decideAs(moderator, first!.id, 'approved')).status, 200);
    assert.deepEqual(answer(await decideAs(moderator, second!.id, 'approved')), [409, 'object-id-taken']);
    assert.equal((await stateOf(other, twin))!.state, 'in-review');
    assert.equal((await decideAs(moderator, second!.id, 'needs-changes', 'Another id, please.')).status, 200);
    await draft(other, benchZip(), twin);
    assert.deepEqual(answer(await submit(other, twin, 2)), [409, 'object-id-taken']);

    await draft(author, benchZip({ id: 'another-bench' }), id);
    assert.deepEqual(answer(await submit(author, id, 2)), [409, 'object-id']);
  });

  test('a mail is plain text, and the name of the object stays on its line', () => {
    const mail = decisionMail(P1, { name: '<b>Bench</b>\u202e', number: 2 }, 'needs-changes', 'One.\nTwo.', 'https://workshop.example.test/x');
    assert.deepEqual(Object.keys(mail), ['to', 'subject', 'text']);
    assert.match(mail.text, /^Your object: <b>Bench<\/b> \(version 2\)\n/);
    assert.match(mail.text, /\n> One\.\n> Two\.\n/);
    assert.doesNotMatch(mail.subject, /Bench/);
  });

  test('a new version of an approved object: the old one stays in the release until the new one is approved', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const id = await approved(author, moderator);
    const names = async (): Promise<string[]> => (await readApproved(site.pool, store)).objects.map((o) => o.object.name);
    const [before] = await names();
    await draft(author, benchZip({ name: 'A better bench' }), id);
    await submit(author, id, 2);
    const [again] = await waiting(moderator);
    assert.equal(again!.update, true);
    assert.deepEqual(await names(), [before]);
    await decideAs(moderator, again!.id, 'needs-changes', 'Not yet.');
    assert.deepEqual(await names(), [before]);
    const now = await stateOf(author, id);
    assert.deepEqual([now!.state, now!.approved], ['needs-changes', 1]);
    await approved(author, moderator, benchZip({ name: 'The best bench' }), id, 3);
    assert.deepEqual(await names(), ['The best bench']);
  });

  test('approved versions take no space, and stay when the author deletes the rest', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const id = await approved(author, moderator);
    const used = async () => (await author.send('GET', '/api/drafts')).body.used;
    assert.deepEqual(await used(), { drafts: 0, bytes: 0 });
    const remove = () => author.send('DELETE', '/api/draft', { id });
    assert.deepEqual(answer(await remove()), [409, 'approved']);
    const kept = files();
    await draft(author, benchZip(), id);
    await submit(author, id, 2);
    assert.equal((await remove()).status, 200);
    await author.settled();
    await site.pool.query('update removals set not_before = now()');
    await cleanStorage({ pool: site.pool, store });
    assert.deepEqual(files(), kept);
    assert.deepEqual(await waiting(moderator), []);
    assert.equal((await stateOf(author, id))!.approved, 1);
    assert.ok(DRAFTS.objects > 0);
  });

  test('the gallery shows what a release takes: the newest approved version, never a draft or a hidden one', async () => {
    const [author, moderator, visitor] = [await person(P1), await person(M1, 'maintainer'), site.browser({ store })];
    const gallery = async () => (await visitor.send('GET', '/api/objects')).body.objects as Record<string, unknown>[];
    const shown = (id = 'made-up-bench', who = visitor) => who.send('GET', `/api/object?id=${id}`);
    const inRelease = async () => (await readApproved(site.pool, store, [], await hiddenObjects(site.pool))).objects.map(({ object: o }) => ({ id: o.id, name: o.name, author: o.author }));
    const same = async () => {
      const list = (await gallery()).map(({ id, name, author: by }) => ({ id, name, author: by }));
      assert.deepEqual(list, await inRelease());
      return list;
    };
    await draft(author);
    assert.deepEqual(await same(), []);
    assert.deepEqual(answer(await shown()), [404, 'not-found']);

    const id = await approved(author, moderator, benchZip({ name: 'First', author: 'Made-up Person', real: true, place: { map: 'lv95', at: [2600000, 1200000], heading: 5, height: 500 } }));
    assert.deepEqual(await same(), [{ id: 'made-up-bench', name: 'First', author: 'Made-up Person' }]);
    assert.deepEqual((await gallery())[0]!.place, { map: 'lv95', at: [2600000, 1200000], heading: 5 });
    // a newer version waits, and one that needs changes: the approved one stays
    await draft(author, benchZip({ name: 'Second' }), id);
    assert.equal((await submit(author, id, 2)).status, 200);
    assert.equal((await same())[0]!.name, 'First');
    const { body } = await shown();
    assert.equal((body.object as { name: string }).name, 'First');
    const names = (body.files as { path: string; url: string }[]).map((file) => file.path);
    assert.deepEqual(names, ['model.glb'], 'neither the notes in source/ nor the object.json with the real author');
    const file = await visitor.fetch(new Request(`${ORIGIN}${(body.files as { url: string }[])[0]!.url}`));
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), model);
    await decideAs(moderator, (await waiting(moderator))[0]!.id, 'approved');
    assert.equal((await same())[0]!.name, 'Second');

    await moderator.send('POST', '/api/reports', { object: 'made-up-bench', action: 'hide', newest: 0 });
    assert.deepEqual(await same(), []);
    for (const who of [visitor, author]) assert.deepEqual(answer(await shown(undefined, who)), [404, 'not-found']);
    assert.equal((await shown(undefined, moderator)).body.hidden, true);
    await moderator.send('POST', '/api/reports', { object: 'made-up-bench', action: 'show', newest: 0 });
    assert.equal((await author.send('DELETE', '/api/me')).status, 200);
    assert.deepEqual(await same(), [{ id: 'made-up-bench', name: 'Second', author: 'Anonymous contributor' }]);
    assert.doesNotMatch(JSON.stringify((await shown()).body), /Made-up Person/);
    for (const bad of ['', '../x', id]) assert.equal((await shown(encodeURIComponent(bad))).status, 404, bad);
  });

  test('the picture: drawn after the approval, only for the gallery, and gone with the object', async () => {
    const [author, moderator, visitor] = [await person(P1), await person(M1, 'maintainer', { draw: drawPicture }), site.browser({ store })];
    const picture = async () => ((await visitor.send('GET', '/api/objects')).body.objects as { picture: string | null }[])[0]?.picture;
    await approved(author, moderator);
    await moderator.settled();
    const address = await picture();
    const file = await visitor.fetch(new Request(`${ORIGIN}${address}`));
    assert.equal(file.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), await drawAlone(model), 'the same as in the build');
    assert.equal((await site.pool.query("select 1 from removals where key like 'pictures/%'")).rowCount, 0);
    await moderator.send('POST', '/api/reports', { object: 'made-up-bench', action: 'hide', newest: 0 });
    assert.equal(await picture(), undefined);
    assert.deepEqual(site.logs, []);
  });

  test('the list signs the address of a picture once, not for every visitor', async () => {
    let signed = 0;
    const counting: DraftStore = { ...store, presignGet: (key, seconds) => (signed += Number(key.startsWith('pictures/')), store.presignGet(key, seconds)) };
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer', { draw: async () => drawAlone(model) })];
    await approved(author, moderator);
    const visitor = site.browser({ store: counting });
    const picture = async () => ((await visitor.send('GET', '/api/objects')).body.objects as { picture: string | null }[])[0]!.picture;
    const first = await picture();
    assert.ok(first);
    assert.deepEqual([await picture(), signed], [first, 1]);
  });

  test('the list of the gallery is kept for some seconds, for all who ask', async ({ mock }) => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const query = mock.method(site.pool, 'query');
    const reads = () => query.mock.calls.filter(({ arguments: [text] }) => /decided_at desc limit/.test(String(text))).length;
    const names = async (gallerySeconds?: number) => ((await site.browser({ store, ...(gallerySeconds ? { gallerySeconds } : {}) }).send('GET', '/api/objects')).body.objects as { id: string }[]).map(({ id }) => id);
    assert.deepEqual([await names(60), ...(await Promise.all([names(60), names(60)]))], [[], [], []]);
    assert.equal(reads(), 1);
    await approved(author, moderator);
    assert.deepEqual([await names(60), reads()], [[], 1]);
  });

  test('without a picture the approval counts all the same, and the daily cleaning tries again', async () => {
    const good = await drawAlone(model);
    const wrong = Buffer.from(good);
    wrong.writeUInt32BE(PICTURE.width + 1, 16);
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer', { draw: () => Promise.reject(new Error('it broke')) })];
    await approved(author, moderator);
    await moderator.settled();
    const list = async () => (await author.send('GET', '/api/objects')).body.objects as { picture: string | null }[];
    assert.deepEqual((await list()).map((o) => o.picture), [null]);
    assert.deepEqual(site.logs, ['[accounts] drawing a picture: Error']);
    const secret = 'a secret of the timer';
    const clean = async (draw: () => Promise<unknown>) => {
      const timer = site.browser({ store, draw, cleaning: { secret, store } });
      return (await timer.fetch(new Request(`${ORIGIN}/api/clean`, { headers: { authorization: `Bearer ${secret}` } }))).json() as Promise<{ pictures: object }>;
    };
    for (const bad of [undefined, 'x', new Uint8Array(100), wrong, good.subarray(0, -20), Buffer.concat([good, new Uint8Array(DRAWING.bytes)])]) assert.deepEqual((await clean(async () => bad)).pictures, { drawn: 0, failed: 1 });
    assert.deepEqual(files().filter((name) => name.includes('pictures')), []);
    assert.deepEqual((await clean(async () => good)).pictures, { drawn: 1, failed: 0 });
    assert.deepEqual((await clean(async () => good)).pictures, { drawn: 0, failed: 0 });
    assert.ok((await list())[0]!.picture);
    assert.equal(files().filter((name) => name.includes('pictures')).length, 1);
  });

  test('two drawings of one picture at the same moment: one stays, and the other goes away', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    await approved(author, moderator);
    await moderator.settled();
    const { rows } = await site.pool.query<{ id: string }>('select id from reviews');
    const good = await drawAlone(model);
    await Promise.all([1, 2].map(() => keepPicture({ pool: site.pool, store, draw: async () => good }, rows[0]!.id)));
    await cleanStorage({ pool: site.pool, store });
    assert.equal(files().filter((name) => name.includes('pictures')).length, 1);
    await keepPicture({ pool: site.pool, store, draw: () => assert.fail('it has one') }, rows[0]!.id);
  });

  test('without the account and its name, the text of the licence is new for own work, and changes one line in a work made from others', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const source = { use: 'model', title: 'A bench', author: 'Person Two', url: 'https://example.test/', licence: 'MIT' };
    const works = {
      'own-bench': { change: { licence: 'CC-BY-4.0', sources: [] }, text: 'Written by Made-up Person at home\n' },
      'made-bench': { change: { licence: 'MIT', sources: [source] }, text: 'Copyright (c) 2020 Person Two\nCopyright (c) 2026 Made-up Person\n' },
    };
    for (const [id, { change, text }] of Object.entries(works)) await approved(author, moderator, zipSync({ 'object.json': Buffer.from(JSON.stringify({ ...record, id, author: 'Made-up Person', ...change })), 'model.glb': model, 'LICENSE.txt': Buffer.from(text) }));
    const page = async (id: string, from = store) => {
      const visitor = site.browser({ store: from });
      const { status, body } = await visitor.send('GET', `/api/object?id=${id}`);
      assert.equal(status, 200);
      const file = (body.files as { path: string; url: string; bytes: number; sha256: string }[]).find(({ path: name }) => name === 'LICENSE.txt');
      if (!file) return undefined;
      const text = Buffer.from(await (await visitor.fetch(new Request(`${ORIGIN}${file.url}`))).arrayBuffer());
      assert.deepEqual([text.length, sha256(text)], [file.bytes, file.sha256]);
      return text.toString();
    };
    const licence = (id: string) => `/api/object/licence?id=${id}`;
    assert.equal(await page('own-bench'), works['own-bench'].text);
    assert.deepEqual(answer(await author.send('GET', licence('own-bench'))), [404, 'not-found'], 'only when the file itself may not be shown');
    const target = folderToChange(mkdtempSync(path.join(root, 'releases-')));
    const read: string[] = [];
    const drafts = { head: store.head, getBytes: async (key: string, most: number) => (read.push(key), store.getBytes(key, most)) };
    const run = () => publish({ pool: site.pool, drafts, target, own: [], without: [], yes: true });
    assert.ok((await run()).saved);
    assert.equal((await author.send('DELETE', '/api/me')).status, 200);
    await author.settled();

    const { rows } = await site.pool.query<{ year: number; slug: string; key: string }>("select extract(year from v.created_at at time zone 'UTC')::int as year, o.slug, f.key from versions v join objects o on o.id = v.object_id join files f on f.version_id = v.id where f.path = 'LICENSE.txt'");
    const own = `Copyright (c) ${rows[0]!.year} Anonymous contributor\n\nThis work is licensed under the Creative Commons Attribution 4.0 International License.\nTo view a copy of this license, visit https://creativecommons.org/licenses/by/4.0/\n`;
    const made = 'Copyright (c) 2020 Person Two\nCopyright (c) 2026 Anonymous contributor\n';
    assert.deepEqual([await page('own-bench'), await page('made-bench')], [own, made]);
    const { objects } = await readApproved(site.pool, store);
    assert.deepEqual(objects.map(({ object: o, files: all }) => [o.id, Buffer.from(all.get('LICENSE.txt')!).toString()]).sort(), [['made-bench', made], ['own-bench', own]]);
    read.length = 0;
    const { saved, bad } = await run();
    assert.ok(saved);
    assert.deepEqual(bad, []);
    assert.ok(!read.includes(rows.find(({ slug }) => slug === 'own-bench')!.key), 'the text of the own work is not read');
    assert.equal((await run()).changed, false, 'the same again changes nothing');

    // a storage without these files: the own text needs none, and the page of the other object works without it
    const broken: DraftStore = { ...store, getBytes: async () => assert.fail('the storage is gone') };
    assert.deepEqual([await page('own-bench', broken), await page('made-bench', broken)], [own, undefined]);
    assert.deepEqual(answer(await site.browser({ store: broken }).send('GET', licence('made-bench'))), [404, 'not-found']);
  });

  test('a hidden object is in no release, and comes back when it is shown again', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'maintainer')];
    await approved(author, moderator);
    const inRelease = async () => (await readApproved(site.pool, store, [], await hiddenObjects(site.pool))).objects.map((o) => o.object.id);
    const act = (action: string) => moderator.send('POST', '/api/reports', { object: 'made-up-bench', action, newest: 0 });
    assert.deepEqual(await inRelease(), ['made-up-bench']);
    await act('hide');
    assert.deepEqual(await inRelease(), []);
    await act('show');
    assert.deepEqual(await inRelease(), ['made-up-bench']);
  });

  test('a deleted account: drafts go, approved versions stay, with the name or without it', async () => {
    const moderator = await person(M1, 'reviewer');
    for (const [email, keepName, credit] of [[P1, false, 'Anonymous contributor'], [P2, true, 'Made-up Person']] as const) {
      const author = await person(email);
      await author.send('PUT', '/api/me/name', { name: `Person ${keepName ? 'two' : 'one'}` });
      const slug = `bench-${keepName ? 'two' : 'one'}`;
      const id = await approved(author, moderator, benchZip({ id: slug, author: 'Made-up Person' }));
      await draft(author, benchZip({ id: slug, name: 'A draft' }), id);
      await submit(author, id, 2);
      await draft(author);
      assert.equal((await author.send('GET', '/api/me')).body.approved, true);
      assert.equal((await author.send('DELETE', '/api/me', { keepName })).status, 200);
      await author.settled();
      assert.equal(await accountOf(site.pool, email), undefined);
      const { objects } = await readApproved(site.pool, store);
      assert.deepEqual(objects.find((o) => o.object.id === slug)!.object.author, credit);
    }
    assert.deepEqual(await waiting(moderator), []);
    const { rows } = await site.pool.query("select name, role, anonymous from profiles where user_id is null order by anonymous");
    assert.deepEqual(rows, [{ name: 'Person two', role: 'contributor', anonymous: false }, { name: null, role: 'contributor', anonymous: true }]);
    await site.pool.query('update removals set not_before = now()');
    await cleanStorage({ pool: site.pool, store });
    assert.equal(files().length, 6, 'the files of the two approved versions');
    // the address can come back, as a new person
    assert.deepEqual((await (await person(P1)).send('GET', '/api/drafts')).body.drafts, []);
  });

  test('a decision and the deletion of the draft at the same moment never leave half of it', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    for (let i = 0; i < 5; i++) {
      const id = await draft(author, benchZip({ id: `bench-${i}` }));
      await submit(author, id);
      const review = (await waiting(moderator))[0]!.id;
      const { hash } = await look(moderator, review);
      const [decided, deleted] = await Promise.all([decideAs(moderator, review, 'approved', undefined, hash), author.send('DELETE', '/api/draft', { id })]);
      assert.deepEqual([decided.status, deleted.status], decided.status === 200 ? [200, 409] : [404, 200]);
    }
    assert.deepEqual((await readApproved(site.pool, store)).notes, []);
  });

  test('the mails after a review leave those that are kept for the sign-in, and a gone account gets none', async () => {
    const rules = { ...RULES, mails: [{ max: 4, seconds: 86_400 }], mailsToNew: [{ max: 1, seconds: 86_400 }] };
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer', { rules })];
    await approved(author, moderator, benchZip({ id: 'bench-1' }));
    await approved(author, moderator, benchZip({ id: 'bench-2' }));
    assert.equal(site.mails.length, 1);
    assert.equal(await moderator.code(M1).then((code) => code.length), 6, 'the sign-in works on');
    assert.deepEqual(site.logs.filter((line) => !line.includes('a picture')), []);
  });

  test('an object.json that starts with a mark of its encoding goes the whole way', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    const zip = zipSync({ 'object.json': Buffer.from(`\ufeff${JSON.stringify({ ...record, id: 'made-up-bench' })}`), 'model.glb': model });
    await approved(author, moderator, zip);
    assert.deepEqual((await readApproved(site.pool, store)).objects.map((o) => o.object.id), ['made-up-bench']);
  });

  test('a limit for one person', async () => {
    const author = await person(P1, 'contributor', { rules: { ...RULES, reviewsPerPerson: [{ max: 1, seconds: 60 }] } });
    const id = await draft(author);
    await submit(author, id);
    await author.send('DELETE', '/api/draft/review', { id });
    assert.deepEqual(answer(await submit(author, id)), [429, 'wait']);
  });

  test('the release: with the objects of Git, and nothing that is not the approved version', async () => {
    const [author, moderator] = [await person(P1), await person(M1, 'reviewer')];
    await approved(author, moderator);
    await approved(author, moderator, benchZip({ id: 'second-bench' }));
    const { objects } = await readApproved(site.pool, store);
    const target = mkdtempSync(path.join(root, 'release-'));
    const saved = await writeRelease(target, objects);
    assert.equal(saved.objects, 2);
    assert.deepEqual((await compareReleases(openSource(target))).changes.new, ['made-up-bench', 'second-bench']);
    // the same objects give the same release
    assert.equal((await writeRelease(target, (await readApproved(site.pool, store)).objects)).added, false);

    assert.throws(() => joined(objects.slice(0, 1), objects), /in objects\/ and in an account: made-up-bench\. No release was written/);
    assert.equal(joined(objects.slice(0, 1), objects.slice(1)).length, 2);
    assert.deepEqual((await readApproved(site.pool, store, ['second-bench'])).objects.map((o) => o.object.id), ['made-up-bench']);
    const { rows } = await site.pool.query<{ key: string }>("select f.key from files f join reviews r on r.version_id = f.version_id where f.path = 'model.glb' and r.slug = 'second-bench'");
    await store.put(rows[0]!.key, new Uint8Array(model.length), { contentType: 'model/gltf-binary' });
    await assert.rejects(readApproved(site.pool, store), /second-bench: model\.glb is not the file that was approved/);
    await site.pool.query("update files set sha256 = $1 where key = $2", [sha256(new Uint8Array(model.length)), rows[0]!.key]);
    await assert.rejects(readApproved(site.pool, store), /second-bench: .*not the version that was approved/);
    await deleteAccount(site.pool, SECRET, (await accountOf(site.pool, P1))!.userId);
  });

  describe('publish: one run brings the releases up to date', () => {
    let target: ReleaseStore;
    let author: Browser;
    let moderator: Browser;
    /** What was read from the private storage. */
    let read: string[] = [];
    beforeEach(async () => {
      target = folderToChange(mkdtempSync(path.join(root, 'releases-')));
      [author, moderator] = [await person(P1), await person(M1, 'maintainer')];
      read = [];
    });
    const go = (options: Partial<Parameters<typeof publish>[0]> = {}) => publish({ pool: site.pool, drafts: { head: store.head, getBytes: async (key, most) => (read.push(key), store.getBytes(key, most)) }, target, own: [], yes: true, ...options });
    const source = () => openSource(target.name);
    const count = async () => (await listReleases(source())).length;
    const list = (key: string) => JSON.parse(readFileSync(path.join(target.name, key), 'utf8')) as { objects: string[]; files: unknown[] };
    const act = (action: string, object = 'made-up-bench') => moderator.send('POST', '/api/reports', { object, action, newest: 0 });

    test('approved: a release. Again: nothing is read from the private storage, and nothing written', async () => {
      const id = await approved(author, moderator);
      const dry = await go({ yes: false });
      assert.deepEqual([dry.changed, dry.changes?.new, dry.saved, readdirSync(target.name)], [true, ['made-up-bench'], undefined, []]);
      const first = await go();
      assert.deepEqual([first.changes?.new, first.lists], [['made-up-bench'], ['hidden.json', 'withdrawn.json']]);
      // empty lists, because a storage can answer 403 for a file that is not there
      assert.deepEqual([list('hidden.json').objects, list('withdrawn.json').files], [[], []]);
      read = [];
      const again = await go();
      assert.deepEqual([again.changed, again.saved, read, await count()], [false, undefined, [], 1]);
      await approved(author, moderator, benchZip({ name: 'A better bench' }), id, 2);
      assert.deepEqual((await go()).changes, { new: [], changed: ['made-up-bench'], removed: [] });
      const own = path.join(target.name, 'copy');
      assert.equal((await downloadRelease(source(), own)).objects, 1);
    });

    test('hidden: out of the release and on the list; shown again: back', async () => {
      await approved(author, moderator);
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      await go();
      await act('hide');
      assert.deepEqual([(await go()).changes?.removed, list('hidden.json').objects], [['made-up-bench'], ['made-up-bench']]);
      assert.equal((await go()).changed, false);
      await act('show');
      assert.deepEqual([(await go()).changes?.new, list('hidden.json').objects], [['made-up-bench'], []]);
      // the list also when no release is possible any more
      await act('hide');
      await act('hide', 'second-bench');
      await assert.rejects(go(), /no object for a release/);
      assert.deepEqual(list('hidden.json').objects, ['made-up-bench', 'second-bench']);
    });

    test('a blocked author: left out, and not on the list of the hidden ones', async () => {
      await approved(author, moderator);
      const other = await person(P2);
      await approved(other, moderator, benchZip({ id: 'second-bench' }));
      await go();
      await setBlocked(site.pool, (await accountOf(site.pool, P1))!.userId, true);
      const after = await go();
      assert.deepEqual([after.changes?.removed, list('hidden.json').objects], [['made-up-bench'], []]);
      assert.match(after.notes.join(), /account of the author is blocked: made-up-bench/);
    });

    test('a withdrawn object is left out by itself, and the next releases go on', async () => {
      await approved(author, moderator);
      // (with a model of its own: a withdrawal counts for every object with the same model)
      const other = Buffer.from(model.toString('latin1').replace('"name": "w', '"name": "x'), 'latin1');
      await approved(author, moderator, zipSync({ 'object.json': Buffer.from(JSON.stringify({ ...record, id: 'second-bench' })), 'model.glb': other }));
      await go();
      await withdraw(target, await planWithdrawal(target, 'made-up-bench'), 'faulty file');
      const after = await go();
      assert.deepEqual([after.changes?.removed, (await listReleases(source())).length], [['made-up-bench'], 2]);
      assert.match(after.notes.join(), /model is withdrawn: made-up-bench/);
      assert.equal((await go()).changed, false);
    });

    test('a withdrawal in the middle of a run: no release, and the model does not come back', async () => {
      await approved(author, moderator);
      await go();
      const id = await approved(author, moderator, benchZip({ id: 'second-bench' }));
      const during: ReleaseStore = {
        ...target,
        async put(key, body, options) {
          // the index is the last file before the list of the releases
          if (key.startsWith('releases/')) await withdraw(target, await planWithdrawal(target, 'made-up-bench'), 'faulty file');
          return target.put(key, body, options);
        },
      };
      await assert.rejects(go({ target: during }), /was withdrawn during this run/);
      assert.equal(await count(), 1);
      assert.ok(id);
    });

    /** The names in the storage of the files of an object. */
    const keysOf = async (slug: string, file?: string): Promise<string[]> => (await site.pool.query<{ key: string }>('select f.key from files f join reviews r on r.version_id = f.version_id where r.slug = $1 and ($2::text is null or f.path = $2) order by f.path', [slug, file ?? null])).rows.map(({ key }) => key);
    const listed = () => readFileSync(path.join(target.name, 'releases.json'), 'utf8');

    test('a bad object of an account is left out and named, in each run, and all others go on', async () => {
      for (const id of ['bench-a', 'bench-b', 'bench-c', 'bench-d', 'bench-e', 'bench-f']) await approved(author, moderator, benchZip({ id }));
      await go();
      const lost = await store.getBytes((await keysOf('bench-a', 'model.glb'))[0]!);
      // a lost file, another one, a larger one, one that the standard does not take any more, and no files at all
      await store.remove((await keysOf('bench-a', 'model.glb'))[0]!);
      await store.put((await keysOf('bench-b', 'model.glb'))[0]!, new Uint8Array(model.length), { contentType: 'model/gltf-binary' });
      await store.put((await keysOf('bench-c', 'object.json'))[0]!, new Uint8Array(5000), { contentType: 'application/json' });
      const odd = Buffer.from(JSON.stringify({ ...record, id: 'bench-d', kind: 'a kind that is gone' }));
      const [key] = await keysOf('bench-d', 'object.json');
      await store.put(key!, odd, { contentType: 'application/json' });
      await site.pool.query('update files set sha256 = $2, bytes = $3 where key = $1', [key, sha256(odd), odd.length]);
      const { rows } = await site.pool.query<{ path: string; sha256: string }>("select f.path, f.sha256 from files f join reviews r on r.version_id = f.version_id where r.slug = 'bench-d'");
      await site.pool.query("update reviews set hash = $1 where slug = 'bench-d'", [versionHash(rows)]);
      await site.pool.query("delete from files where version_id = (select version_id from reviews where slug = 'bench-e')");

      await approved(author, moderator, benchZip({ id: 'bench-new' }));
      const dry = await go({ yes: false });
      const after = await go();
      assert.deepEqual([after.changes!.new, after.changes!.removed.sort()], [['bench-new'], ['bench-a', 'bench-b', 'bench-c', 'bench-d', 'bench-e']]);
      assert.deepEqual([dry.bad, dry.changes!.new, dry.changes!.removed], [after.bad, after.changes!.new, after.changes!.removed], 'the dry run says the same');
      const why = Object.fromEntries(after.bad.map((one) => [one.id, one.why]));
      assert.deepEqual(Object.keys(why).sort(), ['bench-a', 'bench-b', 'bench-c', 'bench-d', 'bench-e']);
      for (const [id, text] of [['bench-a', /model\.glb is not the file that was approved, or it is missing/], ['bench-b', /model\.glb is not the file/], ['bench-c', /object\.json is not the file/], ['bench-d', /does not pass the check any more/], ['bench-e', /not the version that was approved/]] as const) assert.match(why[id]!, text);

      const again = await go();
      assert.deepEqual([again.changed, again.bad.length, await count()], [false, 5, 2], 'it is said again, without another release');
      // the file is back: so is the object
      await store.put((await keysOf('bench-a', 'model.glb'))[0]!, lost!, { contentType: 'model/gltf-binary' });
      const back = await go();
      assert.deepEqual([back.changes!.new, back.bad.length], [['bench-a'], 4]);
      // left out by a person: nobody has to look at it any more
      assert.deepEqual((await go({ without: ['bench-b', 'bench-c', 'bench-d', 'bench-e'] })).bad, []);
    });

    test('the same id in objects/ and in an account: the one of objects/ goes on, without reading a file', async () => {
      await approved(author, moderator);
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      const own = (await readApproved(site.pool, store, ['second-bench'])).objects;
      const first = await go({ own });
      assert.deepEqual([first.changes!.new, first.bad], [['made-up-bench', 'second-bench'], [{ id: 'made-up-bench', why: 'the same id is in objects/ too' }]]);
      read = [];
      const again = await go({ own });
      assert.deepEqual([again.changed, again.bad.length, read], [false, 1, []]);
    });

    test('a storage or a database that is down stops everything: no release without its objects', async () => {
      await approved(author, moderator);
      const own = (await readApproved(site.pool, store)).objects.map((one) => ({ ...one, object: { ...one.object, id: 'bench-of-git' } }));
      for (const one of own) one.files = new Map(one.files).set('object.json', Buffer.from(JSON.stringify({ ...record, id: 'bench-of-git' })));
      await go({ own });
      const before = listed();
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      const down = async (): Promise<never> => Promise.reject(new Error('the storage did not answer in time'));
      const [one] = await keysOf('made-up-bench', 'model.glb');
      const cases: [string, Partial<Parameters<typeof publish>[0]>['drafts'], RegExp][] = [
        ['no answer at all', { getBytes: down, head: down }, /did not answer in time/],
        ['no file, only its size', { getBytes: down, head: store.head }, /did not answer in time/],
        ['down for a moment, for one file only', { getBytes: async (key, most) => (key === one ? down() : store.getBytes(key, most)), head: store.head }, /did not answer in time/],
        ['the same, and its size is not to be had', { getBytes: async (key, most) => (key === one ? down() : store.getBytes(key, most)), head: down }, /did not answer in time/],
        ['another bucket, or an empty one', { getBytes: async () => undefined, head: async () => undefined }, /not one of the 6 files.*the storage itself or its settings are wrong/],
      ];
      for (const [name, drafts, why] of cases) {
        for (const yes of [true, false]) await assert.rejects(go({ own, drafts: drafts!, yes }), why, name);
        assert.equal(listed(), before, name);
      }
      await site.pool.query('alter table files rename to files_away');
      try {
        await assert.rejects(go({ own }));
      } finally {
        await site.pool.query('alter table files_away rename to files');
      }
      assert.equal(listed(), before);
      assert.deepEqual((await go({ own })).changes, { new: ['second-bench'], changed: [], removed: [] });
    });

    test('the only object is bad: the last release stays', async () => {
      await approved(author, moderator);
      await go();
      await store.remove((await keysOf('made-up-bench', 'model.glb'))[0]!);
      await site.pool.query("update reviews set object = replace(object, 'made-up-bench', 'other') where slug = 'made-up-bench'");
      await assert.rejects(go(), /no object is left for a release, so the last one stays\. made-up-bench: model\.glb/);
      assert.equal(await count(), 1);
    });

    test('the command: exit code 1 with the name of what was left out, also with --quiet, and the release is made', async (t) => {
      const saved = { ...process.env };
      t.after(() => void (process.env = saved));
      await approved(author, moderator);
      const schema = (await site.pool.query<{ name: string }>('select current_schema() as name')).rows[0]!.name;
      const url = new URL(saved.TEST_DATABASE_URL!);
      url.searchParams.set('options', `-c search_path=${schema}`);
      const command = async (...args: string[]) => {
        process.env = { ...saved, DATABASE_URL: url.href, ACCOUNTS_SECRET: SECRET, SITE_ORIGIN: ORIGIN, UPLOADS_STORAGE: `folder:${folder}`, STORAGE: 'local', LOCAL_STORAGE_DIR: target.name };
        const lines: string[] = [];
        return [await objectsCommand(['publish', '--yes', '--quiet', '--root', path.dirname(BENCH), ...args], (line) => lines.push(line)), lines.join('\n')] as const;
      };
      assert.equal((await command())[0], 0);
      assert.deepEqual(await command(), [0, '']);
      await approved(author, moderator, benchZip({ id: 'park-bench' }));
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      const [code, text] = await command();
      assert.equal(code, 1);
      assert.match(text, /^Left out: park-bench: the same id is in objects\/ too$/m);
      assert.match(text, /second-bench/);
      assert.equal(await count(), 2);
      const [again, short] = await command();
      assert.deepEqual([again, short.split('\n').length, /^Left out: park-bench/.test(short)], [1, 2, true]);
    });

    test('two runs at once: one works, the other one changes nothing', async () => {
      await approved(author, moderator);
      const runs = await Promise.allSettled([go(), go(), go()]);
      const good = runs.filter((r) => r.status === 'fulfilled').length;
      assert.ok(good >= 1);
      for (const r of runs) if (r.status === 'rejected') assert.match(String(r.reason), /another run is at work/);
      assert.equal(await count(), 1);
      assert.equal((await go()).changed, false, 'the lock is gone');
    });

    test('a run that broke before the list of the releases: the next one finishes', async () => {
      await approved(author, moderator);
      const breaks: ReleaseStore = { ...target, put: async (key, body, options) => (key === 'releases.json' ? Promise.reject(new Error('gone')) : target.put(key, body, options)) };
      await assert.rejects(go({ target: breaks }), /gone/);
      assert.deepEqual([await count(), (await go()).saved?.added, await count()], [0, true, 1]);
    });

    test('approved before the database kept the object.json: the files are read, and the release is the same', async () => {
      await approved(author, moderator);
      await go();
      await site.pool.query('update reviews set object = null');
      read = [];
      assert.equal((await go()).changed, false);
      assert.ok(read.length > 0);
    });
  });

  describe('in the games: what the author sees, and one mail', () => {
    let target: ReleaseStore;
    let author: Browser;
    let moderator: Browser;
    beforeEach(async () => {
      target = folderToChange(mkdtempSync(path.join(root, 'releases-')));
      [author, moderator] = [await person(P1), await person(M1, 'maintainer')];
    });
    const go = (options: Partial<Parameters<typeof publish>[0]> = {}) => publish({ pool: site.pool, drafts: store, target, own: [], yes: true, ...options });
    const marks = async () => (await site.pool.query<{ slug: string; number: number; release: string | null; at: Date | null }>('select r.slug, v.number, r.release, r.released_at as at from reviews r join versions v on v.id = r.version_id order by r.slug, v.number')).rows;
    const newest = async () => (await listReleases(openSource(target.name))).at(-1)!.id.slice(0, 8);
    /** The text of a version on the page "My objects". */
    const textOf = async (id: string, version = 1) => ownVersionText((await author.send('GET', `/api/draft?id=${id}&version=${version}`)).body as unknown as Parameters<typeof ownVersionText>[0]);
    const timer = (options: Parameters<typeof site.browser>[0] = {}) => {
      const secret = 'made-up-secret-of-the-timer';
      const browser = site.browser({ store, cleaning: { secret, store }, ...options });
      return async () => (await browser.send('GET', '/api/clean', undefined, { authorization: `Bearer ${secret}` })).body.mails;
    };
    const later = "update reviews set released_at = released_at - interval '3 days'";

    test('the first release of a version is noted, once, and a newer version has a mark of its own', async () => {
      const id = await approved(author, moderator);
      assert.match(await textOf(id), /with the next object release/);
      assert.deepEqual((await go({ yes: false })).marked, ['made-up-bench']);
      assert.equal((await marks())[0]!.release, null, 'a dry run notes nothing');
      assert.deepEqual((await go()).marked, ['made-up-bench']);
      const first = await newest();
      await site.pool.query(later);
      const [before] = await marks();
      assert.equal(before!.release, first);
      assert.match(await textOf(id), new RegExp(`In the objects for the games since ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(before!.at!)}\\.`));

      // a newer one waits: the old one is still in the games
      await draft(author, benchZip({ name: 'A better bench' }), id);
      await submit(author, id, 2);
      assert.deepEqual([(await go()).marked, /games since/.test(await textOf(id)), /waits for a moderator/.test(await textOf(id, 2))], [[], true, true]);
      await decideAs(moderator, (await waiting(moderator))[0]!.id, 'approved');
      assert.deepEqual([/games since/.test(await textOf(id)), /next object release/.test(await textOf(id, 2))], [true, true]);
      // another object makes a release too: the first mark stays
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      assert.deepEqual((await go()).marked, ['made-up-bench', 'second-bench']);
      const after = await marks();
      assert.deepEqual([after[0], after[1]!.release, after[2]!.release], [before, await newest(), await newest()]);
      assert.deepEqual([/newer version/.test(await textOf(id)), /games since/.test(await textOf(id, 2))], [true, true]);
    });

    test('a release without the object notes nothing about it, and a hidden one has its own text', async () => {
      const id = await approved(author, moderator);
      await approved(author, moderator, benchZip({ id: 'second-bench' }));
      await store.remove((await site.pool.query<{ key: string }>("select f.key from files f join reviews r on r.version_id = f.version_id where f.path = 'model.glb' and r.slug = 'second-bench'")).rows[0]!.key);
      const hide = (action: string) => moderator.send('POST', '/api/reports', { object: 'made-up-bench', action, newest: 0 });
      const third = await approved(author, moderator, benchZip({ id: 'third-bench' }));
      await hide('hide');
      assert.deepEqual([(await go()).marked, (await marks()).map(({ release }) => release !== null)], [['third-bench'], [false, false, true]]);
      assert.match(await textOf(id), /A maintainer has hidden/);
      await hide('show');
      assert.deepEqual((await go()).marked, ['made-up-bench']);
      await hide('hide');
      await go();
      assert.match(await textOf(id), /A maintainer has hidden/);
      assert.match(await textOf(third), /games since/);
    });

    test('the marking fails: the release is there, the command says so, and the next run repairs it', async (t) => {
      const saved = { ...process.env };
      t.after(() => void (process.env = saved));
      await approved(author, moderator);
      const url = new URL(saved.TEST_DATABASE_URL!);
      url.searchParams.set('options', `-c search_path=${(await site.pool.query<{ name: string }>('select current_schema() as name')).rows[0]!.name}`);
      const command = async () => {
        process.env = { ...saved, DATABASE_URL: url.href, ACCOUNTS_SECRET: SECRET, SITE_ORIGIN: ORIGIN, UPLOADS_STORAGE: `folder:${folder}`, STORAGE: 'local', LOCAL_STORAGE_DIR: target.name };
        const lines: string[] = [];
        return [await objectsCommand(['publish', '--yes', '--quiet', '--root', path.dirname(BENCH)], (line) => lines.push(line)), lines.join('\n')] as const;
      };
      await site.pool.query("alter table reviews add constraint no_marks check (release is null)");
      const [code, text] = await command();
      assert.deepEqual([code, (await listReleases(openSource(target.name))).length], [1, 1]);
      assert.match(text, /^Error: the database did not note .*no_marks.*The release is complete/m);
      const [again, more] = await command();
      assert.deepEqual([again, more.split('\n').length], [1, 1], 'it is said until it works');
      await site.pool.query('alter table reviews drop constraint no_marks');
      const [repaired, said] = await command();
      assert.equal(repaired, 0);
      assert.match(said, /Noted for the authors, in a release now: made-up-bench/);
      assert.equal((await marks())[0]!.release, await newest());
      assert.deepEqual(await command(), [0, ''], 'without news no word');
    });

    test('without news a run asks the database no more than before', async () => {
      await approved(author, moderator);
      await go();
      const asked: string[] = [];
      const pool = new Proxy(site.pool, { get: (of, name) => (name === 'query' ? (text: string, values?: unknown[]) => (asked.push(text), of.query(text, values)) : name === 'connect' ? () => of.connect() : undefined) });
      const quiet = await go({ pool });
      assert.deepEqual([quiet.changed, quiet.marked, quiet.markProblem, asked.length], [false, [], undefined, 2], 'the hidden ones and the approved ones');
    });

    test('one mail to the author, from the timer of the server', async () => {
      const id = await approved(author, moderator, benchZip({ name: 'A bench' }));
      site.mails = [];
      const ask = timer();
      assert.equal(await ask(), 0, 'not before the release');
      await go();
      assert.deepEqual((await Promise.all([ask(), ask()])).toSorted(), [0, 1], 'twice at the same moment');
      assert.equal(await ask(), 0);
      const [mail] = site.mails;
      assert.deepEqual([site.mails.length, mail!.to, mail!.subject], [1, P1, 'Your object is ready for the games']);
      assert.match(mail!.text, /A bench \(version 1\)[^]*usually within about a day[^]*needs a yes in the game/);
      assert.ok(mail!.text.includes(`${ORIGIN}/my-objects.html#${id}`) && !mail!.text.includes('@'));
    });

    test('no mail for a hidden object, a blocked or a gone author, or after the mails of the day; a mail that fails stops nothing', async () => {
      await approved(author, moderator);
      await go();
      site.mails = [];
      await site.pool.query("insert into hidings (slug) values ('made-up-bench')");
      assert.equal(await timer()(), 0);
      await site.pool.query('delete from hidings');
      const user = (await accountOf(site.pool, P1))!.userId;
      await setBlocked(site.pool, user, true);
      assert.equal(await timer()(), 0);
      await setBlocked(site.pool, user, false);
      await site.pool.query('delete from limits');
      const rules = { ...RULES, mailsToNew: [{ max: 0, seconds: 86_400 }] };
      assert.equal(await timer({ rules })(), 0);
      assert.deepEqual((await site.pool.query("select 1 from limits where key like 'mails%'")).rowCount, 0, 'no use is counted without a mail');
      assert.deepEqual([site.mails, site.logs.filter((line) => line.includes('mail'))], [[], []]);
      assert.equal(await timer({ sendMail: () => Promise.reject(new Error(P1)) })(), 0);
      const said = site.logs.filter((line) => line.includes('mail'));
      assert.deepEqual([said.length, said.join().includes('@')], [1, false]);
      assert.equal(await timer()(), 0, 'once, without another try');
      await site.pool.query('update reviews set release_told_at = null');
      await deleteAccount(site.pool, SECRET, user, true);
      assert.equal(await timer()(), 0);
    });
  });

  describe('a mail to the moderators when an object waits', () => {
    const mailsTo = (email: string) => site.mails.filter((mail) => mail.to === email);

    test('one a day to each, also for two at the same moment, without a name or an address of others', async () => {
      const [author, first, second] = [await person(P1), await person(M1, 'reviewer'), await person(M2, 'maintainer')];
      await reviewMailsOn();
      await author.send('PUT', '/api/me/name', { name: 'Made Up Author' });
      const ids = [await draft(author, benchZip({ id: 'bench-1', name: 'Secret bench' })), await draft(author, benchZip({ id: 'bench-2' }))];
      site.mails = [];
      const answers = await Promise.all(ids.map((id) => submit(author, id)));
      assert.deepEqual(answers.map(({ status }) => status), [200, 200]);
      await author.settled();
      assert.deepEqual(site.mails.map(({ to }) => to).sort(), [M1, M2]);
      for (const { subject, text } of site.mails) {
        assert.match(subject, /^(1 object waits|2 objects wait) for a review in the SDA Workshop$/);
        assert.ok(text.includes(`${ORIGIN}/review.html`) && text.includes(`${ORIGIN}/account.html`));
        assert.doesNotMatch(subject + text, /@|Made Up Author|Secret bench/);
      }
      // the next day
      await site.pool.query('delete from limits');
      site.mails = [];
      await submit(author, await draft(author, benchZip({ id: 'bench-3' })));
      await author.settled();
      assert.deepEqual([mailsTo(M1).length, mailsTo(M2).length], [1, 1]);
      assert.match(mailsTo(M1)[0]!.subject, /^3 objects wait/);
      assert.ok(first && second);
    });

    test('only to one who switched it on; not to the one who sent it, a blocked one or a contributor', async () => {
      const [author, off, blocked] = [await person(P1, 'reviewer'), await person(M1, 'reviewer'), await person(M2, 'reviewer')];
      const other = await person(P2);
      assert.deepEqual((await off.send('GET', '/api/reviews/mails')).body, { on: false }, 'off at first');
      await reviewMailsOn();
      assert.deepEqual(answer(await off.send('PUT', '/api/reviews/mails', { on: 'no' })), [400, 'request']);
      assert.deepEqual((await off.send('PUT', '/api/reviews/mails', { on: false })).body, { on: false });
      assert.deepEqual((await off.send('GET', '/api/reviews/mails')).body, { on: false });
      for (const [method, body] of [['GET'], ['PUT', { on: true }]] as const) assert.deepEqual(answer(await other.send(method, '/api/reviews/mails', body)), [404, 'not-found']);
      await setBlocked(site.pool, (await accountOf(site.pool, M2))!.userId, true);
      assert.ok(blocked);
      await submit(author, await draft(author));
      await author.settled();
      assert.deepEqual(site.mails, []);
      await off.send('PUT', '/api/reviews/mails', { on: true });
      await submit(other, await draft(other, benchZip({ id: 'second-bench' })));
      await other.settled();
      assert.deepEqual(site.mails.map(({ to }) => to).sort(), [M1, P1].sort());
    });

    test('a mail that cannot be sent, and the end of the mails of the day, do not fail the submit', async () => {
      const sendMail = (mail: { to: string }) => (mail.to === M1 ? Promise.reject(new Error(M1)) : Promise.resolve(void site.mails.push(mail as (typeof site.mails)[0])));
      const author = await person(P1);
      for (const email of [M1, M2]) await person(email, 'reviewer');
      await reviewMailsOn();
      const id = await draft(author);
      const breaks = site.browser({ store, sendMail });
      breaks.cookie = author.cookie;
      assert.equal((await submit(breaks, id)).status, 200);
      await breaks.settled();
      assert.equal(mailsTo(M2).length, 1, 'the others get theirs');
      const said = site.logs.filter((line) => line.includes('mail'));
      assert.deepEqual([said.length, said.join().includes('@')], [1, false]);

      await site.pool.query('delete from limits');
      site.mails = [];
      const full = site.browser({ store, rules: { ...RULES, mailsToNew: [{ max: 0, seconds: 86_400 }] } });
      full.cookie = author.cookie;
      assert.equal((await submit(full, await draft(author, benchZip({ id: 'second-bench' })))).status, 200);
      await full.settled();
      assert.deepEqual(site.mails, []);
    });

    /** The daily timer of the server. */
    const remind = async (options: Parameters<typeof site.browser>[0] = {}) => {
      const secret = 'made-up-secret-of-the-timer';
      const browser = site.browser({ store, cleaning: { secret, store }, ...options });
      const { status } = await browser.send('GET', '/api/clean', undefined, { authorization: `Bearer ${secret}` });
      await browser.settled();
      return status;
    };

    test('the reminder of the timer: what waits and the person may decide, and it never fails the cleaning', async () => {
      const [author, off, only] = [await person(P1, 'reviewer'), await person(M1, 'reviewer'), await person(M2, 'maintainer')];
      await submit(author, await draft(author));
      await author.settled();
      await reviewMailsOn();
      await off.send('PUT', '/api/reviews/mails', { on: false });
      assert.equal(await remind({ rules: { ...RULES, mailsToNew: [{ max: 0, seconds: 86_400 }] } }), 200);
      assert.equal(site.mails.length, 0, 'no mails are left for today');
      assert.equal(await remind(), 200);
      assert.deepEqual(site.mails.map(({ to, subject }) => [to, subject.slice(0, 14)]), [[M2, '1 object waits']], 'not to the author, who may not decide it');

      // the only maintainer may decide an own object; with a second maintainer nobody hears of the own one
      await author.send('DELETE', '/api/draft/review', { id: (await waitingObject()) });
      await submit(only, await draft(only, benchZip({ id: 'second-bench' })));
      await only.settled();
      for (const [others, expected] of [['reviewer', [P1, M2]], ['maintainer', [P1]]] as const) {
        await setRole(site.pool, (await profile(P1)).id, others, null);
        await site.pool.query('delete from limits');
        site.mails = [];
        await remind();
        assert.deepEqual(site.mails.map(({ to }) => to).sort(), [...expected].sort(), others);
      }

      await site.pool.query('delete from limits');
      site.logs = [];
      assert.equal(await remind({ sendMail: () => Promise.reject(new Error(P1)) }), 200);
      assert.deepEqual([site.logs.length > 0, site.logs.join().includes('@')], [true, false]);
    });
    const waitingObject = async () => (await site.pool.query<{ id: string }>("select object_id as id from reviews where state = 'in-review'")).rows[0]!.id;

    test('an object that comes just after the mail of the day: the timer of the next day tells it, also some minutes early', async () => {
      const author = await person(P1);
      await person(M1, 'reviewer');
      await reviewMailsOn();
      await submit(author, await draft(author));
      await submit(author, await draft(author, benchZip({ id: 'second-bench' })));
      await author.settled();
      assert.equal(site.mails.length, 1);
      const pass = (time: string) => site.pool.query('update limits set ends_at = ends_at - $1::interval', [time]);
      await pass('19 hours');
      await remind();
      assert.equal(site.mails.length, 1, 'the mail of the day is out');
      await pass('4 hours 30 minutes');
      await remind();
      assert.equal(site.mails.length, 2);
      assert.match(site.mails[1]!.subject, /^2 objects wait/);
      // from timer to timer
      await pass('23 hours 30 minutes');
      await remind();
      assert.equal(site.mails.length, 3);
    });

    test('the answer does not wait for the mail', async () => {
      let send = (): void => undefined;
      const author = await person(P1);
      await person(M1, 'reviewer');
      await reviewMailsOn();
      const id = await draft(author);
      const slow = site.browser({ store, sendMail: () => new Promise((resolve) => (send = resolve)) });
      slow.cookie = author.cookie;
      assert.equal((await submit(slow, id)).status, 200);
      const waits = setInterval(() => send(), 20);
      await slow.settled();
      clearInterval(waits);
    });
  });

  test('versions that were approved before the mark existed get no mail about it, and a migration with a smaller number can come later', async () => {
    const schema = `test_before_${randomBytes(6).toString('hex')}`;
    await site.pool.query(`create schema ${schema}`);
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.searchParams.set('options', `-c search_path=${schema}`);
    const pool = openDatabase(url.href);
    try {
      const all = await readMigrations();
      const before = all.filter(({ name }) => name < '0009');
      await migrate(pool, before);
      await pool.query(`with p as (insert into profiles default values returning id), o as (insert into objects (profile_id) select id from p returning id),
        v as (insert into versions (id, object_id, number, name, kind, bytes, report, confirmation, confirmed_at) select gen_random_uuid(), id, 1, 'x', 'bench', 1, '{}', 1, now() from o returning id, object_id)
        insert into reviews (version_id, object_id, slug, hash, state, decided_at) select id, object_id, 'x', 'x', 'approved', now() from v`);
      const mine = all.filter(({ name }) => name < '0009' || name.startsWith('0010'));
      assert.deepEqual(await migrate(pool, mine), ['0010_in_the_games.sql']);
      assert.deepEqual((await pool.query('select release, release_told_at is not null as told from reviews')).rows, [{ release: null, told: true }]);
      const late = { name: '0009_made_up.sql', sql: 'create table made_up (id integer)' };
      assert.deepEqual(await migrate(pool, [...before, late, ...mine.slice(before.length)]), [late.name]);
    } finally {
      await pool.end();
      await site.pool.query(`drop schema ${schema} cascade`);
    }
  });

  test('the command publish: which settings, and no change without a clear word', async (t) => {
    const saved = { ...process.env };
    const cwd = process.cwd();
    const empty = mkdtempSync(path.join(root, 'cwd-'));
    t.after(() => (process.chdir(cwd), void (process.env = saved)));
    process.chdir(empty);
    const command = async (env: NodeJS.ProcessEnv, ...args: string[]) => {
      process.env = { PATH: saved.PATH, ...env };
      const lines: string[] = [];
      return [await objectsCommand(['publish', '--root', path.dirname(BENCH), ...args], (line) => lines.push(line)), lines.join('\n')] as const;
    };
    const bucket = { S3_ENDPOINT: 'https://storage.example.test', S3_BUCKET: 'releases', S3_PUBLISH_ACCESS_KEY_ID: 'id', S3_PUBLISH_SECRET_ACCESS_KEY: 'made-up' };
    for (const [env, args, why] of [
      [{}, ['--test'], /no file \.env\.test/],
      [{}, ['--test', '--production'], /not both/],
      [{}, ['--storage'], /no option --storage/],
      [bucket, ['--yes'], /Add --test .* or --production/],
      [{ ...bucket, UPLOADS_S3_ENDPOINT: bucket.S3_ENDPOINT, UPLOADS_S3_BUCKET: 'releases' }, [], /private storage of the uploads/],
      [{}, [], /S3_ENDPOINT is not set/],
      [bucket, [], /DATABASE_URL is not set/],
    ] as const) {
      const [code, text] = await command(env, ...args);
      assert.deepEqual([code, why.test(text)], [2, true], text);
    }
  });
});
