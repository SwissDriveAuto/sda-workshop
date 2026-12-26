/**
 * The way of a zip: a signed address, the check, and a draft with a folder for each version. Rules that hold everywhere:
 * - Whoever changes something of a person first locks the row of the profile, so two requests cannot pass a limit together.
 * - Every file in the storage is either in `files` or in `removals`. It is in `removals` before it is written.
 * - Nobody waits for the storage inside of a transaction: a slow storage would keep the connections that the sign-in needs.
 */
import { createHash, randomUUID } from 'node:crypto';
import { setImmediate as breathe } from 'node:timers/promises';
import type { Pool, PoolClient } from 'pg';
import { MODEL_GLB, OBJECT_JSON, PACKAGE_LIMITS, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { CONFIRMATION } from './confirmation.ts';
import { transaction } from './db.ts';
import { Refusal, waitFor } from './http.ts';
import { inspectZip, type Inspect, type Inspection, type Report } from './inspect.ts';
import { keyed } from './keyed.ts';
import { ALL_DRAFTS, CLEANING, count, countIn, DRAFTS, FILE_SECONDS, INSPECTION, STORAGE, UPLOAD, type Rules } from './limits.ts';
import type { ReviewState } from './reviews.ts';
import type { DraftStore } from './storage.ts';

export interface Uploads {
  pool: Pool;
  store: DraftStore;
  secret: string;
  rules: Rules;
  inspect?: Inspect | undefined;
  /** For the tests: another way to draw a picture. */
  draw?: ((glb: Uint8Array) => Promise<unknown>) | undefined;
  /** For the tests: another time than `GALLERY_SECONDS`. */
  gallerySeconds?: number | undefined;
  /** A line for the person who runs the site. */
  log?: ((line: string) => void) | undefined;
}

/** How long an upload counts and can be checked: a while longer than its address. */
const STILL_OPEN = `u.state = 'open' and u.expires_at + make_interval(secs => ${UPLOAD.checkSeconds}) > now()`;

/** Locks everything of a person until the end of the transaction. */
export async function lock(db: PoolClient, profileId: string): Promise<void> {
  const { rowCount } = await db.query('select 1 from profiles where id = $1 and not blocked for update', [profileId]);
  if (!rowCount) throw new Refusal(401, 'signed-out');
}

interface Used {
  drafts: number;
  bytes: number;
}
/** Approved versions are no drafts any more: they take no space of the person, and they stay. */
const APPROVED = "(select r.version_id from reviews r where r.state = 'approved')";

/** What a person has, with the zips on their way, but without the upload `except`. */
async function used(db: Pool | PoolClient, profileId: string, except: string | null = null): Promise<Used> {
  const { rows } = await db.query<Used>(
    `select
       ((select count(*) from objects where profile_id = $1 and slug is null) + (select count(*) from uploads u where profile_id = $1 and object_id is null and ${STILL_OPEN}))::int as drafts,
       ((select coalesce(sum(v.bytes), 0) from versions v join objects o on o.id = v.object_id where o.profile_id = $1 and v.id not in ${APPROVED})
        + (select coalesce(sum(u.bytes), 0) from uploads u where profile_id = $1 and u.id is distinct from $2 and ${STILL_OPEN}))::float8 as bytes`,
    [profileId, except],
  );
  return rows[0]!;
}

/** The space of all people together, counted as in `used`: also of blocked accounts, whose files are there too. */
async function usedByAll(db: Pool | PoolClient, except: string | null = null): Promise<number> {
  const { rows } = await db.query<{ bytes: number }>(
    `select ((select coalesce(sum(v.bytes), 0) from versions v where v.id not in ${APPROVED})
       + (select coalesce(sum(u.bytes), 0) from uploads u where u.id is distinct from $1 and ${STILL_OPEN}))::float8 as bytes`,
    [except],
  );
  return rows[0]!.bytes;
}
/** One after the other, until the end of the transaction: people who add something at the same moment cannot pass the limit of all together. Always after `lock`. */
const lockSpace = (db: PoolClient): Promise<unknown> => db.query("select pg_advisory_xact_lock(hashtext('space of all drafts ' || current_schema()))");

/** Tells the log that the space of all drafts gets short (once a day), or that it is full (once a day too). */
async function noteSpace({ pool, rules, log }: Uploads, full: boolean): Promise<void> {
  const bytes = await usedByAll(pool);
  if (!full && bytes < ALL_DRAFTS.bytes * ALL_DRAFTS.note) return;
  if (await count(pool, [{ key: full ? 'space-full' : 'space-short', rules: rules.spaceNotes }])) return;
  log?.(`[uploads] all drafts together use ${Math.floor((bytes / ALL_DRAFTS.bytes) * 100)} % of ${ALL_DRAFTS.bytes / 1024 ** 3} GB${full ? '. An upload was refused, because it did not fit' : ''}`);
}

export async function ownObject(db: Pool | PoolClient, profileId: string, objectId: string): Promise<void> {
  const { rowCount } = await db.query('select 1 from objects where id = $1 and profile_id = $2', [objectId, profileId]);
  // the same for an object of somebody else and for none
  if (!rowCount) throw new Refusal(404, 'not-found');
}

/** An address for one zip. `objectId`: a new version of this draft. */
export async function startUpload(uploads: Uploads, profileId: string, zip: { bytes: number; sha256: string }, objectId: string | undefined): Promise<{ id: string; url: string; headers: Record<string, string>; seconds: number }> {
  const { pool, store, secret, rules } = uploads;
  const id = randomUUID();
  const key = `${WAITING}${randomUUID()}.zip`;
  await transaction(pool, async (db) => {
    await lock(db, profileId);
    if (objectId) await ownObject(db, profileId, objectId);
    const now = await used(db, profileId);
    if (!objectId && now.drafts >= DRAFTS.objects) throw new Refusal(409, 'drafts');
    if (now.bytes + zip.bytes > DRAFTS.bytes) throw new Refusal(409, 'space');
    await lockSpace(db);
    if ((await usedByAll(db)) + zip.bytes > ALL_DRAFTS.bytes) throw new Refusal(503, 'full');
    const wait = await countIn(db, [{ key: keyed(secret, 'limit', `uploads ${profileId}`), rules: rules.uploadsPerPerson }]);
    if (wait) throw waitFor(wait);
    if (await countIn(db, [{ key: 'uploads', rules: rules.uploads }])) throw new Refusal(503, 'uploads');
    await db.query('insert into removals (key, not_before) values ($1, now() + make_interval(secs => $2))', [key, UPLOAD.seconds + UPLOAD.checkSeconds + UPLOAD.leaseSeconds]);
    await db.query('insert into uploads (id, profile_id, object_id, key, bytes, sha256, confirmation, expires_at) values ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))', [
      id, profileId, objectId ?? null, key, zip.bytes, zip.sha256, CONFIRMATION, UPLOAD.seconds,
    ]);
  }).catch(async (error: unknown) => {
    if (error instanceof Refusal && error.message === 'full') await noteSpace(uploads, true);
    throw error;
  });
  await noteSpace(uploads, false);
  const { url, headers } = await store.presignPut(key, { size: zip.bytes, sha256: zip.sha256, contentType: 'application/zip' }, UPLOAD.seconds);
  return { id, url, headers, seconds: UPLOAD.seconds };
}

interface Upload {
  id: string;
  objectId: string | null;
  key: string;
  bytes: number;
  sha256: string;
  state: 'open' | 'done' | 'refused';
  /** With this check. */
  tries: number;
  report: Report | null;
  versionId: string | null;
}
export type Checked = { report: Report; object?: string };

const refusedWith = (problem: string, fix: string): Report => ({ problems: [{ rule: 'zip', where: 'zip', problem, fix }], notes: [] });
const OTHER_FILE = refusedWith('the file that arrived is not the one that was announced', 'Send it again.');
const TOO_HEAVY = refusedWith('the check could not finish it', 'Make the model simpler, and pack the folder again.');

const NO_ROOM = refusedWith('its files do not fit into the space that you have left', 'Delete a draft that you no longer need, and send it again.');
const ALL_FULL = refusedWith('the workshop has no space left for new drafts at the moment', 'Your object is not the reason. Send it again another day.');

/** The files do not fit: into the space of the person, or into that of all together. */
class NoRoom extends Error {
  readonly report: Report;
  constructor(report: Report) {
    super('no room');
    this.report = report;
  }
}
/** The check did not begin, so it does not count. */
const notBegun = (error: unknown): boolean => error instanceof Refusal && (error.message === 'no-file' || error.response.status === 503);

/** Checks a zip that was sent. Good: it becomes a version. The same question later gets the same answer. */
export async function checkUpload(uploads: Uploads, profileId: string, uploadId: string): Promise<Checked> {
  const { pool, store } = uploads;
  const lease = randomUUID();
  const upload = await claim(pool, profileId, uploadId, lease);
  if (upload.state !== 'open') return answerOf(pool, upload);
  const refuse = async (report: Report): Promise<Checked> => {
    await finish(pool, upload.id, lease, 'refused', report);
    await dropZip(uploads, upload);
    return { report };
  };
  try {
    // it broke each time, or the server ended with it
    if (upload.tries > UPLOAD.checks) return await refuse(TOO_HEAVY);
    // the storage may not have checked the size or the hash
    const there = await store.head(upload.key);
    if (!there) throw new Refusal(409, 'no-file');
    const inspected = there.size === upload.bytes ? await inspectStored(uploads, upload) : { report: OTHER_FILE };
    if (!inspected.object) return await refuse(inspected.report);
    let object: string;
    try {
      object = await keepVersion(uploads, profileId, upload, lease, inspected.report, inspected.object);
    } catch (error) {
      if (error instanceof NoRoom) {
        if (error.report === ALL_FULL) await noteSpace(uploads, true);
        return await refuse(error.report);
      }
      throw error;
    }
    await dropZip(uploads, upload);
    return { report: inspected.report, object };
  } catch (error) {
    await pool.query('update uploads set lease = null, lease_ends_at = null, tries = tries - $3 where id = $1 and lease = $2', [upload.id, lease, notBegun(error) ? 1 : 0]).catch(() => undefined);
    throw error;
  }
}

/** Takes the upload for one check: nobody else checks it, and the cleaning leaves its zip alone. */
async function claim(pool: Pool, profileId: string, uploadId: string, lease: string): Promise<Upload> {
  return transaction(pool, async (db) => {
    await lock(db, profileId);
    const { rows } = await db.query<Upload & { open: boolean }>(
      `select u.id, u.object_id as "objectId", u.key, u.bytes::float8 as bytes, u.sha256, u.state, u.tries, u.report, u.version_id as "versionId", ${STILL_OPEN} as open from uploads u where u.id = $1 and u.profile_id = $2`,
      [uploadId, profileId],
    );
    const upload = rows[0];
    if (!upload) throw new Refusal(404, 'not-found');
    if (upload.state !== 'open') return upload;
    if (!upload.open) throw new Refusal(404, 'not-found');
    const { rowCount: checking } = await db.query('select 1 from uploads where profile_id = $1 and lease_ends_at > now()', [profileId]);
    if (checking) throw new Refusal(409, 'busy');
    const { rowCount: kept } = await db.query('update removals set not_before = greatest(not_before, now() + make_interval(secs => $2)) where key = $1 and taken is null', [upload.key, 2 * UPLOAD.leaseSeconds]);
    if (!kept) throw new Refusal(404, 'not-found');
    const { rows: begun } = await db.query<{ tries: number }>('update uploads set lease = $2, lease_ends_at = now() + make_interval(secs => $3), tries = tries + 1 where id = $1 returning tries', [upload.id, lease, UPLOAD.leaseSeconds]);
    return { ...upload, tries: begun[0]!.tries };
  });
}

async function answerOf(pool: Pool, { report, versionId }: Upload): Promise<Checked> {
  const { rows } = await pool.query<{ object: string }>('select object_id as object from versions where id = $1', [versionId]);
  return { report: report ?? { problems: [], notes: [] }, ...(rows[0] ? { object: rows[0].object } : {}) };
}

/** Checks at the same time in this server: each needs memory for the zip and for its files. */
let running = 0;
async function inspectStored({ store, inspect = inspectZip }: Uploads, upload: Upload): Promise<Inspection> {
  if (running >= INSPECTION.together) throw new Refusal(503, 'busy');
  running++;
  try {
    let zip: Uint8Array | undefined;
    try {
      // it could have been replaced since: the reading stops at the size that was announced
      zip = await store.getBytes(upload.key, upload.bytes);
    } catch (error) {
      if ((await store.head(upload.key))?.size === upload.bytes) throw error;
      return { report: OTHER_FILE };
    }
    if (!zip) throw new Refusal(409, 'no-file');
    if (createHash('sha256').update(zip).digest('hex') !== upload.sha256) return { report: OTHER_FILE };
    return (await inspect(zip)) ?? { report: TOO_HEAVY };
  } finally {
    running--;
  }
}

/** The end of an upload; false when this check is no longer the one that counts. */
async function finish(db: Pool | PoolClient, uploadId: string, lease: string, state: 'done' | 'refused', report: Report, versionId: string | null = null): Promise<boolean> {
  const { rowCount } = await db.query('update uploads set state = $3, report = $4, version_id = $5, lease = null, lease_ends_at = null where id = $1 and lease = $2 and state = $6', [uploadId, lease, state, JSON.stringify(report), versionId, 'open']);
  return !!rowCount;
}

/** The object.json that the check took, as the check reads it: some programs write a mark before the text (BOM), which JSON.parse does not take. */
export const readRecord = (bytes: Uint8Array): ObjectFile => JSON.parse(new TextDecoder().decode(bytes)) as ObjectFile;

/** Only names that the server chose, and only types that no browser shows as a page. */
function storedAs(folder: string, path: string, index: number): { key: string; contentType: string } {
  if (path === OBJECT_JSON) return { key: `${folder}/object.json`, contentType: 'application/json' };
  if (path === MODEL_GLB) return { key: `${folder}/model.glb`, contentType: 'model/gltf-binary' };
  return { key: `${folder}/files/${index}`, contentType: 'application/octet-stream' };
}

/** Writes files, a few at the same time. When it throws, no other file is on its way, unless the storage did not say how a write ended. */
async function writeFiles(store: DraftStore, files: readonly { key: string; bytes: Uint8Array; contentType: string }[]): Promise<void> {
  const end = performance.now() + UPLOAD.leaseSeconds * 1000;
  const waiting = [...files];
  const some = async (): Promise<void> => {
    try {
      for (let file = waiting.pop(); file; file = waiting.pop()) {
        if (performance.now() > end) throw new Error('the storage is too slow');
        await store.put(file.key, file.bytes, { contentType: file.contentType, cacheControl: 'private, max-age=31536000, immutable' });
      }
    } catch (error) {
      // the others stop, too
      waiting.length = 0;
      throw error;
    }
  };
  const failed = (await Promise.allSettled(Array.from({ length: 6 }, some))).find((worker) => worker.status === 'rejected');
  if (failed) throw failed.reason;
}

/** Writes the files of a version, and at the end its row: a version is complete, or it is not there. */
async function keepVersion({ pool, store }: Uploads, profileId: string, upload: Upload, lease: string, report: Report, { name, kind, files }: NonNullable<Inspection['object']>): Promise<string> {
  const objectId = upload.objectId ?? randomUUID();
  const versionId = randomUUID();
  const stored = files.map((file, i) => ({ ...file, ...storedAs(`drafts/${objectId}/${versionId}`, file.path, i) }));
  const keys = stored.map(({ key }) => key);
  const record = files.find((file) => file.path === OBJECT_JSON);
  const bytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  const checkRoom = async (db: Pool | PoolClient): Promise<void> => {
    if ((await used(db, profileId, upload.id)).bytes + bytes > DRAFTS.bytes) throw new NoRoom(NO_ROOM);
    if ((await usedByAll(db, upload.id)) + bytes > ALL_DRAFTS.bytes) throw new NoRoom(ALL_FULL);
  };
  // before anything is written, and once more at the end, when no other request can come in between
  await checkRoom(pool);
  // longer than the check may take: until the version is complete, its files count as rubbish
  await pool.query('insert into removals (key, not_before) select key, now() + make_interval(secs => $2) from unnest($1::text[]) as key', [keys, 2 * UPLOAD.leaseSeconds]);
  /** From when on the files can go: a write without a clear end can still come. */
  let rubbishAfter: number = STORAGE.unclearSeconds;
  try {
    await writeFiles(store, stored);
    rubbishAfter = 0;
    await transaction(pool, async (db) => {
      await lock(db, profileId);
      if (upload.objectId) await ownObject(db, profileId, upload.objectId);
      await lockSpace(db);
      await checkRoom(db);
      const { rowCount } = await db.query('delete from removals where key = any($1) and taken is null', [keys]);
      if (rowCount !== keys.length) throw new Refusal(409, 'busy');
      if (!upload.objectId) await db.query('insert into objects (id, profile_id) values ($1, $2)', [objectId, profileId]);
      const { rowCount: added } = await db.query(
        `insert into versions (id, object_id, number, name, kind, bytes, report, object, confirmation, confirmed_at)
         select $1, $2, (select greatest(o.last_number, (select max(number) from versions where object_id = $2)) + 1 from objects o where o.id = $2), $3, $4, $5, $6, $7, u.confirmation, u.confirmed_at from uploads u where u.id = $8`,
        [versionId, objectId, name, kind, bytes, JSON.stringify(report), record && JSON.stringify(readRecord(record.bytes)), upload.id],
      );
      if (!added) throw new Refusal(404, 'not-found');
      await db.query('insert into files (version_id, path, key, bytes, sha256) select $1, * from unnest($2::text[], $3::text[], $4::bigint[], $5::text[])', [versionId, stored.map((f) => f.path), keys, stored.map((f) => f.bytes.byteLength), stored.map((f) => f.sha256)]);
      if (!(await finish(db, upload.id, lease, 'done', report, versionId))) throw new Refusal(409, 'busy');
    });
    return objectId;
  } catch (error) {
    await pool.query('update removals set not_before = now() + make_interval(secs => $2), taken = null where key = any($1)', [keys, rubbishAfter]).catch(() => undefined);
    throw error;
  }
}

/** Deletes the zip now, and once more when its address no longer works: until then it could be sent again. When the upload was deleted during the check, `removals` has a time for it already. */
async function dropZip({ pool, store }: Uploads, { id, key }: Upload): Promise<void> {
  await pool.query(`update removals r set not_before = u.expires_at + make_interval(secs => ${UPLOAD.lateSeconds}), taken = null from uploads u where r.key = $1 and u.id = $2`, [key, id]);
  await store.remove(key).catch(() => undefined);
}

export interface Draft {
  id: string;
  name: string;
  kind: string;
  /** The newest version. */
  version: number;
  changedAt: Date;
  /** Of the newest version; null for a draft. */
  state: ReviewState | null;
  /** The newest approved version, which the releases have. */
  approved: number | null;
  /** A maintainer has hidden the object. */
  hidden: boolean;
}
/** The year of a version `v`, for its copyright line. */
export const VERSION_YEAR = "extract(year from v.created_at at time zone 'UTC')::int";
/** Of an object `o`. */
export const HIDDEN = 'exists (select 1 from hidings h where h.slug = o.slug and h.shown_at is null)';
export async function draftsOf({ pool }: Uploads, profileId: string): Promise<{ drafts: Draft[]; used: Used; limits: typeof DRAFTS }> {
  const { rows } = await pool.query<Draft>(
    `select distinct on (o.id) o.id, v.name, v.kind, v.number as version, v.created_at as "changedAt", r.state,
       (select max(a.number) from versions a where a.object_id = o.id and a.id in ${APPROVED}) as approved, ${HIDDEN} as hidden
     from objects o join versions v on v.object_id = o.id left join reviews r on r.version_id = v.id where o.profile_id = $1 order by o.id, v.number desc`,
    [profileId],
  );
  return { drafts: rows.sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime()), used: await used(pool, profileId), limits: DRAFTS };
}

/** One version of a draft with an address for each file, good for a few minutes. `number`: undefined for the newest. */
export async function draftOf({ pool, store }: Uploads, profileId: string, objectId: string, number: number | undefined): Promise<object> {
  await ownObject(pool, profileId, objectId);
  const { rows: versions } = await pool.query<{ id: string; number: number; name: string; kind: string; createdAt: Date; report: Report; state: ReviewState | null; reason: string | null; releasedAt: Date | null }>(
    'select v.id, v.number, v.name, v.kind, v.created_at as "createdAt", v.report, r.state, r.reason, r.released_at as "releasedAt" from versions v left join reviews r on r.version_id = v.id where v.object_id = $1 order by v.number desc',
    [objectId],
  );
  const version = number === undefined ? versions[0] : versions.find((v) => v.number === number);
  if (!version) throw new Refusal(404, 'not-found');
  const { id: _, ...shown } = version;
  const { rows: objects } = await pool.query<{ hidden: boolean }>(`select ${HIDDEN} as hidden from objects o where o.id = $1`, [objectId]);
  return {
    id: objectId,
    ...shown,
    hidden: objects[0]?.hidden === true,
    versions: versions.map((v) => ({ number: v.number, createdAt: v.createdAt, state: v.state, releasedAt: v.releasedAt })),
    seconds: FILE_SECONDS,
    files: await signedFiles(pool, store, version.id),
  };
}

export interface SignedFile {
  path: string;
  bytes: number;
  sha256: string;
  url: string;
}
/** The files of a version, each with an address for a few minutes. The caller knows that the person may see them. */
export async function signedFiles(pool: Pool, store: DraftStore, versionId: string, only?: readonly string[]): Promise<SignedFile[]> {
  const { rows } = await pool.query<{ path: string; key: string; bytes: number; sha256: string }>('select path, key, bytes::float8 as bytes, sha256 from files where version_id = $1 and ($2::text[] is null or path = any($2)) order by path', [versionId, only ?? null]);
  return Promise.all(rows.map(async ({ key, ...file }) => ({ ...file, url: await store.presignGet(key, FILE_SECONDS) })));
}

/** Deletes a draft with all its versions, and what is on its way to it. Of an approved object, the approved versions stay. */
export async function deleteDraft({ pool }: Uploads, profileId: string, objectId: string): Promise<void> {
  await transaction(pool, async (db) => {
    await lock(db, profileId);
    await ownObject(db, profileId, objectId);
    if (!(await deleteDrafts(db, 'o.id', objectId))) throw new Refusal(409, 'approved');
  });
}

/** Before an account goes: all its drafts, and the zips on their way. True when approved versions stay. The caller has locked the profile. */
export async function deleteAllDrafts(db: PoolClient, profileId: string): Promise<boolean> {
  await deleteDrafts(db, 'o.profile_id', profileId);
  await db.query(`update removals r set not_before = u.expires_at + make_interval(secs => ${UPLOAD.lateSeconds}), taken = null from uploads u where u.key = r.key and u.profile_id = $1`, [profileId]);
  await db.query('delete from uploads where profile_id = $1', [profileId]);
  return !!(await db.query('select 1 from objects where profile_id = $1 limit 1', [profileId])).rowCount;
}
/** Whether something of a person is approved. */
export const hasApproved = async (db: Pool, profileId: string): Promise<boolean> => !!(await db.query('select 1 from objects where profile_id = $1 and slug is not null limit 1', [profileId])).rowCount;

/** Deletes the versions that are not approved, and the objects without an approved one. Answers how many versions went; the next cleaning deletes their files. */
async function deleteDrafts(db: PoolClient, column: 'o.id' | 'o.profile_id', id: string): Promise<number> {
  // a moderator who decides at this moment is waited for
  await db.query(`select 1 from reviews r join objects o on o.id = r.object_id where ${column} = $1 for update of r`, [id]);
  const { rows } = await db.query<{ id: string }>(`select v.id from versions v join objects o on o.id = v.object_id where ${column} = $1 and v.id not in ${APPROVED}`, [id]);
  const versions = rows.map((row) => row.id);
  await db.query('insert into removals (key, not_before) select key, now() from files where version_id = any($1)', [versions]);
  // the objects that stay do not give these numbers again
  await db.query(`update objects o set last_number = greatest(o.last_number, (select max(v.number) from versions v where v.object_id = o.id)) where ${column} = $1`, [id]);
  await db.query('delete from versions where id = any($1)', [versions]);
  await db.query(`delete from objects o where ${column} = $1 and not exists (select 1 from versions v where v.object_id = o.id)`, [id]);
  return versions.length;
}

/** The versions whose link to a game is over: by its time, or because the account is blocked or gone, the version was refused, or the object is hidden. */
export const ENDED_PREVIEWS = `(select x.version_id from previews x join versions v on v.id = x.version_id join objects o on o.id = v.object_id join profiles p on p.id = o.profile_id left join reviews r on r.version_id = v.id
  where x.ends_at <= now() or p.blocked or p.user_id is null or r.state = 'refused' or ${HIDDEN})`;

export interface Cleaned {
  removed: number;
  failed: number;
}

/**
 * Deletes from the storage what may go, and old uploads. It takes each file for a few minutes and holds no connection
 * while it waits for the storage; a check that begins at this moment sees that its zip is taken. What the storage
 * refuses is tried again later. Links to a game that are over go, too.
 */
export async function cleanStorage({ pool, store }: Pick<Uploads, 'pool' | 'store'>, { most = 500, until = Infinity }: { most?: number; until?: number } = {}): Promise<Cleaned> {
  const done = { removed: 0, failed: 0 };
  while (done.removed + done.failed < most && done.failed < CLEANING.failures && performance.now() < until) {
    const taken = randomUUID();
    const { rows } = await pool.query<{ key: string }>(
      `update removals set taken = $1, not_before = now() + make_interval(secs => $2)
       where key = (select key from removals where not_before <= now() order by not_before limit 1 for update skip locked) returning key`,
      [taken, CLEANING.leaseSeconds],
    );
    const key = rows[0]?.key;
    if (!key) break;
    try {
      await store.remove(key);
      done.removed++;
      // not when somebody wrote a new time meanwhile: then the file can come once more
      await pool.query('delete from removals where key = $1 and taken = $2', [key, taken]);
    } catch {
      done.failed++;
      await pool.query('update removals set taken = null, tries = tries + 1, not_before = now() + make_interval(hours => least(tries + 1, 24)) where key = $1 and taken = $2', [key, taken]);
    }
    await breathe();
  }
  await pool.query("delete from uploads where expires_at < now() - interval '1 day' and (lease_ends_at is null or lease_ends_at < now())");
  await pool.query(`delete from previews where version_id in ${ENDED_PREVIEWS}`);
  return done;
}

/**
 * Looks into the storage itself: deletes every zip that waits there for longer than a day, also when no table knows it,
 * as one that arrived after its last deletion. An upload is over long before that. A storage without a list gives an
 * error. After `until` (on the clock of `performance`) it begins nothing new; the next time goes on.
 */
export async function cleanWaiting(store: Pick<DraftStore, 'list' | 'remove'>, { now = Date.now(), until = Infinity }: { now?: number; until?: number } = {}): Promise<Cleaned> {
  const done = { removed: 0, failed: 0 };
  let next: string | undefined;
  do {
    if (performance.now() >= until) return done;
    const page = await store.list(WAITING, next);
    for (const { key, written } of page.files) {
      // a storage that does not know the prefix would list everything
      if (!key.startsWith(WAITING) || written.getTime() > now - CLEANING.waitingSeconds * 1000) continue;
      if (performance.now() >= until) return done;
      try {
        await store.remove(key);
        done.removed++;
      } catch {
        if (++done.failed >= CLEANING.failures) return done;
      }
    }
    if (page.next && page.next === next) throw new Error('the list of the storage does not end');
    next = page.next;
  } while (next);
  return done;
}

/** For a server: one cleaning at a time. Who asks during one gets the same. */
export function cleaner(uploads: Pick<Uploads, 'pool' | 'store'>): () => Promise<Cleaned> {
  let running: Promise<Cleaned> | undefined;
  return () => (running ??= cleanStorage(uploads).finally(() => (running = undefined)));
}

/** The zips on their way to the check. */
const WAITING = 'waiting/';
/** The largest zip that gets an address. */
export const MAX_ZIP = PACKAGE_LIMITS.bytes;
