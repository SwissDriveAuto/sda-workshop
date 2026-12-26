/** All numbers of the sign-in and of the uploads, and the counters in the database that keep them. */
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
/** One request to the mail service. */
export const MAIL_MS = 10_000;
export const CODE = { length: 6, seconds: 10 * MINUTE, tries: 5 } as const;

/** An upload: how long its address works, how long it can be checked after that, how often, how long one check may take, and how late a file can still arrive. */
export const UPLOAD = { seconds: 10 * MINUTE, checkSeconds: HOUR, checks: 5, leaseSeconds: 3 * MINUTE, lateSeconds: 5 * MINUTE } as const;
/** One request to the storage may take `ms`. After that it can still have an effect, but not later than `unclearSeconds`. */
export const STORAGE = { ms: 20_000, unclearSeconds: HOUR } as const;
/**
 * The cleaning: how long one file is taken, and after how many refusals of the storage it stops until the next time, and how old a file in `waiting/` is when it goes in any case.
 * `routeMs`: `/api/clean` begins nothing new after it. The last request to the storage, or the last picture, still fits into the 60 seconds of the function.
 */
export const CLEANING = { leaseSeconds: 5 * MINUTE, failures: 5, waitingSeconds: DAY, routeMs: 30_000 } as const;
/** The check of one zip, and how many a server does at the same time. */
export const INSPECTION = { ms: 20_000, megabytes: 256, together: 2 } as const;
/**
 * Drawing one picture, the largest file that can come out of it, and how many the daily cleaning tries again. The largest
 * object of the standard needs about 1 second. One that needs much more (thousands of large surfaces, one behind the
 * other, all half transparent) has no picture.
 */
export const DRAWING = { ms: 10_000, megabytes: 256, bytes: 1024 * 1024, again: 3 } as const;
/** Of one person: drafts, and the space of all their versions with the zips on their way. */
export const DRAFTS = { objects: 20, bytes: 200 * 1024 * 1024 } as const;
/**
 * The space of all drafts together, counted in the same way, and from which part of it on the log says so. Approved
 * versions do not count: a moderator has looked at each, and their authors cannot delete them, so a workshop with many
 * good objects would stop itself.
 */
export const ALL_DRAFTS = { bytes: 20 * 1024 ** 3, note: 0.8 } as const;
/** How many reviews the list shows. */
export const REVIEW_LIST = 200;
/** How many objects of accounts the gallery shows. */
export const GALLERY_LIST = 1000;
/** How long one server gives everybody the same list of the gallery, without asking the database. */
export const GALLERY_SECONDS = 5;
/** How many objects the list of the reports shows, and how many reports of each. */
export const REPORT_LIST = 500;
export const REPORTS_SHOWN = 20;
/** How many blocked accounts the page of the review shows. */
export const BLOCKED_LIST = 200;
/** How long the address of a file of a draft works. */
export const FILE_SECONDS = 10 * MINUTE;
/** How long the link to a game works: enough for a review with a weekend in it. */
export const PREVIEW_SECONDS = 14 * DAY;

/** A game that is connected: how long its code works, how long its key without any use, and how many objects it gets. */
export const CONNECT_CODE_SECONDS = MINUTE;
export const CONNECTION_SECONDS = 180 * DAY;
export const CONNECTED_LIST = 20;

/** `max` times in `seconds`, counted from the first time on. */
export interface Rule {
  max: number;
  seconds: number;
}
export const RULES = {
  /**
   * Whoever asks, and from how many browsers: so many mails a stranger can send to somebody. With `CODE.tries` it is also
   * the end of all guessing: 10 codes with 5 tries are 50 guesses against one address in a day, of a million codes.
   */
  codesPerAddress: [
    { max: 5, seconds: HOUR },
    { max: 10, seconds: DAY },
  ],
  /** Of them for one network, so that one stranger cannot take them all. */
  codesPerAddressAndNetwork: [
    { max: 1, seconds: MINUTE },
    { max: 3, seconds: HOUR },
    { max: 5, seconds: DAY },
  ],
  codesPerNetwork: [{ max: 10, seconds: HOUR }],
  triesPerNetwork: [{ max: 30, seconds: HOUR }],
  /** All mails of a day: a stop when somebody misuses the form. */
  mails: [{ max: 500, seconds: DAY }],
  /** The part of them for addresses without an account and for the mails about reviews and releases. The rest is kept for the sign-in of people who have one. */
  mailsToNew: [{ max: 300, seconds: DAY }],
  uploadsPerPerson: [
    { max: 10, seconds: HOUR },
    { max: 30, seconds: DAY },
  ],
  reviewsPerPerson: [{ max: 10, seconds: DAY }],
  /** Mails to one moderator that objects wait. Shorter than a day: the daily timer can come some minutes earlier than the day before, and must not miss its turn. */
  reviewMailsPerPerson: [{ max: 1, seconds: 20 * HOUR }],
  reportsPerNetwork: [
    { max: 5, seconds: HOUR },
    { max: 10, seconds: DAY },
  ],
  /** All reports of a day: a stop when somebody misuses the form. */
  reports: [{ max: 500, seconds: DAY }],
  /** The part of them for visitors without an account. The rest is kept for people who have one. */
  reportsOfVisitors: [{ max: 300, seconds: DAY }],
  /** All uploads of a day: a stop when somebody misuses it. */
  uploads: [{ max: 300, seconds: DAY }],
  /** The line in the log about the space of all drafts. */
  spaceNotes: [{ max: 1, seconds: DAY }],
  /** Games that ask for the object behind a link: each time that one opens it, also with a wrong key. */
  previewsPerNetwork: [{ max: 60, seconds: HOUR }],
  /** With a good key, for all links of one author together: they cannot use up those of all others. */
  previewsPerPerson: [{ max: 300, seconds: DAY }],
  /** Of all together, with a good key. */
  previews: [{ max: 3000, seconds: DAY }],
  /** How often a person can say yes to a game. There is one key for a person and a game, so the settings limit how many. */
  connectsPerPerson: [{ max: 20, seconds: HOUR }],
  /** The server of a game that changes codes into keys or gives keys back, for all its players. And, counted apart, keys that open nothing. */
  gamesPerNetwork: [{ max: 600, seconds: HOUR }],
  wrongSecretsPerNetwork: [{ max: 20, seconds: HOUR }],
  /** A game asks every 10 seconds for a while, then once a minute, maybe in more than one window. */
  readsPerConnection: [
    { max: 60, seconds: MINUTE },
    { max: 1200, seconds: HOUR },
  ],
} as const satisfies Record<string, readonly Rule[]>;
export type Rules = Readonly<Record<keyof typeof RULES, readonly Rule[]>>;

/** How many times the limit of one network the /48 around it has: other people can be in it. */
const WIDER = 4;
/** The limits of one kind for the networks of a visitor, the smallest first (`networks` in `ip.ts`). `key`: the name of the counter of each. */
export const countNetworks = (networks: readonly string[], rules: readonly Rule[], key: (network: string) => string): Count[] =>
  networks.map((network, i) => ({ key: key(network), rules: i ? rules.map((rule) => ({ ...rule, max: rule.max * WIDER })) : rules }));

/** The part of the mails of a day for `mailsToNew`. */
const NEW_SHARE = 0.6;
/** The limits with another number of mails for a day, from 1 on. With 1 or 2, nothing or one is kept for people with an account. */
export const rulesWithMails = (perDay: number): Rules => ({
  ...RULES,
  mails: [{ max: perDay, seconds: DAY }],
  mailsToNew: [{ max: Math.max(1, Math.floor(perDay * NEW_SHARE)), seconds: DAY }],
});

export interface Count {
  /** What is counted: a hash, or the name of a counter for all. */
  key: string;
  rules: readonly Rule[];
}

/** What a mail counts that no person waits for. */
export const noticeCounts = (rules: Rules): Count[] => [
  { key: 'mails', rules: rules.mails },
  { key: 'mails-to-new', rules: rules.mailsToNew },
];

/**
 * Counts one use in every counter, or in none when one of them is full: then it answers how many seconds to wait.
 * Requests at the same time wait for each other at the row of the counter, so they cannot pass together.
 */
export async function count(pool: Pool, counts: readonly Count[]): Promise<number | undefined> {
  class Full extends Error {
    readonly wait: number;
    constructor(wait: number) {
      super('full');
      this.wait = wait;
    }
  }
  try {
    await transaction(pool, async (db) => {
      const wait = await countIn(db, counts);
      if (wait) throw new Full(wait);
    });
    return undefined;
  } catch (error) {
    if (error instanceof Full) return error.wait;
    throw error;
  }
}

/** The same inside of a transaction, which the caller must end when the answer is not 0. */
export async function countIn(db: PoolClient, counts: readonly Count[]): Promise<number> {
  const wanted = counts
    .flatMap(({ key, rules }) => rules.map((rule) => ({ ...rule, key: `${key}:${rule.seconds}` })))
    // always the same order: two requests cannot wait for each other
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  let wait = 0;
  for (const { key, max, seconds } of wanted) wait = Math.max(wait, await countOne(db, key, max, seconds));
  return wait;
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

/** Deletes what is over: counters, codes, sessions, the traces of blocked accounts, and connections that nobody used. */
export async function deleteOld(pool: Pool): Promise<void> {
  // without waiting for a counter in use, which could wait for this one in turn
  await pool.query('delete from limits where key in (select key from limits where ends_at <= now() for update skip locked)');
  await pool.query('delete from verifications where expires_at <= now()');
  await pool.query('delete from sessions where expires_at <= now()');
  await pool.query('delete from blocked_addresses where ends_at <= now()');
  await pool.query('delete from connection_codes where ends_at <= now()');
  await pool.query('delete from connections where used_at <= now() - make_interval(secs => $1)', [CONNECTION_SECONDS]);
}
