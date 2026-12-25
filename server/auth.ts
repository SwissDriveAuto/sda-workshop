/**
 * The library for sessions and codes. Only `app.ts` calls it, function by function: its own addresses are not served.
 *
 * Two of its defaults are not used here, and tests look that they do not come back with an update: codes stored as they
 * are or as a hash without a key (there are only a million codes, so everybody with the database could try them all),
 * and the IP address and the browser name in each session.
 *
 * A code belongs to the browser that asked for it. The library knows only one code for an address: a stranger who knows
 * the address could end the code of the person with five wrong tries, or by asking for another one. So the name under
 * which a code is stored also has the random text that this browser got in a cookie (`forBrowser`). Without it, no code
 * is found, and nothing is compared. How many codes an address gets in a day is limited in `app.ts`, whoever asks.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { emailOTP } from 'better-auth/plugins';
import type { Pool } from 'pg';
import { keyed } from './keyed.ts';
import { CODE, SESSION_SECONDS } from './limits.ts';

/** Without "secure" in its name: a browser keeps the `__Host-` prefix for this host, https and the path "/". */
export const SESSION_COOKIE = '__Host-workshop-session';

/** The cookie of a browser that asked for a code. */
const CODE_COOKIE = '__Host-workshop-code';
/** For each code a new random text, so a browser has one open code: the last one. */
export function newCodeCookie(): { browser: string; cookie: string } {
  const browser = randomBytes(32).toString('base64url');
  return { browser, cookie: `${CODE_COOKIE}=${browser}; Path=/; Max-Age=${CODE.seconds}; HttpOnly; Secure; SameSite=Strict` };
}
/** The text in the cookie of a request, or undefined. */
export const codeBrowser = (request: Request): string | undefined => new RegExp(`(?:^|;\\s*)${CODE_COOKIE}=([\\w-]{43})(?:;|$)`).exec(request.headers.get('cookie') ?? '')?.[1];

const browsers = new AsyncLocalStorage<string>();
/** Runs `work` of the library for the codes of this browser. */
export const forBrowser = <T>(browser: string, work: () => Promise<T>): Promise<T> => browsers.run(browser, work);

export interface AuthOptions {
  pool: Pool;
  secret: string;
  origin: string;
  sendCode(email: string, code: string): Promise<void>;
}

/** How the library names the code of an address, before the hash. */
const codeIdentifier = (email: string): string => `sign-in-otp-${email}`;
const hashIdentifier = (secret: string, identifier: string): string => `${keyed(secret, 'identifier', identifier)}.`;
/** With this begins the `identifier` in the table `verifications`, for every browser that asked for this address. */
export const storedIdentifiers = (secret: string, email: string): string => hashIdentifier(secret, codeIdentifier(email));

function hashForBrowser(secret: string, identifier: string): string {
  const browser = browsers.getStore();
  if (!browser) throw new Error('a code without its browser');
  return hashIdentifier(secret, identifier) + keyed(secret, 'identifier', `${identifier}\0${browser}`);
}

export function createAuth({ pool, secret, origin, sendCode }: AuthOptions) {
  return betterAuth({
    database: pool,
    secret: keyed(secret, 'library', ''),
    baseURL: origin,
    trustedOrigins: [origin],
    // `app.ts` has limits of its own, and its log names no person
    rateLimit: { enabled: false },
    logger: { disabled: true },
    telemetry: { enabled: false },
    user: { modelName: 'users', fields: { emailVerified: 'email_verified', createdAt: 'created_at', updatedAt: 'updated_at' } },
    session: {
      modelName: 'sessions',
      fields: { userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', createdAt: 'created_at', updatedAt: 'updated_at' },
      expiresIn: SESSION_SECONDS,
      disableSessionRefresh: true,
    },
    account: {
      modelName: 'accounts',
      fields: {
        userId: 'user_id', accountId: 'account_id', providerId: 'provider_id', accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at', refreshTokenExpiresAt: 'refresh_token_expires_at', createdAt: 'created_at', updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
      storeIdentifier: { hash: async (identifier) => hashForBrowser(secret, identifier) },
    },
    databaseHooks: {
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
    },
    advanced: {
      ipAddress: { disableIpTracking: true },
      cookies: { session_token: { name: SESSION_COOKIE, attributes: { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } } },
      // the name above is complete: no other prefix before it
      useSecureCookies: false,
    },
    plugins: [
      emailOTP({
        otpLength: CODE.length,
        expiresIn: CODE.seconds,
        allowedAttempts: CODE.tries,
        storeOTP: { hash: async (code) => keyed(secret, 'code', code) },
        sendVerificationOTP: ({ email, otp }) => sendCode(email, otp),
      }),
    ],
  });
}
export type Auth = ReturnType<typeof createAuth>;
