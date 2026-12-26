/**
 * The server part of the workshop: from a web request to a web response, without knowing what runs it. Every address
 * under `/api/` ends here. While the accounts are switched off, all of them answer 404 and nothing asks the database.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import type { Pool } from 'pg';
import { codeBrowser, createAuth, forBrowser, newCodeCookie, SESSION_COOKIE, type Auth } from './auth.ts';
import { connectRoutes, FOR_GAMES } from './connect-routes.ts';
import { gameRefusal, json, Refusal, refuse, waitFor, type Call, type Fields, type Routes } from './http.ts';
import type { Inspect } from './inspect.ts';
import { clientNetworks } from './ip.ts';
import { keyed, sameText } from './keyed.ts';
import { CLEANING, CODE, count, countNetworks, deleteOld, DRAWING, forgetCounts, FRESH_SECONDS, isFull, noticeCounts, RULES, type Count, type Rule, type Rules } from './limits.ts';
import { codeMail, decisionMail, type SendMail } from './mail.ts';
import { tellModerators, tellReleased, type Notices } from './notices.ts';
import type { Decided, Decision } from './reviews.ts';
import { accountOf, deleteAccount, inboxOf, isBlockedAddress, profileOf, setName, type Profile } from './profiles.ts';
import type { AccountSettings } from './settings.ts';
import { FILES, type DraftStore } from './storage.ts';
import { UPLOADS_PAGE } from '../src/addresses.ts';
import { previewRoutes } from './preview-routes.ts';
import { drawMissing, keepPicture } from './pictures.ts';
import { publicRoutes } from './public-routes.ts';
import { reviewRoutes } from './review-routes.ts';
import { uploadRoutes } from './upload-routes.ts';
import { cleaner, cleanStorage, cleanWaiting, hasApproved, type Uploads } from './uploads.ts';

export interface Surroundings {
  /** The address of the connection, where the server knows it. */
  connection?: string | undefined;
  /** Keeps the server awake until work that goes on after the answer is done. */
  after(work: Promise<void>): void;
}
export type App = (request: Request, around: Surroundings) => Promise<Response>;

export interface AppOptions {
  /** Undefined: the accounts are switched off. */
  accounts?: { settings: AccountSettings; pool: Pool; sendMail: SendMail; /** Undefined: the uploads are switched off. */ store?: DraftStore | undefined; /** Undefined: `/api/clean` is not there. */ cleaning?: { secret: string; store: DraftStore } | undefined; /** For the tests: another check of a zip. */ inspect?: Inspect | undefined; /** For the tests: another way to draw a picture. */ draw?: Uploads['draw']; /** For the tests: another time than `GALLERY_SECONDS`. */ gallerySeconds?: number | undefined; /** The ids of the objects of Git, which are in the site and not in the database. */ siteObjects?: readonly string[] | undefined } | undefined;
  rules?: Rules;
  /** A refused sign-in takes at least so long, ms: the time does not tell if there was a code. */
  refusalMs?: number;
  log?: (line: string) => void;
}

const MAX_BODY = 4096;

/**
 * The address as it is stored, or undefined. The library checks it again, but only after the answer: so everything that
 * it refuses (`z.email()`) must be refused here, or a person waits for a code that never comes.
 */
export function readEmail(value: unknown): string | undefined {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^(?=[^@]{1,64}@)(?:[a-z0-9_'+-]+\.)*[a-z0-9_'+-]*[a-z0-9_+-]@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(email) ? email : undefined;
}

export function createApp({ accounts, rules = RULES, refusalMs = 400, log = (line) => console.error(line) }: AppOptions): App & { /** Each as "METHOD address". */ routes: readonly string[] } {
  /** Only the kind of the error: its message or its details can hold an address. */
  const logError = (where: string, error: unknown): void => {
    const code = (error as { code?: unknown } | null)?.code;
    log(`[accounts] ${where}: ${error instanceof Error ? error.constructor.name : typeof error}${typeof code === 'string' ? ` ${code.slice(0, 40)}` : ''}`);
  };
  const routes = accounts ? accountRoutes(accounts, rules, refusalMs, logError, log) : {};

  const answer: App = async (request, around) => {
    const { pathname } = new URL(request.url);
    if (accounts?.store?.serve && pathname.startsWith(FILES)) return accounts.store.serve(request);
    const methods = Object.hasOwn(routes, pathname) ? routes[pathname] : undefined;
    if (!accounts || !methods) return refuse(404, 'not-found');
    const route = Object.hasOwn(methods, request.method) ? methods[request.method] : undefined;
    if (!route && pathname === '/api/clean') return refuse(404, 'not-found');
    if (!route) return refuse(405, 'method', { allow: Object.keys(methods).join(', ') });
    try {
      const body = request.method === 'GET' || request.method === 'OPTIONS' ? {} : FOR_GAMES.has(pathname) ? await readForm(request) : await readChange(request, accounts.settings.origin);
      return await route({ request, around, body });
    } catch (error) {
      if (error instanceof Refusal) return error.response;
      logError(`${request.method} ${pathname}`, error);
      return FOR_GAMES.has(pathname) ? gameRefusal(500, 'server_error').response : refuse(500, 'server');
    }
  };
  return Object.assign(answer, { routes: Object.entries(routes).flatMap(([address, methods]) => Object.keys(methods).map((method) => `${method} ${address}`)) });
}

/** Undefined when it is too large. */
async function readText(request: Request): Promise<string | undefined> {
  let text = '';
  const decoder = new TextDecoder();
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > MAX_BODY) return undefined;
    text += decoder.decode(part, { stream: true });
  }
  return text;
}

/** The body of a request from the server of a game, as RFC 6749 wants it. It proves who it is with its secret, so it may come from anywhere. */
async function readForm(request: Request): Promise<Fields> {
  const form = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() === 'application/x-www-form-urlencoded';
  const fields = new URLSearchParams(form ? await readText(request) : undefined);
  if (!fields.size || new Set(fields.keys()).size !== fields.size) throw gameRefusal(400, 'invalid_request');
  return Object.fromEntries(fields);
}

/** The body of a request that changes something: from the own site, as JSON, and small. */
async function readChange(request: Request, origin: string): Promise<Fields> {
  if (request.headers.get('origin') !== origin) throw new Refusal(403, 'origin');
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new Refusal(415, 'request');
  const text = await readText(request);
  if (text === undefined) throw new Refusal(413, 'request');
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Fields;
  } catch {
    // answered below
  }
  throw new Refusal(400, 'request');
}

function accountRoutes({ settings, pool, sendMail, store, cleaning, inspect, draw, gallerySeconds, siteObjects }: NonNullable<AppOptions['accounts']>, rules: Rules, refusalMs: number, logError: (where: string, error: unknown) => void, log: (line: string) => void): Routes {
  const clean = store && cleaner({ pool, store });
  /** After the answer: nobody waits for the storage. */
  const cleanAfter = ({ around }: Pick<Call, 'around'>): void => {
    if (clean) around.after(clean().then(() => undefined, (error: unknown) => logError('cleaning the storage', error)));
  };
  const { secret, origin, ipHeader } = settings;
  // the library waits for the mail, but says nothing about its error
  const mailCode = (email: string, code: string): Promise<void> => sendMail(codeMail(email, code, CODE.seconds / 60)).catch((error: unknown) => logError('sending a mail', error));
  const auth = createAuth({ pool, secret, origin, sendCode: mailCode });
  const addressKey = (email: string, network?: string): string => keyed(secret, 'limit', `address ${inboxOf(email)}${network ? ` ${network}` : ''}`);
  /** The codes for an address: all of them, and those that this network asked for (the /48 of an IPv6 address). */
  const countCodes = (email: string, { request, around }: Pick<Call, 'request' | 'around'>): Count[] => [
    { key: addressKey(email), rules: rules.codesPerAddress },
    { key: addressKey(email, clientNetworks(request, around.connection, ipHeader).at(-1)), rules: rules.codesPerAddressAndNetwork },
  ];
  const countVisitor = (what: 'codes' | 'tries' | 'previews' | 'reports' | 'games' | 'secrets' | 'keys', { request, around }: Call, each: readonly Rule[]): Count[] => countNetworks(clientNetworks(request, around.connection, ipHeader), each, (network) => keyed(secret, 'limit', `${what} ${network}`));

  /** Counts, or ends the answer with the time to wait. */
  async function limit(counts: Parameters<typeof count>[1]): Promise<void> {
    const wait = await count(pool, counts);
    if (wait) throw waitFor(wait);
  }

  /**
   * Everything that depends on the address happens here, after the answer: neither its words nor its time tell a
   * visitor if there is an account, if it is blocked, or if a mail went out.
   */
  async function sendCode(email: string, browser: string): Promise<void> {
    const account = await accountOf(pool, email);
    if (account ? account.blocked : await isBlockedAddress(pool, secret, email)) return;
    // a part of the mails of a day is kept for people with an account
    const full = await count(pool, [{ key: 'mails', rules: rules.mails }, ...(account ? [] : [{ key: 'mails-to-new', rules: rules.mailsToNew }])]);
    if (full === undefined) await forBrowser(browser, () => auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } }));
    await deleteOld(pool);
  }

  const profileOrRefuse = async (request: Request): Promise<Profile> => (await signedInOrRefuse(auth, pool, request)).profile;

  /** A mail after a review, as long as the mails of the day last. The page of the author says the same. */
  function tellAuthor({ around }: Call, { email, object, name, number }: Decided, decision: Decision, reason: string): void {
    if (!email) return;
    const send = async (): Promise<void> => {
      if (await count(pool, noticeCounts(rules))) return;
      await sendMail(decisionMail(email, { name, number }, decision, reason, `${origin}${UPLOADS_PAGE}#${object}`));
    };
    around.after(send().catch((error: unknown) => logError('sending a mail', error)));
  }

  const notices: Notices = { pool, secret, rules, origin, sendMail, logError };
  const tellAfter = ({ around }: Call, options: Parameters<typeof tellModerators>[1]): void => around.after(tellModerators(notices, options).catch((error: unknown) => logError('telling the moderators', error)));

  /** After a decision, and after its answer: the mail, and the picture of an approved object. */
  function afterDecision(call: Call, decided: Decided, decision: Decision, reason: string): void {
    tellAuthor(call, decided, decision, reason);
    if (store && decision === 'approved') call.around.after(keepPicture({ pool, store, draw }, decided.review).catch((error: unknown) => logError('drawing a picture', error)));
  }

  /** `known`: the person has an account. For all others the reports of a day end earlier. */
  async function limitReport(call: Call, known: boolean): Promise<void> {
    const visitors = known ? [] : [{ key: 'reports-of-visitors', rules: rules.reportsOfVisitors }];
    for (const all of visitors) if (await isFull(pool, all)) throw new Refusal(503, 'reports');
    await limit([...countVisitor('reports', call, rules.reportsPerNetwork), { key: 'reports', rules: rules.reports }, ...visitors]);
  }

  async function signIn(email: string, code: string, browser: string): Promise<{ headers: Headers; profile: Profile } | undefined> {
    let result: { headers: Headers; response: { user: { id: string } } };
    try {
      result = await forBrowser(browser, () => auth.api.signInEmailOTP({ body: { email, otp: code }, returnHeaders: true }));
    } catch (error) {
      // a wrong, an old and a missing code, and too many tries
      if (isRefusal(error)) return undefined;
      throw error;
    }
    const profile = await profileOf(pool, result.response.user.id);
    if (!profile.blocked) return { headers: result.headers, profile };
    // blocked between the mail and the code
    await pool.query('delete from sessions where user_id = $1', [result.response.user.id]);
    return undefined;
  }

  return {
    ...(store ? { ...uploadRoutes({ pool, store, secret, rules, inspect, log }, async (request) => (await profileOrRefuse(request)).id, cleanAfter), ...reviewRoutes({ pool, store, secret, rules, inspect }, profileOrRefuse, afterDecision, (call, submitter) => tellAfter(call, { submitter })), ...publicRoutes({ pool, store, secret, rules, inspect, gallerySeconds }, { personOf: profileOrRefuse, visitorOf: async (request) => (await signedIn(auth, pool, request))?.profile }, limitReport, siteObjects), ...previewRoutes({ pool, store, secret, rules }, { origin, game: settings.gameUrl }, profileOrRefuse, (call) => limit(countVisitor('previews', call, rules.previewsPerNetwork))) } : {}),
    ...(store && settings.games ? connectRoutes({ pool, store, secret, rules }, { origin, games: settings.games, personOf: (request) => signedIn(auth, pool, request), networks: countVisitor }) : {}),
    ...(cleaning
      ? {
          // the timer of the hosting asks once a day; it may ask twice, also at the same time
          '/api/clean': {
            GET: async (call: Call) => {
              if (!sameText(call.request.headers.get('authorization') ?? '', `Bearer ${cleaning.secret}`)) return refuse(404, 'not-found');
              const until = performance.now() + CLEANING.routeMs;
              // beside the cleaning, so that neither waits for the other
              if (store) tellAfter(call, { until });
              return json(200, { ...(store ? { mails: await tellReleased(notices, until) } : {}), tables: await cleanStorage({ pool, store: cleaning.store }, { until }), waiting: await cleanWaiting(cleaning.store, { until }), ...(store ? { pictures: await drawMissing({ pool, store, draw }, { most: DRAWING.again, until }) } : {}) });
            },
          },
        }
      : {}),
    '/api/sign-in/code': {
      POST: async (call) => {
        const email = readEmail(call.body.email);
        if (!email) return refuse(400, 'email');
        await limit([
          ...countCodes(email, call),
          ...countVisitor('codes', call, rules.codesPerNetwork),
        ]);
        // the same for everybody, also for people with an account
        if (await isFull(pool, { key: 'mails', rules: rules.mails })) return refuse(503, 'mails');
        const { browser, cookie } = newCodeCookie();
        call.around.after(sendCode(email, browser).catch((error: unknown) => logError('sending a code', error)));
        return json(202, { minutes: CODE.seconds / 60 }, { 'set-cookie': cookie });
      },
    },
    '/api/sign-in': {
      POST: async (call) => {
        const started = performance.now();
        const email = readEmail(call.body.email);
        const code = typeof call.body.code === 'string' ? call.body.code.replace(/\s/g, '') : '';
        if (!email) return refuse(400, 'email');
        await limit(countVisitor('tries', call, rules.triesPerNetwork));
        // without its cookie nothing is compared, so a try from another browser takes none from the person
        const browser = codeBrowser(call.request);
        const signedIn = browser && /^\d+$/.test(code) && code.length === CODE.length ? await signIn(email, code, browser) : undefined;
        if (signedIn) return json(200, { name: signedIn.profile.name, role: signedIn.profile.role }, cookiesOf(signedIn.headers));
        await sleep(Math.max(0, refusalMs - (performance.now() - started)));
        return refuse(400, 'code');
      },
    },
    '/api/sign-out': {
      POST: async ({ request }) => json(200, {}, await endSession(auth, request)),
    },
    '/api/me': {
      GET: async ({ request }) => {
        const person = await signedIn(auth, pool, request);
        return json(200, person ? { signedIn: true, email: person.email, name: person.profile.name, role: person.profile.role, approved: await hasApproved(pool, person.profile.id), fresh: person.fresh } : { signedIn: false });
      },
      DELETE: async ({ request, around, body }) => {
        const person = await signedInOrRefuse(auth, pool, request);
        if (!person.fresh) return refuse(403, 'fresh');
        const headers = await endSession(auth, request);
        await deleteAccount(pool, secret, person.userId, body.keepName === true);
        for (const { key, rules: each } of countCodes(person.email, { request, around })) await forgetCounts(pool, key, each);
        cleanAfter({ around });
        return json(200, {}, headers);
      },
    },
    '/api/me/name': {
      PUT: async ({ request, body }) => {
        const { profile } = await signedInOrRefuse(auth, pool, request);
        const result = await setName(pool, profile.id, typeof body.name === 'string' ? body.name : '');
        return 'problem' in result ? refuse(400, `name-${result.problem}`) : json(200, result);
      },
    },
  };
}

interface Person {
  userId: string;
  email: string;
  profile: Profile;
  /** Signed in a few minutes ago. */
  fresh: boolean;
}

/** Who sends the request: undefined without a valid session, and for a blocked account. */
async function signedIn(auth: Auth, pool: Pool, request: Request): Promise<Person | undefined> {
  // the library would take a connection to the database also for a visitor who never signed in
  if (!request.headers.get('cookie')?.includes(`${SESSION_COOKIE}=`)) return undefined;
  const found = await auth.api.getSession({ headers: request.headers });
  if (!found) return undefined;
  const profile = await profileOf(pool, found.user.id);
  if (profile.blocked) return undefined;
  return { userId: found.user.id, email: found.user.email, profile, fresh: Date.now() - found.session.createdAt.getTime() < FRESH_SECONDS * 1000 };
}
async function signedInOrRefuse(auth: Auth, pool: Pool, request: Request): Promise<Person> {
  const person = await signedIn(auth, pool, request);
  if (!person) throw new Refusal(401, 'signed-out');
  return person;
}

/** Ends the session of the request; the headers that take its cookie away. */
const endSession = async (auth: Auth, request: Request): Promise<Headers> => cookiesOf((await auth.api.signOut({ headers: request.headers, returnHeaders: true })).headers);

/** Only the cookies of an answer of the library. */
function cookiesOf(from: Headers): Headers {
  const headers = new Headers();
  for (const cookie of from.getSetCookie()) headers.append('set-cookie', cookie);
  return headers;
}

/** The library refuses with an error that has a status below 500. */
const isRefusal = (error: unknown): boolean => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500;
};
