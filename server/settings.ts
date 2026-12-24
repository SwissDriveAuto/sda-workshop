/** The settings of the server part, from the environment (names in `.env.example`). An error names the variable, never its value. */
import path from 'node:path';

/** A code by mail: where it goes. There is no real sender yet, so both work on this computer only. */
export type MailTarget = 'console' | { folder: string };

export interface AccountSettings {
  databaseUrl: string;
  /** Signs the cookies and is the key of every hash. */
  secret: string;
  /** The address of the site, as `https://example.test`. Requests that change something must come from it. */
  origin: string;
  mail: MailTarget;
  /** The header with the address of the visitor, set by the hosting. Undefined: the address of the connection. */
  ipHeader?: string;
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The settings of the accounts, or undefined while they are switched off, which is the default. */
export function readSettings(env: NodeJS.ProcessEnv): AccountSettings | undefined {
  const value = (name: string): string => env[name]?.trim() ?? '';
  const needed = (name: string): string => value(name) || fail(`${name} is not set`);
  const accounts = value('ACCOUNTS');
  if (accounts === '' || accounts === 'off') return undefined;
  if (accounts !== 'on') fail('ACCOUNTS is neither "on" nor "off"');

  const secret = readSecret(env);
  const site = needed('SITE_ORIGIN');
  const url = URL.canParse(site) ? new URL(site) : fail('SITE_ORIGIN is not an address');
  const local = LOCAL.has(url.hostname);
  if (url.origin !== site || (url.protocol !== 'https:' && !local)) fail('SITE_ORIGIN is not an origin with https, as https://example.test');

  const mail = needed('MAIL');
  if (mail !== 'console' && !mail.startsWith('folder:')) fail('MAIL is neither "console" nor "folder:<path>"');
  // the console of a server on the internet is a log, and a mail holds an address and a code
  if (!local) fail('MAIL: there is no sender for real mails yet, so the accounts work on localhost only');
  const ipHeader = value('CLIENT_IP_HEADER').toLowerCase();
  return {
    databaseUrl: needed('DATABASE_URL'),
    secret,
    origin: url.origin,
    mail: mail === 'console' ? 'console' : { folder: path.resolve(mail.slice('folder:'.length)) },
    ...(ipHeader ? { ipHeader } : {}),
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
