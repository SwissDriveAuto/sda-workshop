/** All numbers of the sign-in, and the counters in the database that keep them. */
import type { Pool, PoolClient } from 'pg';
import { transaction } from './db.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SESSION_SECONDS = 30 * DAY;
/** A blocked account that is deleted: how long its address cannot be used again. */
export const BLOCKED_SECONDS = 365 * DAY;
/** Deleting the account needs a sign-in that is not older. */
export const FRESH_SECONDS = 10 * MINUTE;
export const CODE = { length: 6, seconds: 10 * MINUTE, tries: 5 } as const;

/** `max` times in `seconds`, counted from the first time on. */
export interface Rule {
  max: number;
  seconds: number;
}
export const RULES = {
  codesPerAddress: [
    { max: 1, seconds: MINUTE },
    { max: 5, seconds: HOUR },
    { max: 10, seconds: DAY },
  ],
  codesPerNetwork: [{ max: 10, seconds: HOUR }],
  triesPerNetwork: [{ max: 30, seconds: HOUR }],
  /** All mails of a day: a stop when somebody misuses the form. */
  mails: [{ max: 500, seconds: DAY }],
  /** The part of them for addresses without an account. The rest is kept for people who have one. */
  mailsToNew: [{ max: 300, seconds: DAY }],
} as const satisfies Record<string, readonly Rule[]>;
export type Rules = Readonly<Record<keyof typeof RULES, readonly Rule[]>>;

export interface Count {
  /** What is counted: a hash, or the name of a counter for all. */
  key: string;
  rules: readonly Rule[];
}

/**
 * Counts one use in every counter, or in none when one of them is full: then it answers how many seconds to wait.
 * Requests at the same time wait for each other at the row of the counter, so they cannot pass together.
 */
export async function count(pool: Pool, counts: readonly Count[]): Promise<number | undefined> {
  const wanted = counts
    .flatMap(({ key, rules }) => rules.map((rule) => ({ ...rule, key: `${key}:${rule.seconds}` })))
    // always the same order: two requests cannot wait for each other
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  class Full extends Error {
    readonly wait: number;
    constructor(wait: number) {
      super('full');
      this.wait = wait;
    }
  }
  try {
    await transaction(pool, async (db) => {
      let wait = 0;
      for (const { key, max, seconds } of wanted) wait = Math.max(wait, await countOne(db, key, max, seconds));
      if (wait) throw new Full(wait);
    });
    return undefined;
  } catch (error) {
    if (error instanceof Full) return error.wait;
    throw error;
  }
}

/** Counts one use; how many seconds to wait when it is one too many, else 0. */
async function countOne(db: PoolClient, key: string, max: number, seconds: number): Promise<number> {
  const { rows } = await db.query<{ used: number; wait: number }>(
    `insert into limits as l (key, used, ends_at) values ($1, 1, now() + make_interval(secs => $2))
     on conflict (key) do update set
       used = case when l.ends_at <= now() then 1 else l.used + 1 end,
       ends_at = case when l.ends_at <= now() then excluded.ends_at else l.ends_at end
     returning used, ceil(extract(epoch from ends_at - now()))::int as wait`,
    [key, seconds],
  );
  const { used, wait } = rows[0]!;
  return used > max ? Math.max(wait, 1) : 0;
}

/** Whether a counter is full already, without counting. */
export async function isFull(pool: Pool, { key, rules }: Count): Promise<boolean> {
  const { rows } = await pool.query<{ key: string; used: number }>('select key, used from limits where key = any($1) and ends_at > now()', [rules.map((r) => `${key}:${r.seconds}`)]);
  return rules.some((rule) => rows.some((row) => row.key === `${key}:${rule.seconds}` && row.used >= rule.max));
}

/** Forgets the counters of `key`. */
export const forgetCounts = (db: Pool | PoolClient, key: string, rules: readonly Rule[]): Promise<unknown> => db.query('delete from limits where key = any($1)', [rules.map((r) => `${key}:${r.seconds}`)]);

/** Deletes what is over: counters, codes, sessions and the traces of blocked accounts. */
export async function deleteOld(pool: Pool): Promise<void> {
  // without waiting for a counter in use, which could wait for this one in turn
  await pool.query('delete from limits where key in (select key from limits where ends_at <= now() for update skip locked)');
  await pool.query('delete from verifications where expires_at <= now()');
  await pool.query('delete from sessions where expires_at <= now()');
  await pool.query('delete from blocked_addresses where ends_at <= now()');
}
