/**
 * The review of one version by one moderator. A version without a row in `reviews` is a draft. A decision is for the
 * version that the moderator saw, and never changes: a corrected object is a new version with a review of its own.
 * Order of the locks: the own profile, then the review.
 */
import { createHash } from 'node:crypto';
import { DatabaseError, type Pool, type PoolClient } from 'pg';
import { OBJECT_JSON, PACKAGE_LIMITS, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { foreign } from '../src/html.ts';
import { REVIEW_LENGTH } from '../src/name-length.ts';
import { transaction } from './db.ts';
import { Refusal, waitFor } from './http.ts';
import type { Report } from './inspect.ts';
import { keyed } from './keyed.ts';
import { countIn, FILE_SECONDS, REVIEW_LIST } from './limits.ts';
import { atLeast, MAY_BLOCK, type Role } from './profiles.ts';
import { lock, ownObject, signedFiles, type Uploads } from './uploads.ts';

export const DECISIONS = ['approved', 'needs-changes', 'refused'] as const;
export type Decision = (typeof DECISIONS)[number];
export const isDecision = (value: unknown): value is Decision => (DECISIONS as readonly unknown[]).includes(value);
export type ReviewState = 'in-review' | Decision;

/** One hash for all files of a version, with their names. */
export const versionHash = (files: readonly { path: string; sha256: string }[]): string =>
  createHash('sha256')
    .update(JSON.stringify(files.map(({ path, sha256 }) => [path, sha256]).sort(([a], [b]) => (a! < b! ? -1 : 1))))
    .digest('hex');

/** Words of a person as they are stored, or undefined when they are empty or too long. */
export function readReason(value: unknown, longest: number = REVIEW_LENGTH): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = foreign(value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ')).trim();
  return text && [...text].length <= longest ? text : undefined;
}

// ---- the author ----

interface Newest {
  id: string;
  number: number;
}
const newestOf = async (db: Pool | PoolClient, objectId: string): Promise<Newest | undefined> => (await db.query<Newest>('select id, number from versions where object_id = $1 order by number desc limit 1', [objectId])).rows[0];

/** Sends the newest version to the review. `number`: the one that the author sees. */
export async function submit({ pool, store, secret, rules }: Uploads, profileId: string, objectId: string, number: number): Promise<void> {
  await ownObject(pool, profileId, objectId);
  const version = await newestOf(pool, objectId);
  if (version?.number !== number) throw new Refusal(409, 'newer');
  const { rows: files } = await pool.query<{ path: string; key: string; sha256: string }>('select path, key, sha256 from files where version_id = $1', [version.id]);
  const object = await recordOf(store, files.find((file) => file.path === OBJECT_JSON));
  await transaction(pool, async (db) => {
    await lock(db, profileId);
    await ownObject(db, profileId, objectId);
    if ((await newestOf(db, objectId))?.id !== version.id) throw new Refusal(409, 'newer');
    const { rows: before } = await db.query<{ versionId: string; state: ReviewState }>('select version_id as "versionId", state from reviews where object_id = $1', [objectId]);
    if (before.some((review) => review.versionId === version.id)) throw new Refusal(409, 'reviewed');
    if (before.some((review) => review.state === 'in-review')) throw new Refusal(409, 'in-review');
    const slug = object.id;
    const { rows: named } = await db.query<{ id: string; slug: string }>('select id, slug from objects where id = $1 or slug = $2', [objectId, slug]);
    // the games know an approved object by this name
    if (named.some((object) => object.id === objectId && object.slug !== null && object.slug !== slug)) throw new Refusal(409, 'object-id');
    if (named.some((object) => object.id !== objectId)) throw new Refusal(409, 'object-id-taken');
    const wait = await countIn(db, [{ key: keyed(secret, 'limit', `reviews ${profileId}`), rules: rules.reviewsPerPerson }]);
    if (wait) throw waitFor(wait);
    await db.query('insert into reviews (version_id, object_id, slug, hash, object) values ($1, $2, $3, $4, $5)', [version.id, objectId, slug, versionHash(files), JSON.stringify(object)]);
  });
}

/** The object.json of a version. The check took the file, so it is one that the standard allows. */
export async function recordOf(store: Uploads['store'], file: { key: string; sha256: string } | undefined): Promise<ObjectFile> {
  const bytes = file && (await store.getBytes(file.key, PACKAGE_LIMITS.bytes));
  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error('object.json is not the file that was checked');
  // as the check reads it: some programs write a mark before the text (BOM), which JSON.parse does not take
  return JSON.parse(new TextDecoder().decode(bytes)) as ObjectFile;
}

/** Back to a draft, as long as nobody has decided. */
export async function takeBack({ pool }: Uploads, profileId: string, objectId: string): Promise<void> {
  await transaction(pool, async (db) => {
    await lock(db, profileId);
    await ownObject(db, profileId, objectId);
    const { rowCount } = await db.query("delete from reviews where object_id = $1 and state = 'in-review'", [objectId]);
    if (!rowCount) throw new Refusal(409, 'decided');
  });
}

// ---- the moderator ----

export interface Moderator {
  id: string;
  role: Role;
}
/** Whoever may review; for everybody else the addresses do not exist. */
export function moderatorOrRefuse<T extends Moderator>(person: T): T {
  if (!atLeast(person.role, 'reviewer')) throw new Refusal(404, 'not-found');
  return person;
}
/** Nobody decides about an own object, except a maintainer while there is no other one who could. */
async function mayDecideOwn(db: Pool | PoolClient, { id, role }: Moderator): Promise<boolean> {
  if (role !== 'maintainer') return false;
  const { rowCount } = await db.query("select 1 from profiles where role = 'maintainer' and id <> $1 and user_id is not null and not blocked limit 1", [id]);
  return !rowCount;
}

export const WAITING = "r.state = 'in-review' and not p.blocked";
export const JOINED = 'reviews r join versions v on v.id = r.version_id join objects o on o.id = r.object_id join profiles p on p.id = o.profile_id';

export interface Waiting {
  id: string;
  name: string;
  kind: string;
  number: number;
  submittedAt: Date;
  /** The public name of the person; null without one. */
  person: string | null;
  own: boolean;
  /** An earlier version is approved. */
  update: boolean;
}
/** What waits, the oldest first. */
export async function waitingReviews(pool: Pool, moderator: Moderator): Promise<Waiting[]> {
  const { rows } = await pool.query<Waiting>(
    `select r.id, v.name, v.kind, v.number, r.submitted_at as "submittedAt", p.name as person, p.id = $1 as own, o.slug is not null as update
     from ${JOINED} where ${WAITING} order by r.submitted_at limit $2`,
    [moderator.id, REVIEW_LIST],
  );
  return rows;
}

/** Whether a moderator gets a mail when an object waits (`notices.ts`). */
export const wantsReviewMails = async (pool: Pool, { id }: Moderator): Promise<boolean> => (await pool.query<{ on: boolean }>('select review_mails as "on" from profiles where id = $1', [id])).rows[0]?.on === true;
export const setReviewMails = (pool: Pool, { id }: Moderator, on: boolean): Promise<unknown> => pool.query('update profiles set review_mails = $2 where id = $1', [id, on]);

/** One version that waits, with everything that a decision needs. `block`: the account of the author, for a maintainer who may block it. */
export async function reviewOf({ pool, store }: Uploads, moderator: Moderator, reviewId: string): Promise<object> {
  const { rows } = await pool.query<Waiting & { versionId: string; objectId: string; author: string; mayBlock: boolean; slug: string; hash: string; report: Report }>(
    `select p.id as author, ${MAY_BLOCK} as "mayBlock", r.id, r.slug, r.hash, v.id as "versionId", o.id as "objectId", v.name, v.kind, v.number, v.report, r.submitted_at as "submittedAt", p.name as person, p.id = $1 as own, o.slug is not null as update
     from ${JOINED} where r.id = $2 and ${WAITING}`,
    [moderator.id, reviewId],
  );
  if (!rows[0]) throw new Refusal(404, 'not-found');
  const { versionId, objectId, author, mayBlock, ...review } = rows[0];
  const { rows: before } = await pool.query<{ number: number; state: Decision; reason: string }>("select v.number, r.state, r.reason from reviews r join versions v on v.id = r.version_id where r.object_id = $1 and r.state <> 'in-review' order by v.number desc", [objectId]);
  return { ...review, ...(mayBlock && atLeast(moderator.role, 'maintainer') ? { block: author } : {}), before, mayDecide: !review.own || (await mayDecideOwn(pool, moderator)), seconds: FILE_SECONDS, files: await signedFiles(pool, store, versionId) };
}

/** The version that waits in this review. */
export async function underReview(pool: Pool, reviewId: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(`select v.id from ${JOINED} where r.id = $1 and ${WAITING}`, [reviewId]);
  if (!rows[0]) throw new Refusal(404, 'not-found');
  return rows[0].id;
}

/** For the mail to the author. `email`: undefined when the account is gone. */
export interface Decided {
  review: string;
  object: string;
  name: string;
  number: number;
  email: string | undefined;
}
/** Decides about the version with this hash. The first decision counts: a second moderator at the same time gets `decided`. */
export async function decide({ pool }: Uploads, moderatorId: string, reviewId: string, hash: string, decision: Decision, reason: string): Promise<Decided> {
  try {
    return await transaction(pool, async (db) => {
      const { rows: people } = await db.query<Moderator>('select id, role from profiles where id = $1 and not blocked for update', [moderatorId]);
      if (!people[0]) throw new Refusal(401, 'signed-out');
      // the role as it is now
      const moderator = moderatorOrRefuse(people[0]);
      const { rows: reviews } = await db.query<{ state: ReviewState }>('select state from reviews where id = $1 and hash = $2 for update', [reviewId, hash]);
      // taken back or deleted by the author
      if (!reviews[0]) throw new Refusal(404, 'not-found');
      if (reviews[0].state !== 'in-review') throw new Refusal(409, 'decided');
      const { rows } = await db.query<{ object: string; slug: string; name: string; number: number; author: string; email: string | null }>(
        `select o.id as object, r.slug, v.name, v.number, p.id as author, u.email from ${JOINED} left join users u on u.id = p.user_id where r.id = $1 and ${WAITING}`,
        [reviewId],
      );
      if (!rows[0]) throw new Refusal(404, 'not-found');
      const { slug, author, email, ...object } = rows[0];
      if (author === moderator.id && !(await mayDecideOwn(db, moderator))) throw new Refusal(403, 'own');
      if (decision === 'approved') await db.query('update objects set slug = $2 where id = $1', [object.object, slug]);
      await db.query('update reviews set state = $2, reason = $3, decided_at = now(), decided_by = $4, release_told_at = null where id = $1', [reviewId, decision, decision === 'approved' ? '' : reason, moderator.id]);
      return { review: reviewId, ...object, email: email ?? undefined };
    });
  } catch (error) {
    // another object with the same id was approved meanwhile
    if (error instanceof DatabaseError && error.constraint === 'objects_slug_key') throw new Refusal(409, 'object-id-taken');
    throw error;
  }
}
