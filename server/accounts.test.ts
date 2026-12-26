/** The accounts with a real Postgres (`test-site.ts`). All people are made up. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, test } from 'node:test';
import { CODE, RULES, type Rules } from './limits.ts';
import { MailError } from './mail.ts';
import { migrate, readMigrations } from './migrate.ts';
import { accountOf, deleteAccount, forgetBlockedAddress, profileOf, setBlocked, setRole } from './profiles.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser } from './test-site.ts';

describe('accounts', { skip }, () => {
  const site = testSite();
  const { browser } = site;
  const wrong = (code: string): string => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  const number = async (sql: string): Promise<number> => Number((await site.pool.query<{ n: string }>(`select count(*) as n from ${sql}`)).rows[0]!.n);
  const everything = async (): Promise<string> => {
    const tables = ['users', 'sessions', 'accounts', 'verifications', 'profiles', 'role_changes', 'limits', 'blocked_addresses'];
    return JSON.stringify(await Promise.all(tables.map(async (table) => (await site.pool.query(`select * from ${table}`)).rows)));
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
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: true, email: P1, name: 'Person One', role: 'contributor', approved: false, fresh: true });
    const old = person.cookie;
    assert.equal((await person.send('POST', '/api/sign-out')).status, 200);
    assert.equal(person.cookie, '');
    person.cookie = old;
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: false });
    assert.equal((await person.send('PUT', '/api/me/name', { name: 'Other' })).status, 401);

    // the second time, it is the same account
    await browser().signIn(P1);
    assert.equal(await number('users'), 1);
    assert.equal((await site.pool.query('select name from profiles')).rows[0].name, 'Person One');
  });

  test('the library stores codes and addresses of codes only as hashes with the key', async () => {
    const code = await browser().code(P1);
    const { rows } = await site.pool.query<{ identifier: string; value: string }>('select identifier, value from verifications');
    assert.equal(rows.length, 1);
    const text = JSON.stringify(rows);
    for (const plain of [code, P1, ...['hex', 'base64', 'base64url'].flatMap((form) => [code, P1, `sign-in-otp-${P1}`].map((t) => createHash('sha256').update(t).digest(form as 'hex')))]) {
      assert.ok(!text.includes(plain), 'a code or an address, or its hash without a key');
    }
  });

  test('no session holds an IP address or the name of a browser', async () => {
    await browser({ ip: '192.0.2.77' }).signIn(P1);
    const { rows } = await site.pool.query('select ip_address, user_agent from sessions');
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
    await site.pool.query("update verifications set expires_at = now() - interval '1 second'");
    assert.deepEqual(await tryCode(code), refused, 'too old');

    await site.pool.query('delete from limits');
    const next = await person.code(P1);
    assert.equal((await tryCode(next)).status, 200);
    assert.deepEqual(await tryCode(next), refused, 'used');
  });

  test('a code of another address does not work, and a new code replaces the old one', async () => {
    const person = browser();
    const first = await person.code(P1);
    assert.equal((await person.send('POST', '/api/sign-in', { email: P2, code: first })).status, 400);
    await site.pool.query('delete from limits');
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

  const over = (seconds: number): Promise<unknown> => site.pool.query('update limits set ends_at = now() where key like $1', [`%:${seconds}`]);

  test('the cookie of a code: random, short, only for the server, and useless with another address', async () => {
    const [one, two] = [browser(), browser({ ip: '192.0.2.2' })];
    const cookies = [];
    for (const [who, email] of [[one, P1], [two, P2]] as const) cookies.push((await who.send('POST', '/api/sign-in/code', { email })).headers.getSetCookie());
    for (const [cookie, ...more] of cookies) {
      assert.deepEqual(more, []);
      assert.match(cookie!, /^__Host-workshop-code=[\w-]{43}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Strict$/);
    }
    assert.notEqual(cookies[0]![0], cookies[1]![0]);
    await Promise.all([one.settled(), two.settled()]);
    const code = /\d{6}/.exec(site.mails.find((mail) => mail.to === P2)!.text)![0];
    assert.equal((await one.send('POST', '/api/sign-in', { email: P2, code })).status, 400);
    assert.equal((await two.send('POST', '/api/sign-in', { email: P2, code })).status, 200);
    // the database has nothing with which somebody could make the cookie
    assert.ok(!(await everything()).includes(one.codeCookie.split('=')[1]!));
  });

  test('a stranger who knows the address does not end the code of the person', async () => {
    const [person, stranger, other] = [browser(), browser({ ip: '192.0.2.2' }), browser({ ip: '192.0.2.3' })];
    const code = await person.code(P1);
    // without a cookie, with an odd one and with the one of an own code: the right code does not work either
    for (const cookie of ['', '__Host-workshop-code=x', `__Host-workshop-code=${'a'.repeat(43)}`]) {
      for (let i = 0; i < CODE.tries; i++) assert.equal((await Object.assign(other, { codeCookie: cookie }).send('POST', '/api/sign-in', { email: P1, code: i ? wrong(code) : code })).status, 400);
    }
    const theirs = await stranger.code(P1);
    if (theirs !== code) assert.equal((await stranger.send('POST', '/api/sign-in', { email: P1, code })).status, 400);
    for (let i = 0; i < CODE.tries; i++) await stranger.send('POST', '/api/sign-in', { email: P1, code: wrong(theirs) });
    assert.equal((await stranger.send('POST', '/api/sign-in', { email: P1, code: theirs })).status, 400);
    assert.equal((await person.send('POST', '/api/sign-in', { email: P1, code })).status, 200);
  });

  test('one stranger cannot take all codes of an address', async () => {
    const stranger = browser({ ip: '2001:db8:1:1::1' });
    const statuses = [];
    for (let i = 0; i < 12; i++) {
      // each time from another /64 of the same connection
      statuses.push((await browser({ ip: `2001:db8:1:${i}::1` }).send('POST', '/api/sign-in/code', { email: P1 })).status);
      await over(60);
      await over(3600);
    }
    assert.equal(statuses.filter((status) => status === 202).length, RULES.codesPerAddressAndNetwork[2].max);
    assert.equal((await stranger.send('POST', '/api/sign-in/code', { email: P1 })).status, 429);
    await browser().signIn(P1);
  });

  test('all guesses against one address in a day: 50, also with many browsers and networks', async () => {
    // the library writes a code back after each wrong try, with the number of its tries behind it: this counts them
    await site.pool.query(`create table compared (tries int);
      create function note_try() returns trigger language plpgsql as $$ begin insert into compared values (split_part(new.value, ':', 2)::int); return new; end $$;
      create trigger note_try after insert or update on verifications for each row execute function note_try()`);
    let asked = 0;
    for (let i = 0; i < 40; i++) {
      const guesser = browser({ ip: `198.51.100.${i}` });
      if ((await guesser.send('POST', '/api/sign-in/code', { email: P1 })).status === 202) {
        asked++;
        await guesser.settled();
      }
      const own = /\d{6}/.exec(site.mails.at(-1)!.text)![0];
      // more tries than a code has, some at the same moment, and at the end the right one
      await Promise.all(Array.from({ length: 4 }, () => guesser.send('POST', '/api/sign-in', { email: P1, code: wrong(own) })));
      for (let n = 0; n < 6; n++) await guesser.send('POST', '/api/sign-in', { email: P1, code: wrong(own) });
      assert.equal((await guesser.send('POST', '/api/sign-in', { email: P1, code: own })).status, 400);
      await over(60);
      await over(3600);
    }
    const guesses = await number('compared where tries > 0');
    await site.pool.query('drop trigger note_try on verifications; drop function note_try; drop table compared');
    assert.deepEqual([asked, site.mails.length, guesses], [10, 10, 50]);
    assert.equal(RULES.codesPerAddress[1].max * CODE.tries, 50);
    assert.equal(await number('sessions'), 0);
  });

  test('one code in a minute and three in an hour for one network, five in an hour and ten in a day for one address', async () => {
    const ask = async (i: number): Promise<number> => (await browser({ ip: `192.0.2.${i}` }).send('POST', '/api/sign-in/code', { email: P1 })).status;
    const same = await Promise.all([1, 1, 1, 1].map(ask));
    assert.deepEqual(same.sort(), [202, 429, 429, 429]);
    for (let i = 2; i <= 3; i++) {
      await over(60);
      assert.equal(await ask(1), 202, `code ${i}`);
    }
    await over(60);
    assert.equal(await ask(1), 429, 'the fourth of this network');
    for (let i = 4; i <= 5; i++) assert.equal(await ask(10 + i), 202, `code ${i}`);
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

  test('an address with another end after its + goes to the same inbox, and counts with it', async () => {
    const ask = async (i: number, email: string) => (await browser({ ip: `192.0.2.${i}` }).send('POST', '/api/sign-in/code', { email })).status;
    assert.equal(await ask(1, P1), 202);
    for (const email of ['person-1+a@example.test', 'person-1+b+c@example.test']) assert.equal(await ask(1, email), 429, email);
    for (let i = 2; i <= 5; i++) assert.equal(await ask(i, `person-1+${i}@example.test`), 202);
    assert.equal(await ask(6, 'person-1+6@example.test'), 429, 'the sixth in an hour, for all of them');
    assert.equal((await site.browser().send('POST', '/api/sign-in/code', { email: 'person-2+a@example.test' })).status, 202);
  });

  test('every address that is taken gets its code', async () => {
    for (const [i, email] of ["o'neil@example.test", 'a_b-c.d+e@mail.example.test', '-a@example.test', '+a@example.test', `${'a'.repeat(64)}@1-a.example.test`].entries()) await browser({ ip: `198.51.100.${i}` }).signIn(email);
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

  test('many /64 of one /48 have four times the limit of one, and other networks go on', async () => {
    const rules: Rules = { ...RULES, codesPerNetwork: [{ max: 2, seconds: 3600 }], triesPerNetwork: [{ max: 3, seconds: 3600 }] };
    const from = (net: number, site = 1) => browser({ ip: `2001:db8:${site}:${net.toString(16)}::1`, rules });
    const ask = async (who: Browser, i: number) => (await who.send('POST', '/api/sign-in/code', { email: `many-${i}@example.test` })).status;
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(from(i), i)));
    assert.equal(all.filter((status) => status === 202).length, 8);
    assert.equal(all.filter((status) => status === 429).length, 4);
    assert.equal(await ask(from(1, 2), 20), 202, 'another /48');
    const tries = await Promise.all(Array.from({ length: 15 }, (_, i) => from(i).send('POST', '/api/sign-in', { email: P1, code: '000000' })));
    assert.equal(tries.filter(({ status }) => status === 400).length, 12);
    // an IPv4 address has no network around it
    for (let i = 0; i < 12; i++) assert.equal(await ask(browser({ ip: `198.51.100.${i}`, rules }), 30 + i), 202);
  });

  test('new addresses cannot use up the mails of people with an account', async () => {
    await browser().signIn(P1);
    site.mails = [];
    const rules: Rules = { ...RULES, mails: [{ max: 4, seconds: 86_400 }], mailsToNew: [{ max: 2, seconds: 86_400 }] };
    const ask = async (i: number, email: string) => {
      const visitor = browser({ ip: `198.51.100.${i}`, rules });
      const { status, body } = await visitor.send('POST', '/api/sign-in/code', { email });
      await visitor.settled();
      return { status, body };
    };
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push(await ask(i, `new-${i}@example.test`));
    assert.equal(site.mails.length, 2);
    // the visitor does not learn that no mail went out, which would tell that the address is new
    answers.push(await ask(10, P1));
    for (const answer of answers) assert.deepEqual(answer, { status: 202, body: { minutes: 10 } });
    assert.equal(site.mails.at(-1)?.to, P1);

    await site.pool.query('update limits set used = 4 where key = $1', ['mails:86400']);
    for (const [i, email] of [P2, 'new-9@example.test', P1].entries()) {
      await site.pool.query("update limits set ends_at = now() where key like '%:60'");
      assert.deepEqual(await ask(20 + i, email), { status: 503, body: { problem: 'mails' } }, 'all are gone: the same for everybody');
    }
  });

  test('the answer is the same for a new, a known and a blocked address, and does not wait for the mail', async () => {
    await browser().signIn(P1);
    await browser().signIn(P2);
    await setBlocked(site.pool, (await accountOf(site.pool, P2))!.userId, true);
    site.mails = [];
    const answers = [];
    for (const [i, email] of [P1, P2, 'new@example.test'].entries()) {
      let deliver = (): void => undefined;
      const delivered = new Promise<void>((resolve) => (deliver = resolve));
      const visitor = browser({
        ip: `198.51.100.${i}`,
        sendMail: async (mail) => {
          await delivered;
          site.mails.push(mail);
        },
      });
      const { status, body, headers } = await visitor.send('POST', '/api/sign-in/code', { email });
      assert.equal(site.mails.some((mail) => mail.to === email), false, 'before the mail');
      answers.push({ status, body, headers: [...headers].map(([name, value]) => [name, value.replace(/=[\w-]{43};/, '=random;')]) });
      deliver();
      await visitor.settled();
    }
    assert.deepEqual(answers[1], answers[0]);
    assert.deepEqual(answers[2], answers[0]);
    assert.deepEqual(site.mails.map((mail) => mail.to), [P1, 'new@example.test']);
  });

  test('a new role and a block work at once', async () => {
    const person = browser();
    await person.signIn(P1);
    const { userId } = (await accountOf(site.pool, P1))!;
    const profile = await profileOf(site.pool, userId);
    await setRole(site.pool, profile.id, 'maintainer', null);
    await setRole(site.pool, profile.id, 'maintainer', null);
    assert.equal((await person.send('GET', '/api/me')).body.role, 'maintainer');
    assert.equal(await number('role_changes'), 1);
    await assert.rejects(site.pool.query("update profiles set role = 'owner'"));

    const waiting = browser({ ip: '192.0.2.5' });
    const code = await waiting.code(P1);
    // only the mark, as if the sessions were not deleted
    await site.pool.query('update profiles set blocked = true');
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
    const { userId } = (await accountOf(site.pool, P1))!;
    await setRole(site.pool, (await profileOf(site.pool, userId)).id, 'reviewer', null);

    await site.pool.query("update sessions set created_at = now() - interval '11 minutes'");
    assert.deepEqual((await person.send('DELETE', '/api/me')).body, { problem: 'fresh' });
    assert.equal(await number('users'), 1);

    await site.pool.query('update sessions set created_at = now()');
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
    const { userId } = (await accountOf(site.pool, P1))!;
    await setBlocked(site.pool, userId, true);
    await deleteAccount(site.pool, SECRET, userId);
    assert.equal(await number('users'), 0);
    const all = await everything();
    for (const plain of [P1, ...(['hex', 'base64', 'base64url'] as const).map((form) => createHash('sha256').update(P1).digest(form))]) assert.ok(!all.includes(plain));
    assert.equal(await number("blocked_addresses where ends_at between now() + interval '364 days' and now() + interval '366 days'"), 1);

    const asked = async (i: number, email: string) => {
      site.mails = [];
      const visitor = browser({ ip: `198.51.100.${i}` });
      const { status, body } = await visitor.send('POST', '/api/sign-in/code', { email });
      await visitor.settled();
      return { status, body, mails: site.mails.length };
    };
    const refused = await asked(1, P1);
    assert.equal(refused.mails, 0);
    assert.deepEqual({ ...(await asked(2, P2)), mails: 0 }, refused, 'the visitor sees no difference');

    // after a year, or when the operator says so
    await site.pool.query('delete from limits');
    await site.pool.query("update blocked_addresses set ends_at = now() - interval '1 second'");
    assert.equal((await asked(3, P1)).mails, 1);
    assert.equal(await number('blocked_addresses'), 0, 'the old trace is gone');
    await site.pool.query("insert into blocked_addresses select 'other', now() + interval '1 day'");
    assert.equal(await forgetBlockedAddress(site.pool, SECRET, P1), false);
    assert.equal(await number('blocked_addresses'), 1);
  });

  test('a block counts for the whole inbox: also for the address with another end after its +, and after the account is deleted', async () => {
    const mails = async (email: string): Promise<number> => {
      [site.mails] = [[], await site.pool.query('delete from limits')];
      const visitor = browser();
      assert.equal((await visitor.send('POST', '/api/sign-in/code', { email })).status, 202);
      await visitor.settled();
      return site.mails.length;
    };
    const [first, second] = ['person-1+a@example.test', 'person-1+b@example.test'];
    for (const email of [first, second]) await browser().signIn(email);
    const { userId } = (await accountOf(site.pool, first))!;
    await setBlocked(site.pool, userId, true);
    assert.deepEqual([await mails(first), await mails(P1), await mails('person-1+c@example.test')], [0, 0, 0]);
    assert.deepEqual([await mails(second), await mails(P2)], [1, 1], 'an account that is there has a block of its own');
    await deleteAccount(site.pool, SECRET, userId);
    assert.deepEqual([await mails(first), await mails(P1), await mails('person-1+c@example.test'), await mails(P2)], [0, 0, 0, 1]);
    assert.equal(await forgetBlockedAddress(site.pool, SECRET, first), true);
    assert.equal(await mails(P1), 1);
  });

  test('the command "unblock" finds the blocked accounts of an inbox under another address, and never shows an address', async () => {
    const unblock = (yes: string) => {
      const { stdout, stderr, status } = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'tools', 'accounts', 'main.ts'), 'unblock', P1], { input: yes, encoding: 'utf8', timeout: 20_000, env: { ...process.env, DATABASE_URL: site.pool.options.connectionString, ACCOUNTS_SECRET: SECRET } });
      assert.doesNotMatch(stdout + stderr, /@/);
      return { status, text: stdout + stderr };
    };
    const other = 'person-1+a@example.test';
    const who = browser();
    await who.signIn(other);
    await who.send('PUT', '/api/me/name', { name: 'Person One' });
    const { userId } = (await accountOf(site.pool, other))!;
    await setBlocked(site.pool, userId, true);
    assert.match(unblock('n\n').text, /Nothing changed/);
    assert.equal((await accountOf(site.pool, other))!.blocked, true);
    const { status, text } = unblock('y\n');
    assert.equal(status, 0, text);
    assert.match(text, /"Person One" \(contributor, blocked\).*another address of the same inbox/);
    assert.match(text, /Done\./);
    assert.equal((await accountOf(site.pool, other))!.blocked, false);
    assert.match(unblock('y\n').text, /no blocked account.*Nothing changed/s);
    await setBlocked(site.pool, userId, true);
    await deleteAccount(site.pool, SECRET, userId);
    assert.match(unblock('y\n').text, /Done\./);
    assert.equal(await number('blocked_addresses'), 0);
  });

  test('a session ends after its time, and old rows are deleted with the next code', async () => {
    const person = browser();
    await person.signIn(P1);
    await site.pool.query("update sessions set expires_at = now() - interval '1 second'");
    assert.deepEqual((await person.send('GET', '/api/me')).body, { signedIn: false });
    await site.pool.query("insert into limits values ('old:60', 1, now() - interval '1 second')");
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

  test('a mail service that refuses: the log says how, and nothing of the mail', async () => {
    const person = browser({ sendMail: async () => Promise.reject(new MailError('mail-http-403')) });
    assert.equal((await person.send('POST', '/api/sign-in/code', { email: P1 })).status, 202);
    await person.settled();
    assert.deepEqual(site.logs, ['[accounts] sending a mail: MailError mail-http-403']);
  });

  test('no log and no answer to others holds an address', async () => {
    const person = browser({ sendMail: async (mail) => Promise.reject(new Error(`cannot send to ${mail.to}`)) });
    const { body } = await person.send('POST', '/api/sign-in/code', { email: P1 });
    await person.settled();
    assert.ok(!JSON.stringify(body).includes('@'));

    await site.pool.query('alter table profiles rename to profiles_away');
    try {
      const broken = browser({ ip: '192.0.2.2' });
      await broken.send('POST', '/api/sign-in/code', { email: P2 });
      await broken.settled();
    } finally {
      await site.pool.query('alter table profiles_away rename to profiles');
    }
    assert.ok(site.logs.length >= 1);
    assert.ok(!site.logs.join().includes('@') && !site.logs.join().includes('person-'), site.logs.join());
  });

  test('a migration that changed or is gone stops', async () => {
    const files = await readMigrations();
    assert.deepEqual(await migrate(site.pool), []);
    await assert.rejects(migrate(site.pool, [{ ...files[0]!, sql: `${files[0]!.sql} ` }, ...files.slice(1)]), /changed/);
    await assert.rejects(migrate(site.pool, files.slice(1)), /gone/);
    // a lower number that comes later, from work at the same time, still runs
    const late = [{ name: '0000_late.sql', sql: 'create table late (id int)' }, ...files];
    assert.deepEqual([await migrate(site.pool, late), await migrate(site.pool, late)], [['0000_late.sql'], []]);
    await site.pool.query("drop table late; delete from migrations where name = '0000_late.sql'");
    // all or nothing
    await assert.rejects(migrate(site.pool, [...files, { name: '9998_a.sql', sql: 'create table half (id int)' }, { name: '9999_b.sql', sql: 'not sql' }]));
    await assert.rejects(site.pool.query('select 1 from half'));
  });
});
