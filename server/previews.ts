/**
 * The link with which a game shows one version at its place before it is approved. The key in it opens this version and
 * nothing else. It is made from a random text in the table and the secret of the server: so the page can show the same
 * link again, and the tables alone open nothing.
 */
import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { LICENCE_TXT, MODEL_GLB, OBJECT_JSON } from 'your-map-your-rules/tools/object-check';
import { transaction } from './db.ts';
import { Refusal, waitFor } from './http.ts';
import { keyed } from './keyed.ts';
import { count, FILE_SECONDS, PREVIEW_SECONDS } from './limits.ts';
import { recordOf, underReview, type ReviewState } from './reviews.ts';
import { ENDED_PREVIEWS, signedFiles, type Uploads } from './uploads.ts';

/** The version that a link is for: one of an own object, or the one that waits in a review (only a moderator may ask for that). */
export type Subject = { profile: string; object: string; number: number } | { review: string };
export interface Preview {
  key: string;
  endsAt: Date;
}

const makeKey = (secret: string, seed: string): string => keyed(secret, 'preview', seed);
const hashOf = (secret: string, key: string): string => keyed(secret, 'preview-hash', key);
/** What `makeKey` gives. */
const KEY = /^[\w-]{43}$/;

/** The same refusal for a version of somebody else and for none. */
async function versionOf(pool: Pool, subject: Subject): Promise<string> {
  if ('review' in subject) return underReview(pool, subject.review);
  const { rows } = await pool.query<{ id: string }>('select v.id from versions v join objects o on o.id = v.object_id where o.id = $1 and o.profile_id = $2 and v.number = $3', [subject.object, subject.profile, subject.number]);
  if (!rows[0]) throw new Refusal(404, 'not-found');
  return rows[0].id;
}

/** The link of a version; undefined when it is off or over, also when the server has another secret since. */
async function current(db: Pool | PoolClient, secret: string, versionId: string): Promise<Preview | undefined> {
  const { rows } = await db.query<{ seed: string; hash: string; endsAt: Date }>(`select seed, key_hash as hash, ends_at as "endsAt" from previews where version_id = $1 and version_id not in ${ENDED_PREVIEWS}`, [versionId]);
  if (!rows[0]) return undefined;
  const key = makeKey(secret, rows[0].seed);
  return hashOf(secret, key) === rows[0].hash ? { key, endsAt: rows[0].endsAt } : undefined;
}

export const previewOf = async ({ pool, secret }: Uploads, subject: Subject): Promise<Preview | undefined> => current(pool, secret, await versionOf(pool, subject));

/** Switches the link on. One that is on stays as it is, for everybody who has it. */
export async function startPreview({ pool, store, secret }: Uploads, subject: Subject): Promise<Preview> {
  const versionId = await versionOf(pool, subject);
  const { rows } = await pool.query<{ key: string; sha256: string }>('select key, sha256 from files where version_id = $1 and path = $2', [versionId, OBJECT_JSON]);
  if (!(await recordOf(store, rows[0])).place) throw new Refusal(409, 'no-place');
  return transaction(pool, async (db) => {
    // two requests at the same moment get the same link
    const { rowCount } = await db.query('select 1 from versions where id = $1 for update', [versionId]);
    if (!rowCount) throw new Refusal(404, 'not-found');
    if ((await db.query("select 1 from reviews where version_id = $1 and state = 'refused'", [versionId])).rowCount) throw new Refusal(409, 'decided');
    const on = await current(db, secret, versionId);
    if (on) return on;
    const seed = randomBytes(32).toString('base64url');
    const key = makeKey(secret, seed);
    await db.query('delete from previews where version_id = $1', [versionId]);
    const { rows: made } = await db.query<{ endsAt: Date }>('insert into previews (version_id, seed, key_hash, ends_at) values ($1, $2, $3, now() + make_interval(secs => $4)) returning ends_at as "endsAt"', [versionId, seed, hashOf(secret, key), PREVIEW_SECONDS]);
    // hidden or blocked: a link would open nothing
    if (!(await current(db, secret, versionId))) throw new Refusal(404, 'not-found');
    return { key, endsAt: made[0]!.endsAt };
  });
}

export async function endPreview({ pool }: Uploads, subject: Subject): Promise<void> {
  await pool.query('delete from previews where version_id = $1', [await versionOf(pool, subject)]);
}

/** What a game gets for a key. The README describes it: a change that a reader cannot take needs a new `version`. */
export interface PreviewAnswer {
  format: 'ymyr-object-preview';
  version: 1;
  state: 'draft' | ReviewState;
  /** The object.json as the author sent it. */
  object: object;
  /** By name: the model, and the text of the licence when there is one. */
  files: Record<string, { sha256: string; size: number; url: string }>;
  /** How long the addresses of the files work. */
  seconds: number;
}

/** An unknown key, one that is over and one that was switched off get the same refusal. `site`: for the addresses of a storage that is a folder. */
export async function openPreview({ pool, store, secret, rules }: Uploads, key: string | undefined, site: string): Promise<PreviewAnswer> {
  const { rows } = key && KEY.test(key)
    ? await pool.query<{ id: string; author: string; state: ReviewState | null }>(`select x.version_id as id, o.profile_id as author, r.state from previews x join versions v on v.id = x.version_id join objects o on o.id = v.object_id left join reviews r on r.version_id = x.version_id where x.key_hash = $1 and x.version_id not in ${ENDED_PREVIEWS}`, [hashOf(secret, key)])
    : { rows: [] };
  const found = rows[0];
  if (!found) throw new Refusal(404, 'not-found');
  // only good keys count here: with invented ones nobody can use it up
  const wait = await count(pool, [{ key: keyed(secret, 'limit', `previews of ${found.author}`), rules: rules.previewsPerPerson }, { key: 'previews', rules: rules.previews }]);
  if (wait) throw waitFor(wait);
  const { rows: records } = await pool.query<{ key: string; sha256: string }>('select key, sha256 from files where version_id = $1 and path = $2', [found.id, OBJECT_JSON]);
  // deleted at this moment
  if (!records[0]) throw new Refusal(404, 'not-found');
  const files = (await signedFiles(pool, store, found.id)).filter(({ path }) => path === MODEL_GLB || path === LICENCE_TXT);
  return {
    format: 'ymyr-object-preview',
    version: 1,
    state: found.state ?? 'draft',
    object: await recordOf(store, records[0]),
    files: Object.fromEntries(files.map(({ path, sha256, bytes, url }) => [path, { sha256, size: bytes, url: new URL(url, site).href }])),
    seconds: FILE_SECONDS,
  };
}
