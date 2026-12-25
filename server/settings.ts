/** The settings of the server part, from the environment (names in `.env.example`). An error names the variable, never its value. */
import path from 'node:path';
import { isMailService, MAIL_SERVICES, type MailTarget } from './mail.ts';
import type { UploadStorage } from './storage.ts';

/** A game that people may connect with their account. */
export interface Game {
  id: string;
  /** What people read. */
  name: string;
  /** The one address to which a person comes back. */
  redirect: string;
  /** The SHA-256 of its secret, in lowercase hex. */
  secretHash: string;
  enabled: boolean;
}
/** So a person has at most as many keys. */
const MOST_GAMES = 20;

export interface AccountSettings {
  databaseUrl: string;
  /** Signs the cookies and is the key of every hash. */
  secret: string;
  /** The address of the site, as `https://example.test`. Requests that change something must come from it. */
  origin: string;
  mail: MailTarget;
  /** Mails for all people in a day. Undefined: the number of `limits.ts`. */
  mailsPerDay?: number;
  /** The header with the address of the visitor, set by the hosting. Undefined: the address of the connection. */
  ipHeader?: string;
  /** Where uploads go. Undefined: they are switched off. */
  uploads?: UploadStorage;
  /** The address of a game that reads the links to a draft, without a part behind #. Undefined: the page only offers the link to copy. */
  gameUrl?: string;
  /** The games that people may connect. Undefined: this is switched off. */
  games?: readonly Game[];
  /** The daily cleaning by a request of the hosting, also while the uploads are off. Undefined: only the command cleans. */
  cleaning?: { secret: string; storage: UploadStorage };
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The settings of the accounts, or undefined while they are switched off, which is the default. */
export function readSettings(env: NodeJS.ProcessEnv): AccountSettings | undefined {
  const { value, needed } = reader(env);
  const accounts = value('ACCOUNTS');
  const uploads = value('UPLOADS');
  if (uploads !== '' && uploads !== 'on' && uploads !== 'off') fail('UPLOADS is neither "on" nor "off"');
  if (accounts === '' || accounts === 'off') return uploads === 'on' ? fail('UPLOADS needs ACCOUNTS=on') : undefined;
  if (accounts !== 'on') fail('ACCOUNTS is neither "on" nor "off"');

  const secret = readSecret(env);
  const { url, local } = readSite(needed);

  const mail = readMail(needed, local);
  const mailsPerDay = value('MAILS_PER_DAY');
  if (mailsPerDay && !/^[1-9]\d{0,5}$/.test(mailsPerDay)) fail('MAILS_PER_DAY is not a whole number from 1 to 999999');
  const cronSecret = value('CRON_SECRET');
  if (cronSecret && !/^[\x21-\x7e]{16,}$/.test(cronSecret)) fail('CRON_SECRET is shorter than 16 characters, or has one that does not fit into a header');
  const gameUrl = uploads === 'on' ? readGame(value('GAME_URL'), local) : undefined;
  const games = uploads === 'on' ? readGames(value('CONNECT_GAMES')) : [];
  const ipHeader = value('CLIENT_IP_HEADER').toLowerCase();
  return {
    databaseUrl: needed('DATABASE_URL'),
    secret,
    origin: url.origin,
    mail,
    ...(mailsPerDay ? { mailsPerDay: Number(mailsPerDay) } : {}),
    ...(ipHeader ? { ipHeader } : {}),
    ...(uploads === 'on' ? { uploads: readStorage(env) } : {}),
    ...(gameUrl ? { gameUrl } : {}),
    ...(games.length ? { games } : {}),
    ...(cronSecret && value('UPLOADS_STORAGE') ? { cleaning: { secret: cronSecret, storage: readStorage(env) } } : {}),
  };
}

interface Reader {
  /** Empty when it is not set. */
  value(name: string): string;
  needed(name: string): string;
}
function reader(env: NodeJS.ProcessEnv): Reader {
  const value = (name: string): string => env[name]?.trim() ?? '';
  return { value, needed: (name) => value(name) || fail(`${name} is not set`) };
}

function readMail(needed: Reader['needed'], local: boolean): MailTarget {
  const mail = needed('MAIL');
  if (isMailService(mail)) {
    const { keyName } = MAIL_SERVICES[mail];
    const [key, from] = [needed(keyName), needed('MAIL_FROM')];
    // both go into a request as they are; an error of the request could repeat the key
    if (!/^[\x21-\x7e]+$/.test(key)) fail(`${keyName} has a character that no key has`);
    if (!/^(?:[^<>@"\p{Cc}]+ <[^\s<>@]+@[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+)$/u.test(from)) fail('MAIL_FROM is neither an address nor "Name <address>"');
    return { service: mail, key, from };
  }
  if (mail !== 'console' && !/^folder:./.test(mail)) fail(`MAIL is none of "console", "folder:<path>", ${Object.keys(MAIL_SERVICES).map((name) => `"${name}"`).join(', ')}`);
  // the console of a server on the internet is a log, and a mail holds an address and a code
  if (!local) fail('MAIL: "console" and "folder:<path>" work on localhost only');
  return mail === 'console' ? 'console' : { folder: path.resolve(mail.slice('folder:'.length)) };
}

function readSite(needed: Reader['needed']): { url: URL; local: boolean } {
  const site = needed('SITE_ORIGIN');
  const url = URL.canParse(site) ? new URL(site) : fail('SITE_ORIGIN is not an address');
  const local = LOCAL.has(url.hostname);
  if (url.origin !== site || (url.protocol !== 'https:' && !local)) fail('SITE_ORIGIN is not an origin with https, as https://example.test');
  return { url, local };
}

function readGame(game: string, local: boolean): string | undefined {
  if (!game) return undefined;
  const url = URL.canParse(game) ? new URL(game) : fail('GAME_URL is not an address');
  // the page adds its own part behind the #
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || game.includes('#')) fail('GAME_URL is not an address with https and without #, as https://game.example.test/');
  return url.href;
}

function readGames(text: string): Game[] {
  let list: unknown;
  try {
    list = JSON.parse(text || '[]');
  } catch {
    // answered below
  }
  if (!Array.isArray(list) || list.length > MOST_GAMES) fail(`CONNECT_GAMES is not a JSON list of at most ${MOST_GAMES} games`);
  const games = (list as unknown[]).map((entry, i): Game => {
    const { id, name, redirect, secretHash, enabled } = (entry ?? {}) as Record<string, unknown>;
    const wrong = (field: string, need: string): never => fail(`CONNECT_GAMES: "${field}" of game ${i + 1} is not ${need}`);
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return wrong('id', '1 to 40 of a to z, 0 to 9 and -');
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || /\p{C}/u.test(name)) return wrong('name', 'a text of at most 60 letters');
    const url = typeof redirect === 'string' && URL.canParse(redirect) ? new URL(redirect) : undefined;
    if (typeof redirect !== 'string' || !url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.has(url.hostname))) || url.username || url.password || redirect.includes('#')) return wrong('redirect', 'an address with https and without #');
    if (typeof secretHash !== 'string' || !/^[0-9a-f]{64}$/.test(secretHash)) return wrong('secretHash', 'a SHA-256 in lowercase hex');
    // never a guess: a typing error must not leave a game switched on
    if (typeof enabled !== 'boolean') return wrong('enabled', 'true or false');
    return { id, name: name.trim(), redirect, secretHash, enabled };
  });
  return new Set(games.map((game) => game.id)).size === games.length ? games : fail('CONNECT_GAMES has an id twice');
}

/**
 * Where uploads go, also while they are switched off: the files that are there must still be deleted.
 * A folder works for a site on this computer only: the files would come from the address of the site.
 */
export function readStorage(env: NodeJS.ProcessEnv): UploadStorage {
  const { value, needed } = reader(env);
  const { local } = readSite(needed);
  const storage = needed('UPLOADS_STORAGE');
  if (storage.startsWith('folder:') && storage.length > 'folder:'.length) return local ? { folder: path.resolve(storage.slice('folder:'.length)) } : fail('UPLOADS_STORAGE: a folder works on localhost only');
  if (storage !== 's3') fail('UPLOADS_STORAGE is neither "s3" nor "folder:<path>"');
  return {
    endpoint: URL.canParse(needed('UPLOADS_S3_ENDPOINT')) ? value('UPLOADS_S3_ENDPOINT') : fail('UPLOADS_S3_ENDPOINT is not an address'),
    region: value('UPLOADS_S3_REGION') || 'us-east-1',
    bucket: needed('UPLOADS_S3_BUCKET'),
    accessKeyId: needed('UPLOADS_S3_ACCESS_KEY_ID'),
    secretAccessKey: needed('UPLOADS_S3_SECRET_ACCESS_KEY'),
    forcePathStyle: value('UPLOADS_S3_FORCE_PATH_STYLE') !== 'false',
  };
}

/** The key of the hashes, also for the command `npm run accounts`. */
export function readSecret(env: NodeJS.ProcessEnv): string {
  const secret = env.ACCOUNTS_SECRET?.trim() || fail('ACCOUNTS_SECRET is not set');
  return secret.length < 32 ? fail('ACCOUNTS_SECRET is shorter than 32 characters') : secret;
}

function fail(problem: string): never {
  throw new Error(problem);
}
