/** For the tests: a site with a real Postgres (`TEST_DATABASE_URL`, local and with "test" in its name) and made-up people. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach } from 'node:test';
import type { Pool } from 'pg';
import { createApp, type AppOptions } from './app.ts';
import { SESSION_COOKIE } from './auth.ts';
import { openDatabase } from './db.ts';
import type { Rules } from './limits.ts';
import type { Mail } from './mail.ts';
import { migrate, readMigrations } from './migrate.ts';
import type { Game } from './settings.ts';

const address = process.env.TEST_DATABASE_URL;
if (!address && process.env.CI) throw new Error('TEST_DATABASE_URL is not set');
if (address) {
  const { hostname, pathname } = new URL(address);
  if (!['localhost', '127.0.0.1'].includes(hostname) || !pathname.includes('test')) throw new Error('TEST_DATABASE_URL must be local, with "test" in the name of the database');
}
export const skip = address ? false : 'TEST_DATABASE_URL is not set';

export const ORIGIN = 'http://localhost:5173';
export const SECRET = 'a secret for the tests only, 32+ characters';
export const P1 = 'person-1@example.test';
export const P2 = 'person-2@example.test';

type Accounts = NonNullable<AppOptions['accounts']>;
export interface BrowserOptions {
  ip?: string;
  rules?: Rules;
  sendMail?: Accounts['sendMail'];
  store?: Accounts['store'];
  inspect?: Accounts['inspect'];
  cleaning?: Accounts['cleaning'];
  gameUrl?: string;
  /** The games that people may connect. */
  games?: readonly Game[];
  /** Without it, no picture is drawn. */
  draw?: Accounts['draw'];
  /** The ids of the objects of Git. */
  siteObjects?: Accounts['siteObjects'];
  /** Without it, the list of the gallery is always new. */
  gallerySeconds?: number;
}

/** Call it inside of `describe`: the tables are in a schema of their own, empty before each test, and gone at the end. */
export function testSite() {
  const schema = `test_${randomBytes(6).toString('hex')}`;
  let admin: Pool;
  /** What goes on after the answers, of all browsers of the test. */
  let work: Promise<void>[] = [];
  const settled = async (): Promise<void> => void (await Promise.all(work));
  const site = { pool: undefined as unknown as Pool, mails: [] as Mail[], logs: [] as string[], browser };

  before(async () => {
    admin = openDatabase(address!);
    await admin.query(`create schema ${schema}`);
    const url = new URL(address!);
    url.searchParams.set('options', `-c search_path=${schema}`);
    site.pool = openDatabase(url.href);
    assert.deepEqual(await migrate(site.pool), (await readMigrations()).map((m) => m.name));
  });
  after(async () => {
    await settled();
    await site.pool?.end();
    await admin?.query(`drop schema if exists ${schema} cascade`);
    await admin?.end();
  });
  beforeEach(async () => {
    // it still counts in the tables that are emptied here: the database would end one of both (deadlock)
    await settled();
    work = [];
    for (const table of ['profiles', 'reports', 'hidings', 'users', 'verifications', 'limits', 'blocked_addresses', 'removals']) await site.pool.query(`delete from ${table}`);
    [site.mails, site.logs] = [[], []];
  });

  /** A browser with its cookies. `settled` is done when the work after the answers is, also of the other browsers. */
  function browser({ ip = '192.0.2.1', rules, sendMail, store, inspect, cleaning, gameUrl, games, draw = async () => undefined, gallerySeconds = 0, siteObjects }: BrowserOptions = {}) {
    const app = createApp({
      accounts: { settings: { databaseUrl: '', secret: SECRET, origin: ORIGIN, mail: 'console', ...(gameUrl ? { gameUrl } : {}), ...(games ? { games } : {}) }, pool: site.pool, sendMail: sendMail ?? (async (mail) => void site.mails.push(mail)), store, inspect, cleaning, draw, gallerySeconds, siteObjects },
      ...(rules ? { rules } : {}),
      refusalMs: 0,
      log: (line) => site.logs.push(line),
    });
    const self = {
      routes: app.routes,
      cookie: '',
      /** The one that belongs to the last code. */
      codeCookie: '',
      /** To the server as it is, without a cookie. */
      fetch: (request: Request) => app(request, { connection: ip, after: (promise) => void work.push(promise) }),
      async send(method: string, path: string, body?: object, headers: Record<string, string> = {}) {
        const answer = await self.fetch(
          new Request(`${ORIGIN}${path}`, {
            method,
            headers: { ...(method === 'GET' ? {} : { origin: ORIGIN, 'content-type': 'application/json' }), 'user-agent': 'browser of the test', ...(self.cookie || self.codeCookie ? { cookie: [self.cookie, self.codeCookie].filter(Boolean).join('; ') } : {}), ...headers },
            ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
          }),
        );
        const set = answer.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
        if (set) self.cookie = /max-age=0/i.test(set) ? '' : set.split(';')[0]!;
        const code = answer.headers.getSetCookie().find((cookie) => cookie.startsWith('__Host-workshop-code='));
        if (code) self.codeCookie = code.split(';')[0]!;
        return { status: answer.status, headers: answer.headers, body: (await answer.json()) as Record<string, unknown> };
      },
      settled,
      async code(email: string): Promise<string> {
        assert.equal((await self.send('POST', '/api/sign-in/code', { email })).status, 202);
        await self.settled();
        return /\d{6}/.exec(site.mails.findLast((mail) => mail.to === email)?.text ?? '')?.[0] ?? assert.fail('no mail');
      },
      async signIn(email: string) {
        const answer = await self.send('POST', '/api/sign-in', { email, code: await self.code(email) });
        assert.equal(answer.status, 200);
        await site.pool.query('delete from limits');
        return answer;
      },
    };
    return self;
  }
  return site;
}
export type Browser = ReturnType<ReturnType<typeof testSite>['browser']>;
