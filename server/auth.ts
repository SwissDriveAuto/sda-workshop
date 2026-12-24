/**
 * The library for sessions and codes. Only `app.ts` calls it, function by function: its own addresses are not served.
 *
 * Two of its defaults are not used here, and tests look that they do not come back with an update: codes stored as they
 * are or as a hash without a key (there are only a million codes, so everybody with the database could try them all),
 * and the IP address and the browser name in each session.
 */
import { betterAuth } from 'better-auth';
import { emailOTP } from 'better-auth/plugins';
import type { Pool } from 'pg';
import { keyed } from './keyed.ts';
import { CODE, SESSION_SECONDS } from './limits.ts';

/** Without "secure" in its name: a browser keeps the `__Host-` prefix for this host, https and the path "/". */
export const SESSION_COOKIE = '__Host-workshop-session';

export interface AuthOptions {
  pool: Pool;
  secret: string;
  origin: string;
  sendCode(email: string, code: string): Promise<void>;
}

/** How the library names the code of an address, before the hash. */
const codeIdentifier = (email: string): string => `sign-in-otp-${email}`;
const hashIdentifier = (secret: string, identifier: string): string => keyed(secret, 'identifier', identifier);
/** The `identifier` in the table `verifications`. */
export const storedIdentifier = (secret: string, email: string): string => hashIdentifier(secret, codeIdentifier(email));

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
      storeIdentifier: { hash: async (identifier) => hashIdentifier(secret, identifier) },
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
