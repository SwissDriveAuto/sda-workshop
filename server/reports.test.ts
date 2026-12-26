/** Reports, hidden objects and blocks with a real Postgres: every step, who may do it, and that it can be undone. All people are made up. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { REPORT_LENGTH } from '../src/name-length.ts';
import { REPORT_LIST, RULES } from './limits.ts';
import { accountOf, deleteAccount, profileOf, setRole, type Role } from './profiles.ts';
import type { Reported } from './reports.ts';
import type { DraftStore } from './storage.ts';
import { P1, P2, SECRET, skip, testSite, type Browser } from './test-site.ts';

const M1 = 'maintainer-1@example.test';
const M2 = 'maintainer-2@example.test';
/** The uploads are on, and nothing here asks the storage. */
const store = {} as DraftStore;

describe('reports', { skip }, () => {
  const site = testSite();
  const profile = async (email: string) => profileOf(site.pool, (await accountOf(site.pool, email))!.userId);
  async function person(email: string, role: Role = 'contributor'): Promise<Browser> {
    const browser = site.browser({ store, siteObjects: ['park-bench'] });
    await browser.signIn(email);
    if (role !== 'contributor') await setRole(site.pool, (await profile(email)).id, role, null);
    return browser;
  }
  const visitor = (ip = '192.0.2.1') => site.browser({ store, ip });
  const report = (who: Browser, object = 'park-bench', reason = 'broken', words?: string) => who.send('POST', '/api/report', { object, reason, ...(words === undefined ? {} : { words }) });
  const list = async (who: Browser) => (await who.send('GET', '/api/reports')).body.objects as Reported[];
  const act = (who: Browser, action: string, newest: number, object = 'park-bench') => who.send('POST', '/api/reports', { object, action, newest });
  const hidden = async () => (await visitor().send('GET', '/api/hidden')).body.objects;
  const answer = ({ status, body }: { status: number; body: Record<string, unknown> }) => [status, body.problem];
  /** An approved object of an account, without its files. */
  async function approvedOf(email: string, slug: string): Promise<string> {
    const { id } = await profile(email);
    const { rows } = await site.pool.query<{ id: string }>('insert into objects (profile_id, slug) values ($1, $2) returning id', [id, slug]);
    await site.pool.query(
      `with v as (insert into versions (id, object_id, number, name, kind, bytes, report, confirmation, confirmed_at) values (gen_random_uuid(), $1, 1, 'Made-up bench', 'bench', 1, '{"problems":[],"notes":[]}', 1, now()) returning id)
       insert into reviews (version_id, object_id, slug, hash, state, decided_at) select id, $1, $2, 'x', 'approved', now() from v`,
      [rows[0]!.id, slug],
    );
    return id;
  }

  test('a visitor without an account reports, and the maintainer reads it', async () => {
    const maintainer = await person(M1, 'maintainer');
    assert.deepEqual(await list(maintainer), []);
    assert.equal((await report(visitor('192.0.2.77'), 'park-bench', 'rights', ' <b>Mine</b>\r\n\u202eLook. ')).status, 201);
    const author = await person(P1);
    await author.send('PUT', '/api/me/name', { name: 'Person One' });
    assert.equal((await report(author)).status, 201);
    const [one, ...more] = await list(maintainer);
    assert.deepEqual(more, []);
    assert.deepEqual([one!.object, one!.open, one!.hidden, one!.author, one!.name], ['park-bench', 2, false, null, null]);
    assert.deepEqual(one!.reports.map(({ createdAt: _, ...rest }) => rest), [
      { reason: 'broken', words: '', open: true, account: true, person: 'Person One' },
      { reason: 'rights', words: '<b>Mine</b>\nLook.', open: true, account: false, person: null },
    ]);
    assert.deepEqual(await hidden(), [], 'reports alone hide nothing');
    // the address of the visitor is nowhere
    for (const table of ['reports', 'limits']) assert.doesNotMatch(JSON.stringify((await site.pool.query(`select * from ${table}`)).rows), /192\.0\.2/, table);
    assert.deepEqual(site.logs, []);
  });

  test('reports about invented ids do not push a real object out of the list', async () => {
    const maintainer = await person(M1, 'maintainer');
    await person(P1);
    await approvedOf(P1, 'made-up-bench');
    assert.equal((await report(visitor(), 'made-up-bench', 'private')).status, 201);
    assert.equal((await report(visitor(), 'park-bench', 'private')).status, 201);
    await site.pool.query("insert into reports (slug, reason) select 'invented-' || n, 'broken' from generate_series(1, $1) n", [REPORT_LIST]);
    const all = await list(maintainer);
    assert.equal(all.length, REPORT_LIST);
    assert.deepEqual(all.slice(0, 2).map(({ object }) => object).sort(), ['made-up-bench', 'park-bench'], 'one of an account, and one of the site');
  });

  test('a report that is not one', async () => {
    const who = visitor();
    for (const object of [undefined, 7, '', '../x', 'Park Bench', 'x'.repeat(200)]) assert.deepEqual(answer(await who.send('POST', '/api/report', { object, reason: 'broken' })), [404, 'not-found'], String(object));
    for (const [reason, words] of [['odd', 'x'], ['other', undefined], ['other', ' \n'], ['broken', 'x'.repeat(REPORT_LENGTH + 1)]] as const) assert.deepEqual(answer(await report(who, 'park-bench', reason, words)), [400, 'report']);
    assert.deepEqual(answer(await who.send('POST', '/api/report', { object: 'park-bench', reason: 'broken' }, { origin: 'https://other.example.test' })), [403, 'origin']);
    assert.equal((await site.pool.query('select 1 from reports')).rowCount, 0);
    assert.equal((await report(who, 'park-bench', 'other', 'x'.repeat(REPORT_LENGTH))).status, 201);
  });

  test('the limits: one network, and all of a day', async () => {
    const max = RULES.reportsPerNetwork[0].max;
    for (let i = 0; i < max; i++) assert.equal((await report(visitor())).status, 201);
    const refused = await report(visitor());
    assert.deepEqual(answer(refused), [429, 'wait']);
    assert.ok(Number(refused.headers.get('retry-after')) > 0);
    assert.equal((await report(visitor('198.51.100.1'))).status, 201);
    const small = site.browser({ store, ip: '198.51.100.2', rules: { ...RULES, reports: [{ max: 1, seconds: 60 }] } });
    assert.equal((await report(small)).status, 201);
    assert.deepEqual(answer(await report(small)), [429, 'wait']);
    assert.equal((await site.pool.query('select 1 from reports')).rowCount, max + 2);
  });

  test('reports without an account leave a part of the day for people who have one', async () => {
    const rules = { ...RULES, reports: [{ max: 4, seconds: 86_400 }], reportsOfVisitors: [{ max: 2, seconds: 86_400 }] };
    const from = (i: number, cookie = ''): Browser => Object.assign(site.browser({ store, ip: `198.51.100.${i}`, rules }), { cookie });
    const known = site.browser({ store });
    await known.signIn(P1);
    for (const i of [1, 2]) assert.equal((await report(from(i))).status, 201);
    assert.deepEqual(answer(await report(from(3))), [503, 'reports']);
    for (const i of [4, 5]) assert.equal((await report(from(i, known.cookie))).status, 201);
    assert.deepEqual(answer(await report(from(6, known.cookie))), [429, 'wait'], 'the limit of all together');
    assert.equal((await site.pool.query('select 1 from reports')).rowCount, 4);
    assert.ok(RULES.reportsOfVisitors[0].max < RULES.reports[0].max);
  });

  test('many /64 of one /48 cannot use up the reports of a day', async () => {
    const { max } = RULES.reportsPerNetwork[0];
    const all = await Promise.all(Array.from({ length: 6 * max }, (_, i) => report(visitor(`2001:db8:1:${i}::1`))));
    assert.equal(all.filter(({ status }) => status === 201).length, 4 * max);
    assert.equal((await report(visitor('2001:db8:2:1::1'))).status, 201);
  });

  test('hide, show again, and every step stays in the database', async () => {
    const maintainer = await person(M1, 'maintainer');
    await report(visitor());
    const { newest } = (await list(maintainer))[0]!;
    // one more, which the maintainer has not seen
    await report(visitor(), 'park-bench', 'private');
    assert.equal((await act(maintainer, 'hide', newest)).status, 200);
    assert.deepEqual(await hidden(), ['park-bench']);
    let [one] = await list(maintainer);
    assert.deepEqual([one!.hidden, one!.open, one!.reports.map((r) => r.open)], [true, 1, [true, false]]);
    assert.equal((await act(maintainer, 'close', one!.newest)).status, 200);
    assert.equal((await act(maintainer, 'show', one!.newest)).status, 200);
    assert.deepEqual(await hidden(), []);
    [one] = await list(maintainer);
    assert.deepEqual([one!.hidden, one!.open, one!.reports.length], [false, 0, 2], 'it can be hidden again from the list');
    assert.equal((await act(maintainer, 'hide', one!.newest)).status, 200);
    assert.deepEqual(await hidden(), ['park-bench']);
    const { rows } = await site.pool.query('select hidden_by is not null as h, shown_by is not null as s from hidings order by id');
    assert.deepEqual(rows, [{ h: true, s: true }, { h: true, s: false }]);
  });

  test('two maintainers at the same moment', async () => {
    const both = [await person(M1, 'maintainer'), await person(M2, 'maintainer')];
    await report(visitor());
    const { newest } = (await list(both[0]!))[0]!;
    for (const action of ['hide', 'show']) {
      for (const { status } of await Promise.all(both.map((one) => act(one, action, newest)))) assert.equal(status, 200, action);
      assert.deepEqual(await hidden(), action === 'hide' ? ['park-bench'] : []);
    }
    assert.equal((await site.pool.query('select 1 from hidings')).rowCount, 1);
  });

  test('only a maintainer, with the role as it is now', async () => {
    await report(visitor());
    const { id } = await profile((await person(P2), P2));
    const calls = (who: Browser) => [who.send('GET', '/api/reports'), act(who, 'hide', 9), who.send('POST', '/api/block', { account: id, blocked: true })];
    for (const one of await Promise.all(calls(visitor()))) assert.deepEqual(answer(one), [401, 'signed-out']);
    for (const [email, role] of [[P1, 'contributor'], ['reviewer-1@example.test', 'reviewer']] as const) for (const one of await Promise.all(calls(await person(email, role)))) assert.deepEqual(answer(one), [404, 'not-found'], role);
    const maintainer = await person(M1, 'maintainer');
    assert.equal((await list(maintainer)).length, 1);
    await setRole(site.pool, (await profile(M1)).id, 'reviewer', null);
    for (const one of await Promise.all(calls(maintainer))) assert.deepEqual(answer(one), [404, 'not-found']);
    assert.deepEqual(await hidden(), []);
    for (const bad of [{ action: 'delete', newest: 1 }, { action: 'hide' }, { action: 'hide', newest: -1 }, { action: 'hide', newest: '1' }]) {
      await setRole(site.pool, (await profile(M1)).id, 'maintainer', null);
      assert.deepEqual(answer(await maintainer.send('POST', '/api/reports', { object: 'park-bench', ...bad })), [400, 'request']);
    }
  });

  test('block the author of an object, and let the person in again', async () => {
    const [maintainer, author] = [await person(M1, 'maintainer'), await person(P1)];
    const id = await approvedOf(P1, 'made-up-bench');
    await report(visitor(), 'made-up-bench');
    const block = (account: string, blocked: unknown) => maintainer.send('POST', '/api/block', { account, blocked });
    const look = async () => (await list(maintainer))[0]!;
    assert.deepEqual([(await look()).name, (await look()).author], ['Made-up bench', { id, name: null, blocked: false, mayBlock: true }]);
    for (let i = 0; i < 2; i++) assert.equal((await block(id, true)).status, 200);
    assert.equal((await look()).author!.blocked, true);
    assert.deepEqual((await author.send('GET', '/api/me')).body, { signedIn: false });
    assert.deepEqual(await hidden(), [], 'its objects are a decision of their own');
    // a blocked person can still report, like any visitor
    assert.equal((await report(author)).status, 201);
    assert.equal((await site.pool.query('select 1 from reports where profile_id is not null')).rowCount, 0);
    assert.equal((await block(id, false)).status, 200);
    await author.signIn(P1);
    const { rows } = await site.pool.query('select blocked, changed_by is not null as by from block_changes order by id');
    assert.deepEqual(rows, [{ blocked: true, by: true }, { blocked: false, by: true }]);
    assert.deepEqual(answer(await block(id, 'yes')), [400, 'request']);
    assert.deepEqual(answer(await block('00000000-0000-0000-0000-000000000000', true)), [404, 'not-found']);
  });

  test('a maintainer blocks neither the own account nor another maintainer', async () => {
    const [maintainer] = [await person(M1, 'maintainer'), await person(M2, 'maintainer')];
    for (const email of [M1, M2]) {
      const id = await approvedOf(email, email === M1 ? 'bench-one' : 'bench-two');
      await report(visitor(), email === M1 ? 'bench-one' : 'bench-two');
      assert.deepEqual(answer(await maintainer.send('POST', '/api/block', { account: id, blocked: true })), [403, 'maintainer']);
    }
    assert.deepEqual((await list(maintainer)).map((one) => one.author!.mayBlock), [false, false]);
  });

  test('the author sees that the object is hidden', async () => {
    const [maintainer, author] = [await person(M1, 'maintainer'), await person(P1)];
    await approvedOf(P1, 'made-up-bench');
    const see = async () => ((await author.send('GET', '/api/drafts')).body.drafts as { hidden: boolean }[])[0]!.hidden;
    assert.equal(await see(), false);
    await act(maintainer, 'hide', 0, 'made-up-bench');
    assert.equal(await see(), true);
  });

  test('a deleted account: its reports stay, without the person', async () => {
    const maintainer = await person(M1, 'maintainer');
    for (const [email, slug] of [[P1, undefined], [P2, 'made-up-bench']] as const) {
      const who = await person(email);
      await who.send('PUT', '/api/me/name', { name: slug ? 'Person Two' : 'Person One' });
      if (slug) await approvedOf(email, slug);
      await report(who);
      await deleteAccount(site.pool, SECRET, (await accountOf(site.pool, email))!.userId, true);
    }
    const { reports } = (await list(maintainer)).find((one) => one.object === 'park-bench')!;
    assert.deepEqual(reports.map(({ account, person: name }) => [account, name]), [[false, null], [false, null]]);
  });

  test('switched off with the uploads', async () => {
    const off = site.browser();
    for (const [method, path] of [['POST', '/api/report'], ['GET', '/api/hidden'], ['GET', '/api/objects'], ['GET', '/api/object'], ['GET', '/api/reports'], ['POST', '/api/block']] as const) assert.deepEqual(answer(await off.send(method, path)), [404, 'not-found'], path);
  });
});
