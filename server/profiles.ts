/** What the workshop knows about a person: public name, role, blocked or not. */
import { DatabaseError, type Pool, type PoolClient } from 'pg';
import { storedIdentifiers } from './auth.ts';
import { transaction } from './db.ts';
import { keyed } from './keyed.ts';
import { BLOCKED_SECONDS } from './limits.ts';
import { checkName, type NameProblem } from './names.ts';
import { deleteAllDrafts } from './uploads.ts';

export const ROLES = ['contributor', 'reviewer', 'maintainer'] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (text: string): text is Role => (ROLES as readonly string[]).includes(text);
/** Whether `role` may do what `needed` may do: each role may also do what those before it may. */
export const atLeast = (role: Role, needed: Role): boolean => ROLES.indexOf(role) >= ROLES.indexOf(needed);

export interface Profile {
  id: string;
  /** Null until the person has chosen one. */
  name: string | null;
  role: Role;
  blocked: boolean;
}
/** Of a profile `p`: a maintainer may block it on a page, so also nobody the own one. Those of maintainers are for the operator. */
export const MAY_BLOCK = "(p.user_id is not null and p.role <> 'maintainer')";
const FIELDS = 'p.id, p.name, p.role, p.blocked';

/** The profile of an account, made at the first call. Read anew for each request, so a new role or a block works at once. */
export async function profileOf(pool: Pool, userId: string): Promise<Profile> {
  await pool.query('insert into profiles (user_id) values ($1) on conflict (user_id) do nothing', [userId]);
  const { rows } = await pool.query<Profile>(`select ${FIELDS} from profiles p where p.user_id = $1`, [userId]);
  return rows[0]!;
}

/** The account of an address: undefined when there is none. */
export async function accountOf(pool: Pool, email: string): Promise<{ userId: string; blocked: boolean } | undefined> {
  const { rows } = await pool.query<{ userId: string; blocked: boolean }>(
    'select u.id as "userId", coalesce(p.blocked, false) as blocked from users u left join profiles p on p.user_id = u.id where u.email = $1',
    [email],
  );
  return rows[0];
}

/** Sets the public name; answers it, or why not. */
export async function setName(pool: Pool, profileId: string, text: string): Promise<{ name: string } | { problem: NameProblem | 'taken' }> {
  const checked = checkName(text);
  if ('problem' in checked) return checked;
  try {
    await pool.query('update profiles set name = $2, name_key = $3 where id = $1', [profileId, checked.name, checked.key]);
    return { name: checked.name };
  } catch (error) {
    if (error instanceof DatabaseError && error.code === '23505') return { problem: 'taken' };
    throw error;
  }
}

/** Gives a role and notes it. `by`: the profile of the maintainer who does it, null for the command of the operator. */
export async function setRole(pool: Pool, profileId: string, role: Role, by: string | null): Promise<void> {
  await transaction(pool, async (db) => {
    const { rowCount } = await db.query('update profiles set role = $2 where id = $1 and role <> $2', [profileId, role]);
    if (rowCount) await db.query('insert into role_changes (profile_id, role, changed_by) values ($1, $2, $3)', [profileId, role, by]);
  });
}

/** Blocks an account and ends its sessions and its connections with games, or lets it in again: the connections do not come back. */
export async function setBlocked(pool: Pool, userId: string, blocked: boolean): Promise<void> {
  await transaction(pool, async (db) => {
    const { rows } = await db.query<{ id: string }>('select id from profiles where user_id = $1 for update', [userId]);
    if (rows[0]) await changeBlocked(db, rows[0].id, blocked, null);
  });
}
/** The same inside of a transaction, by profile, and noted. `by`: as in `setRole`. */
export async function changeBlocked(db: PoolClient, profileId: string, blocked: boolean, by: string | null): Promise<void> {
  const { rows } = await db.query<{ userId: string }>('update profiles set blocked = $2 where id = $1 and blocked <> $2 returning user_id as "userId"', [profileId, blocked]);
  if (!rows[0]) return;
  await db.query('insert into block_changes (profile_id, blocked, changed_by) values ($1, $2, $3)', [profileId, blocked, by]);
  if (!blocked) return;
  await db.query('delete from sessions where user_id = $1', [rows[0].userId]);
  await endConnections(db, profileId);
}

/** Ends the connections with games, also those on their way. The caller has locked the profile. */
async function endConnections(db: PoolClient, profileId: string): Promise<void> {
  for (const table of ['connection_codes', 'connections']) await db.query(`delete from ${table} where profile_id = $1`, [profileId]);
}

/** Many mail services bring a+1@ and a+2@ to the inbox of a@: they count as one. */
export const inboxOf = (email: string): string => email.replace(/\+[^@]*@/, '@');
/** The hashes that a blocked address can have: of its inbox, and of the address itself in rows from before the inbox counted. */
const blockedHashes = (secret: string, email: string): string[] => [inboxOf(email), email].map((one) => keyed(secret, 'blocked', one));

/** The blocked accounts of the inbox of this address, also under another address. */
export async function blockedOfInbox(pool: Pool, email: string): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>("select u.id from profiles p join users u on u.id = p.user_id where p.blocked and regexp_replace(u.email, '\\+[^@]*@', '@') = $1 order by u.email", [inboxOf(email)]);
  return rows.map(({ id }) => id);
}

/** Whether the inbox of this address has a blocked account, or had one that was deleted less than a year ago. */
export async function isBlockedAddress(pool: Pool, secret: string, email: string): Promise<boolean> {
  const { rowCount } = await pool.query('select 1 from blocked_addresses where address = any($1) and ends_at > now()', [blockedHashes(secret, email)]);
  return !!rowCount || (await blockedOfInbox(pool, email)).length > 0;
}
/** Lets the address of a blocked account that was deleted in again; false when there is no such address. */
export async function forgetBlockedAddress(pool: Pool, secret: string, email: string): Promise<boolean> {
  const { rowCount } = await pool.query('delete from blocked_addresses where address = any($1)', [blockedHashes(secret, email)]);
  return !!rowCount;
}

/**
 * Deletes an account with everything of it: address, sessions, open code, name and role. Only of a blocked one a hash
 * of the address stays for a year, so that the person cannot come back at once. The drafts go too, with their files.
 * Approved versions stay, with a profile without its user. `keepName`: their credits stay as they are, and so does the
 * public name; else the releases name an "Anonymous contributor".
 */
export async function deleteAccount(pool: Pool, secret: string, userId: string, keepName = false): Promise<void> {
  await transaction(pool, async (db) => {
    const { rows: own } = await db.query<{ id: string; blocked: boolean }>('select id, blocked from profiles where user_id = $1 for update', [userId]);
    if (own[0]) {
      const { id } = own[0];
      await endConnections(db, id);
      if (await deleteAllDrafts(db, id)) {
        await db.query("update profiles set user_id = null, role = 'contributor', blocked = false, anonymous = not $2, name = case when $2 then name end, name_key = case when $2 then name_key end where id = $1", [id, keepName]);
        for (const table of ['role_changes', 'block_changes']) await db.query(`delete from ${table} where profile_id = $1`, [id]);
        // reports stay, but not whose they were
        await db.query('update reports set profile_id = null where profile_id = $1', [id]);
      } else await db.query('delete from profiles where id = $1', [id]);
    }
    const { rows } = await db.query<{ email: string }>('delete from users where id = $1 returning email', [userId]);
    if (!rows[0]) return;
    await db.query('delete from verifications where starts_with(identifier, $1)', [storedIdentifiers(secret, rows[0].email)]);
    if (own[0]?.blocked)
      await db.query('insert into blocked_addresses (address, ends_at) values ($1, now() + make_interval(secs => $2)) on conflict (address) do update set ends_at = excluded.ends_at', [
        keyed(secret, 'blocked', inboxOf(rows[0].email)),
        BLOCKED_SECONDS,
      ]);
  });
}
