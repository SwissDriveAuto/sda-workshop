/**
 * The connection of a game with an account: the way of OAuth 2 with a code and PKCE (RFC 6749, RFC 7636), only as much of
 * it as docs/connect-a-game.md says. The person says yes on the page, the server of the game changes the code into a key,
 * and the key reads the own objects of this person (`own-objects.ts`) and nothing else.
 * Order of the locks: the profile, then its codes and connections. So a block or a deletion at the same moment wins.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { transaction } from './db.ts';
import { keyed, sameText } from './keyed.ts';
import { CONNECT_CODE_SECONDS, CONNECTION_SECONDS } from './limits.ts';
import type { Game } from './settings.ts';
import { lock } from './uploads.ts';

interface Server {
  pool: Pool;
  secret: string;
}

const random = (): string => randomBytes(32).toString('base64url');
/** What `random` gives, and also a challenge of PKCE. */
export const RANDOM = /^[\w-]{43}$/;
const VERIFIER = /^[\w.~-]{43,128}$/;

const codeHash = (secret: string, code: string): string => keyed(secret, 'connection-code', code);
const keyHash = (secret: string, key: string): string => keyed(secret, 'connection-key', key);
const sha256 = (text: string, form: 'hex' | 'base64url'): string => createHash('sha256').update(text).digest(form);

/** The game of these credentials; undefined for a wrong secret, an unknown game and one that is switched off. */
export function gameOf(games: readonly Game[], id: string, secret: string): Game | undefined {
  const game = games.find((each) => each.id === id);
  return sameText(sha256(secret, 'hex'), game?.secretHash ?? '') && game?.enabled ? game : undefined;
}

/** The person says yes: a code for the server of the game. An older one that nobody used ends. */
export async function allow({ pool, secret }: Server, profileId: string, game: Game, challenge: string): Promise<string> {
  const code = random();
  await transaction(pool, async (db) => {
    await lock(db, profileId);
    await db.query('delete from connection_codes where profile_id = $1 and game = $2', [profileId, game.id]);
    await db.query('insert into connection_codes (code_hash, profile_id, game, redirect_uri, challenge, ends_at) values ($1, $2, $3, $4, $5, now() + make_interval(secs => $6))', [codeHash(secret, code), profileId, game.id, game.redirect, challenge, CONNECT_CODE_SECONDS]);
  });
  return code;
}

/** Changes a code into a key, once. Undefined when it is not good; a try with a wrong proof uses it up too. */
export async function exchange({ pool, secret }: Server, game: Game, { code, verifier, redirect }: { code: string; verifier: string; redirect: string }): Promise<{ key: string; connection: string } | undefined> {
  const hash = codeHash(secret, code);
  return transaction(pool, async (db) => {
    const { rows: people } = await db.query('select p.id from connection_codes c join profiles p on p.id = c.profile_id where c.code_hash = $1 and c.game = $2 and not p.blocked and p.user_id is not null for update of p', [hash, game.id]);
    const { rows } = people[0]
      ? await db.query<{ profile: string; redirect: string; challenge: string; good: boolean }>('delete from connection_codes where code_hash = $1 returning profile_id as profile, redirect_uri as redirect, challenge, ends_at > now() as good', [hash])
      : { rows: [] };
    const found = rows[0];
    if (!found) {
      // used already, so somebody else has it too: the key that came from it ends
      await db.query('delete from connections where code_hash = $1 and game = $2', [hash, game.id]);
      return undefined;
    }
    if (!found.good || found.redirect !== redirect || !VERIFIER.test(verifier) || !sameText(sha256(verifier, 'base64url'), found.challenge)) return undefined;
    const key = random();
    await db.query('delete from connections where profile_id = $1 and game = $2', [found.profile, game.id]);
    const { rows: made } = await db.query<{ id: string }>('insert into connections (profile_id, game, key_hash, code_hash) values ($1, $2, $3, $4) returning id', [found.profile, game.id, keyHash(secret, key), hash]);
    return { key, connection: made[0]!.id };
  });
}

/** Of a connection `c`. */
const ALIVE = `c.used_at > now() - make_interval(secs => ${CONNECTION_SECONDS})`;

export interface Reader {
  connection: string;
  profile: string;
}
/** Whose objects a key reads; undefined when it opens nothing (any more). Notes the use, once a day. */
export async function readerOf({ pool, secret }: Server, games: readonly Game[], key: string): Promise<Reader | undefined> {
  if (!RANDOM.test(key)) return undefined;
  const { rows } = await pool.query<Reader & { note: boolean }>(
    `select c.id as connection, c.profile_id as profile, c.used_at < now() - interval '1 day' as note
     from connections c join profiles p on p.id = c.profile_id where c.key_hash = $1 and c.game = any($2) and not p.blocked and p.user_id is not null and ${ALIVE}`,
    [keyHash(secret, key), games.filter((game) => game.enabled).map((game) => game.id)],
  );
  const found = rows[0];
  if (found?.note) await pool.query('update connections set used_at = now() where id = $1', [found.connection]);
  return found && { connection: found.connection, profile: found.profile };
}

/** The game gives its key back. */
export const endKey = ({ pool, secret }: Server, game: Game, key: string): Promise<unknown> => pool.query('delete from connections where key_hash = $1 and game = $2', [keyHash(secret, key), game.id]);

export interface Connection {
  id: string;
  /** Its name, or its id when the settings do not have it any more. */
  game: string;
  createdAt: Date;
  usedAt: Date;
}
export async function connectionsOf(pool: Pool, games: readonly Game[], profileId: string): Promise<Connection[]> {
  const { rows } = await pool.query<Connection>(`select c.id, c.game, c.created_at as "createdAt", c.used_at as "usedAt" from connections c where c.profile_id = $1 and ${ALIVE} order by c.created_at desc`, [profileId]);
  return rows.map((row) => ({ ...row, game: games.find((game) => game.id === row.game)?.name ?? row.game }));
}

/** The person ends a connection. One that is gone already is no error. */
export const disconnect = (pool: Pool, profileId: string, id: string): Promise<unknown> => pool.query('delete from connections where id = $1 and profile_id = $2', [id, profileId]);
