/** The accounts with a real Postgres: `TEST_DATABASE_URL`, local and with "test" in its name. All people are made up. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { Pool } from 'pg';
import { createApp, type AppOptions } from './app.ts';
import { SESSION_COOKIE } from './auth.ts';
import { openDatabase } from './db.ts';
import { RULES, type Rules } from './limits.ts';
import type { Mail } from './mail.ts';
import { migrate, readMigrations } from './migrate.ts';
import { accountOf, deleteAccount, forgetBlockedAddress, profileOf, setBlocked, setRole } from './profiles.ts';

const address = process.env.TEST_DATABASE_URL;
if (!address && process.env.CI) throw new Error('TEST_DATABASE_URL is not set');
if (address) {
  const { hostname, pathname } = new URL(address);
  if (!['localhost', '127.0.0.1'].includes(hostname) || !pathname.includes('test')) throw new Error('TEST_DATABASE_URL must be local, with "test" in the name of the database');
}

const ORIGIN = 'http://localhost:5173';
const SECRET = 'a secret for the tests only, 32+ characters';
const P1 = 'person-1@example.test';
const P2 = 'person-2@example.test';

describe('accounts', { skip: address ? false : 'TEST_DATABASE_URL is not set' }, () => {
  // an own schema for each run, so that nothing of others is touched
  const schema = `test_${randomBytes(6).toString('hex')}`;
  let admin: Pool;
  let pool: Pool;
  let mails: Mail[] = [];
  let logs: string[] = [];

  before(async () => {
    admin = openDatabase(address!);
    await admin.query(`create schema ${schema}`);
    const url = new URL(address!);
    url.searchParams.set('options', `-c search_path=${schema}`);
    pool = openDatabase(url.href);
    assert.deepEqual(await migrate(pool), (await readMigrations()).map((m) => m.name));
  });
  after(async () => {
    await pool?.end();
    await admin?.query(`drop schema if exists ${schema} cascade`);
    await admin?.end();
  });
  beforeEach(async () => {
    await pool.query('delete from profiles');
    await pool.query('delete from users');
    await pool.query('delete from verifications');
    await pool.query('delete from limits');
    await pool.query('delete from blocked_addresses');
    [mails, logs] = [[], []];
  });

  type Browser = ReturnType<typeof browser>;
  /** A browser with its cookies. `settled` is done when the work after the answers is. */
  function browser({ ip = '192.0.2.1', rules, sendMail }: { ip?: string; rules?: Rules; sendMail?: NonNullable<AppOptions['accounts']>['sendMail'] } = {}) {
    const app = createApp({
      accounts: { settings: { databaseUrl: '', secret: SECRET, origin: ORIGIN, mail: 'console' }, pool, sendMail: sendMail ?? (async (mail) => void mails.push(mail)) },
      ...(rules ? { rules } : {}),
      refusalMs: 0,
      log: (line) => logs.push(line),
    });
    const work: Promise<void>[] = [];
    const self = {
      cookie: '',
      async send(method: string, path: string, body?: object, headers: Record<string, string> = {}) {
        const answer = await app(
          new Request(`${ORIGIN}${path}`, {
            method,
            headers: { ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }), 'user-agent': 'browser of the test', ...(self.cookie ? { cookie: self.cookie } : {}), ...headers },
            ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
          }),
          { connection: ip, after: (promise) => void work.push(promise) },
        );
        const set = answer.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
        if (set) self.cookie = /max-age=0/i.test(set) ? '' : set.split(';')[0]!;
        return { status: answer.status, headers: answer.headers, body: (await answer.json()) as Record<string, unknown> };
      },
      settled: async () => void (await Promise.all(work)),
      async code(email: string): Promise<string> {
        assert.equal((await self.send('POST', '/api/sign-in/code', { email })).status, 202);
        await self.settled();
        return /\d{6}/.exec(mails.findLast((mail) => mail.to === email)?.text ?? '')?.[0] ?? assert.fail('no mail');
      },
      async signIn(email: string) {
        const answer = await self.send('POST', '/api/sign-in', { email, code: await self.code(email) });
        assert.equal(answer.status, 200);
        await pool.query('delete from limits');
        return answer;
      },
    };
    return self;
  }
  const wrong = (code: string): string => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  const number = async (sql: string): Promise<number> => Number((await pool.query<{ n: string }>(`select count(*) as n from ${sql}`)).rows[0]!.n);
  const everything = async (): Promise<string> => {
    const tables = ['users', 'sessions', 'accounts', 'verifications', 'profiles', 'role_changes', 'limits', 'blocked_addresses'];
    return JSON.stringify(await Promise.all(tables.map(async (table) => (await pool.query(`select * from ${table}`)).rows)));
  };

  test('a person signs in with a code, chooses a name and signs out', async () => {
    const person = browser();
    const answer = await person.signIn(' Person-1@Example.test '.trim().toLowerCase());
    assert.deepEqual(answer.body, { name: null, role: 'contributor' });
    const cookies = answer.headers.getSetCookie();
    assert.equal(cookies.length, 1);
    for (const part of [/^__Host-workshop-session=/, /; HttpOnly/i, /; Secure/i, /; SameSite=Lax/i, /; Path=\/(;|$)/i, /; Max-Age=2592000/i]) assert.match(cookies[0]!, part);
    assert.doesNotMatch(cookies[0]!, /domain/i);
    assert.equal(answer.headers.get('cache-control'), 'private, no-store');

    assert.deepEqual((await person.send('PUT', '/api/me/name', { name: ' Person  One ' })).body, { name: 'Person One' });
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: true, email: P1, name: 'Person One', role: 'contributor', fresh: true });
    const old = person.cookie;
    assert.equal((await person.send('POST', '/api/sign-out')).status, 200);
    assert.equal(person.cookie, '');
    person.cookie = old;
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: false });
    assert.equal((await person.send('PUT', '/api/me/name', { name: 'Other' })).status, 401);

    // the second time, it is the same account
    await browser().signIn(P1);
    assert.equal(await number('users'), 1);
    assert.equal((await pool.query('select name from profiles')).rows[0].name, 'Person One');
  });

  test('the library stores codes and addresses of codes only as hashes with the key', async () => {
    const code = await browser().code(P1);
    const { rows } = await pool.query<{ identifier: string; value: string }>('select identifier, value from verifications');
    assert.equal(rows.length, 1);
    const text = JSON.stringify(rows);
    for (const plain of [code, P1, ...['hex', 'base64', 'base64url'].flatMap((form) => [code, P1, `sign-in-otp-${P1}`].map((t) => createHash('sha256').update(t).digest(form as 'hex')))]) {
      assert.ok(!text.includes(plain), 'a code or an address, or its hash without a key');
    }
  });

  test('no session holds an IP address or the name of a browser', async () => {
    await browser({ ip: '192.0.2.77' }).signIn(P1);
    const { rows } = await pool.query('select ip_address, user_agent from sessions');
    assert.deepEqual(rows, [{ ip_address: null, user_agent: null }]);
    const all = await everything();
    assert.ok(!all.includes('192.0.2.77') && !all.includes('browser of the test'));
  });

  test('wrong, old, used and missing codes get the same answer', async () => {
    const person = browser();
    const refused = { status: 400, body: { problem: 'code' } };
    const tryCode = async (code: string): Promise<{ status: number; body: object }> => {
      const { status, body } = await person.send('POST', '/api/sign-in', { email: P1, code });
      return { status, body };
    };
    assert.deepEqual(await tryCode('123456'), refused, 'none was sent');
    const code = await person.code(P1);
    assert.deepEqual(await tryCode(wrong(code)), refused);
    assert.deepEqual(await tryCode('12345'), refused);
    await pool.query("update verifications set expires_at = now() - interval '1 second'");
    assert.deepEqual(await tryCode(code), refused, 'too old');

    await pool.query('delete from limits');
    const next = await person.code(P1);
    assert.equal((await tryCode(next)).status, 200);
    assert.deepEqual(await tryCode(next), refused, 'used');
  });

  test('a code of another address does not work, and a new code replaces the old one', async () => {
    const person = browser();
    const first = await person.code(P1);
    assert.equal((await person.send('POST', '/api/sign-in', { email: P2, code: first })).status, 400);
    await pool.query('delete from limits');
    const second = await person.code(P1);
    if (first !== second) assert.equal((await person.send('POST', '/api/sign-in', { email: P1, code: first })).status, 400);
    assert.equal((await person.send('POST', '/api/sign-in', { email: P1, code: second })).status, 200);
  });

  test('after five wrong tries the right code does not work any more', async () => {
    const person = browser();
    const code = await person.code(P1);
    for (let i = 0; i < 5; i++) assert.equal((await person.send('POST', '/api/sign-in', { email: P1, code: wrong(code) })).status, 400);
    assert.equal((await person.send('POST', '/api/sign-in', { email: P1, code })).status, 400);
  });

  test('a code works once, also for requests at the same time', async () => {
    const person = browser();
    const code = await person.code(P1);
    const answers = await Promise.all(Array.from({ length: 8 }, () => person.send('POST', '/api/sign-in', { email: P1, code })));
    assert.equal(answers.filter((a) => a.status === 200).length, 1);
    assert.equal(await number('sessions'), 1);
  });

  test('one code in a minute, five in an hour, ten in a day for one address', async () => {
    const ask = async (i: number): Promise<number> => (await browser({ ip: `192.0.2.${i}` }).send('POST', '/api/sign-in/code', { email: P1 })).status;
    const over = (seconds: number): Promise<unknown> => pool.query('update limits set ends_at = now() where key like $1', [`%:${seconds}`]);
    const same = await Promise.all([1, 2, 3, 4].map(ask));
    assert.deepEqual(same.sort(), [202, 429, 429, 429]);
    for (let i = 2; i <= 5; i++) {
      await over(60);
      assert.equal(await ask(10 + i), 202, `code ${i}`);
    }
    await over(60);
    assert.equal(await ask(20), 429, 'the sixth in an hour');
    await over(3600);
    for (let i = 6; i <= 10; i++) {
      await over(60);
      assert.equal(await ask(20 + i), 202, `code ${i}`);
    }
    await over(60);
    await over(3600);
    const last = await browser({ ip: '192.0.2.99' }).send('POST', '/api/sign-in/code', { email: P1 });
    assert.equal(last.status, 429, 'the eleventh in a day');
    assert.ok(Number(last.headers.get('retry-after')) > 80_000);
  });

  test('ten codes and thirty tries in an hour for one network', async () => {
    const one = browser({ ip: '2001:db8:1:2::1' });
    const neighbour = browser({ ip: '2001:db8:1:2:ffff::9' });
    for (let i = 0; i < 10; i++) assert.equal((await (i % 2 ? one : neighbour).send('POST', '/api/sign-in/code', { email: `many-${i}@example.test` })).status, 202);
    assert.equal((await one.send('POST', '/api/sign-in/code', { email: P1 })).status, 429);
    assert.equal((await browser({ ip: '2001:db8:1:3::1' }).send('POST', '/api/sign-in/code', { email: P1 })).status, 202);
    for (let i = 0; i < 30; i++) assert.equal((await one.send('POST', '/api/sign-in', { email: P1, code: '000000' })).status, 400);
    assert.equal((await one.send('POST', '/api/sign-in', { email: P1, code: '000000' })).status, 429);
    await Promise.all([one, neighbour].map((b) => b.settled()));
  });

  test('new addresses cannot use up the mails of people with an account', async () => {
    await browser().signIn(P1);
    mails = [];
    const rules: Rules = { ...RULES, mails: [{ max: 4, seconds: 86_400 }], mailsToNew: [{ max: 2, seconds: 86_400 }] };
    const ask = async (i: number, email: string) => {
      const visitor = browser({ ip: `198.51.100.${i}`, rules });
      const { status, body } = await visitor.send('POST', '/api/sign-in/code', { email });
      await visitor.settled();
      return { status, body };
    };
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push(await ask(i, `new-${i}@example.test`));
    assert.equal(mails.length, 2);
    // the visitor does not learn that no mail went out, which would tell that the address is new
    answers.push(await ask(10, P1));
    for (const answer of answers) assert.deepEqual(answer, { status: 202, body: { minutes: 10 } });
    assert.equal(mails.at(-1)?.to, P1);

    await pool.query('update limits set used = 4 where key = $1', ['mails:86400']);
    for (const [i, email] of [P2, 'new-9@example.test', P1].entries()) {
      await pool.query("update limits set ends_at = now() where key like '%:60'");
      assert.deepEqual(await ask(20 + i, email), { status: 503, body: { problem: 'mails' } }, 'all are gone: the same for everybody');
    }
  });

  test('the answer is the same for a new, a known and a blocked address, and does not wait for the mail', async () => {
    await browser().signIn(P1);
    await browser().signIn(P2);
    await setBlocked(pool, (await accountOf(pool, P2))!.userId, true);
    mails = [];
    const answers = [];
    for (const [i, email] of [P1, P2, 'new@example.test'].entries()) {
      let deliver = (): void => undefined;
      const delivered = new Promise<void>((resolve) => (deliver = resolve));
      const visitor = browser({
        ip: `198.51.100.${i}`,
        sendMail: async (mail) => {
          await delivered;
          mails.push(mail);
        },
      });
      const { status, body, headers } = await visitor.send('POST', '/api/sign-in/code', { email });
      assert.equal(mails.some((mail) => mail.to === email), false, 'before the mail');
      answers.push({ status, body, headers: [...headers] });
      deliver();
      await visitor.settled();
    }
    assert.deepEqual(answers[1], answers[0]);
    assert.deepEqual(answers[2], answers[0]);
    assert.deepEqual(mails.map((mail) => mail.to), [P1, 'new@example.test']);
  });

  test('a new role and a block work at once', async () => {
    const person = browser();
    await person.signIn(P1);
    const { userId } = (await accountOf(pool, P1))!;
    const profile = await profileOf(pool, userId);
    await setRole(pool, profile.id, 'maintainer', null);
    await setRole(pool, profile.id, 'maintainer', null);
    assert.equal((await person.send('GET', '/api/me')).body.role, 'maintainer');
    assert.equal(await number('role_changes'), 1);
    await assert.rejects(pool.query("update profiles set role = 'owner'"));

    const waiting = browser({ ip: '192.0.2.5' });
    const code = await waiting.code(P1);
    // only the mark, as if the sessions were not deleted
    await pool.query('update profiles set blocked = true');
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: false });
    assert.deepEqual((await waiting.send('POST', '/api/sign-in', { email: P1, code })).body, { problem: 'code' });
    assert.equal(waiting.cookie, '');
    assert.equal(await number('sessions'), 0);
  });

  test('a name belongs to one person, also at the same time and with other letters', async () => {
    const people: Browser[] = [browser(), browser({ ip: '192.0.2.2' })];
    await people[0]!.signIn(P1);
    await people[1]!.signIn(P2);
    const answers = await Promise.all(['Same Name', 'SAME-NAMÉ'].map((name, i) => people[i]!.send('PUT', '/api/me/name', { name })));
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 400]);
    assert.deepEqual(answers.find((a) => a.status === 400)!.body, { problem: 'name-taken' });
    assert.deepEqual((await people[0]!.send('PUT', '/api/me/name', { name: P1 })).body, { problem: 'name-address' });
    assert.deepEqual((await people[0]!.send('PUT', '/api/me/name', {})).body, { problem: 'name-length' });
  });

  test('a deleted account leaves nothing behind', async () => {
    const person = browser();
    await person.signIn(P1);
    await person.send('PUT', '/api/me/name', { name: 'Person One' });
    const other = browser({ ip: '192.0.2.2' });
    await other.signIn(P1);
    await browser({ ip: '192.0.2.3' }).code(P1);
    const { userId } = (await accountOf(pool, P1))!;
    await setRole(pool, (await profileOf(pool, userId)).id, 'reviewer', null);

    await pool.query("update sessions set created_at = now() - interval '11 minutes'");
    assert.deepEqual((await person.send('DELETE', '/api/me')).body, { problem: 'fresh' });
    assert.equal(await number('users'), 1);

    await pool.query('update sessions set created_at = now()');
    assert.equal((await person.send('DELETE', '/api/me')).status, 200);
    assert.equal(person.cookie, '');
    for (const table of ['users', 'sessions', 'verifications', 'profiles', 'role_changes']) assert.equal(await number(table), 0, table);
    assert.equal(await number('blocked_addresses'), 0);
    assert.ok(!(await everything()).includes(P1));
    assert.deepEqual((await other.send('GET', '/api/me')).body, { signedIn: false });

    const again = browser({ ip: '192.0.2.4' });
    assert.deepEqual((await again.signIn(P1)).body, { name: null, role: 'contributor' });
  });

  test('the address of a blocked account that is deleted cannot come back for a year, and nobody can read it', async () => {
    await browser().signIn(P1);
    const { userId } = (await accountOf(pool, P1))!;
    await setBlocked(pool, userId, true);
    await deleteAccount(pool, SECRET, userId);
    assert.equal(await number('users'), 0);
    const all = await everything();
    for (const plain of [P1, ...(['hex', 'base64', 'base64url'] as const).map((form) => createHash('sha256').update(P1).digest(form))]) assert.ok(!all.includes(plain));
    assert.equal(await number("blocked_addresses where ends_at between now() + interval '364 days' and now() + interval '366 days'"), 1);

    const asked = async (i: number, email: string) => {
      mails = [];
      const visitor = browser({ ip: `198.51.100.${i}` });
      const { status, body } = await visitor.send('POST', '/api/sign-in/code', { email });
      await visitor.settled();
      return { status, body, mails: mails.length };
    };
    const refused = await asked(1, P1);
    assert.equal(refused.mails, 0);
    assert.deepEqual({ ...(await asked(2, P2)), mails: 0 }, refused, 'the visitor sees no difference');

    // after a year, or when the operator says so
    await pool.query('delete from limits');
    await pool.query("update blocked_addresses set ends_at = now() - interval '1 second'");
    assert.equal((await asked(3, P1)).mails, 1);
    assert.equal(await number('blocked_addresses'), 0, 'the old trace is gone');
    await pool.query("insert into blocked_addresses select 'other', now() + interval '1 day'");
    assert.equal(await forgetBlockedAddress(pool, SECRET, P1), false);
    assert.equal(await number('blocked_addresses'), 1);
  });

  test('a session ends after its time, and old rows are deleted with the next code', async () => {
    const person = browser();
    await person.signIn(P1);
    await pool.query("update sessions set expires_at = now() - interval '1 second'");
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: false });
    await pool.query("insert into limits values ('old:60', 1, now() - interval '1 second')");
    await browser({ ip: '192.0.2.2' }).code(P2);
    assert.equal(await number('sessions'), 0);
    assert.equal(await number("limits where key = 'old:60'"), 0);
  });

  test('requests of other sites, of forms and too large ones are refused', async () => {
    const person = browser();
    await person.signIn(P1);
    for (const origin of ['https://other.example.test', 'null', `${ORIGIN}.example.test`]) assert.equal((await person.send('DELETE', '/api/me', {}, { origin })).status, 403, origin);
    assert.equal((await person.send('DELETE', '/api/me', {}, { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await person.send('PUT', '/api/me/name', { name: 'x'.repeat(5000) })).status, 413);
    const wrongMethod = await person.send('POST', '/api/me');
    assert.deepEqual([wrongMethod.status, wrongMethod.headers.get('allow')], [405, 'GET, DELETE']);
    assert.equal(await number('users'), 1);
  });

  test('no log and no answer to others holds an address', async () => {
    const person = browser({ sendMail: async (mail) => Promise.reject(new Error(`cannot send to ${mail.to}`)) });
    const { body } = await person.send('POST', '/api/sign-in/code', { email: P1 });
    await person.settled();
    assert.ok(!JSON.stringify(body).includes('@'));

    await pool.query('alter table profiles rename to profiles_away');
    try {
      const broken = browser({ ip: '192.0.2.2' });
      await broken.send('POST', '/api/sign-in/code', { email: P2 });
      await broken.settled();
    } finally {
      await pool.query('alter table profiles_away rename to profiles');
    }
    assert.ok(logs.length >= 1);
    assert.ok(!logs.join().includes('@') && !logs.join().includes('person-'), logs.join());
  });

  test('a migration that changed or is gone stops', async () => {
    const files = await readMigrations();
    assert.deepEqual(await migrate(pool), []);
    await assert.rejects(migrate(pool, [{ ...files[0]!, sql: `${files[0]!.sql} ` }, ...files.slice(1)]), /changed/);
    await assert.rejects(migrate(pool, files.slice(1)), /gone/);
    // all or nothing
    await assert.rejects(migrate(pool, [...files, { name: '9998_a.sql', sql: 'create table half (id int)' }, { name: '9999_b.sql', sql: 'not sql' }]));
    await assert.rejects(pool.query('select 1 from half'));
  });
});
