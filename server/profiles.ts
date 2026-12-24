/** What the workshop knows about a person: public name, role, blocked or not. */
import { DatabaseError, type Pool } from 'pg';
import { storedIdentifier } from './auth.ts';
import { transaction } from './db.ts';
import { checkName, type NameProblem } from './names.ts';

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

/** Blocks an account and ends its sessions, or lets it in again. */
export async function setBlocked(pool: Pool, userId: string, blocked: boolean): Promise<void> {
  await transaction(pool, async (db) => {
    await db.query('update profiles set blocked = $2 where user_id = $1', [userId, blocked]);
    if (blocked) await db.query('delete from sessions where user_id = $1', [userId]);
  });
}

/**
 * Deletes an account with everything of it: address, sessions, open code, name and role. There are no objects of
 * accounts yet; when there are, a profile with approved ones stays without its user.
 */
export async function deleteAccount(pool: Pool, secret: string, userId: string): Promise<void> {
  await transaction(pool, async (db) => {
    await db.query('delete from profiles where user_id = $1', [userId]);
    const { rows } = await db.query<{ email: string }>('delete from users where id = $1 returning email', [userId]);
    if (rows[0]) await db.query('delete from verifications where identifier = $1', [storedIdentifier(secret, rows[0].email)]);
  });
}
