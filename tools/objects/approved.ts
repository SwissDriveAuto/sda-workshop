/** The approved objects of the accounts, for a release. Nothing of the storage is trusted: only the files that the review saw go on. */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { checkFiles, LICENCE_TXT, MODEL_GLB, OBJECT_JSON, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { licenceWithoutHolder, ownLicence } from '../../server/anonymous.ts';
import { versionHash } from '../../server/reviews.ts';
import { ANONYMOUS } from '../../src/object-list.ts';
import { VERSION_YEAR } from '../../server/uploads.ts';
import type { DraftStore } from '../../server/storage.ts';
import type { CheckedObject } from './index.ts';
import type { ReleasedObject } from './release-format.ts';
import { problemOfFacts, problemOfObject, type ObjectFacts } from './release.ts';

export interface Row {
  /** The review of this version. */
  review: string;
  /** The database knows already that this version is in a release. */
  released: boolean;
  slug: string;
  hash: string;
  anonymous: boolean;
  /** Of the version. */
  year: number;
  /** The account of the author is blocked. */
  blocked: boolean;
  /** Its object.json, null for one that was sent before the database kept it. */
  object: string | null;
  files: { path: string; key: string; bytes: number; sha256: string }[];
}

/** The newest approved version of each object of an account, without those that a release leaves out. */
export interface Approved {
  rows: Row[];
  notes: string[];
}
/** `without`: ids to leave out. `hidden`: the same, for those that a maintainer has hidden. Those of blocked authors are left out too. */
export async function listApproved(pool: Pool, without: readonly string[] = [], hidden: readonly string[] = []): Promise<Approved> {
  const { rows } = await pool.query<Row>(
    `select distinct on (o.slug) r.id as review, r.release is not null as released, o.slug, r.hash, r.object, p.anonymous, p.blocked, ${VERSION_YEAR} as year,
       (select coalesce(json_agg(json_build_object('path', f.path, 'key', f.key, 'bytes', f.bytes, 'sha256', f.sha256)), '[]') from files f where f.version_id = v.id) as files
     from reviews r join versions v on v.id = r.version_id join objects o on o.id = r.object_id join profiles p on p.id = o.profile_id
     where r.state = 'approved' order by o.slug, v.number desc`,
  );
  const known = new Set(rows.map((row) => row.slug));
  const notes = without.filter((id) => !known.has(id)).map((id) => `there is no approved object ${id} of an account`);
  const taken = rows.filter(({ slug }) => !without.includes(slug) && !hidden.includes(slug));
  const blocked = taken.filter((row) => row.blocked).map(({ slug }) => slug);
  if (blocked.length) notes.push(`left out, because the account of the author is blocked: ${blocked.join(', ')}`);
  return { rows: taken.filter((row) => !row.blocked), notes };
}

/** Notes that these versions are in the release with this id, for their authors. The first release of a version stays. Answers the ids of the objects. */
export async function markReleased(pool: Pool, rows: readonly Row[], release: string): Promise<string[]> {
  const { rows: marked } = await pool.query<{ slug: string }>('update reviews set release = $2, released_at = now() where id = any($1) and release is null returning slug', [rows.map(({ review }) => review), release.slice(0, 8)]);
  return marked.map(({ slug }) => slug).sort();
}

/** An object that no release can take, and why. */
export interface Bad {
  id: string;
  why: string;
}

/** The new text of the licence, for own work of a person who did not want the name to stay: the file in the storage is not needed. */
function newLicence({ object, anonymous, files, year }: Row): Uint8Array | undefined {
  if (!anonymous || object === null || !files.some(({ path }) => path === LICENCE_TXT)) return undefined;
  try {
    return ownLicence(JSON.parse(object) as ObjectFile, year);
  } catch {
    return undefined;
  }
}
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** What the database alone says about one; undefined when it does not know it well enough, so that its files must be read. */
export function factsOfApproved(row: Row): ObjectFacts | undefined {
  const { slug, object, anonymous, files } = row;
  try {
    const record = object === null ? undefined : (JSON.parse(object) as ObjectFile);
    if (record?.id !== slug || !files.some(({ path }) => path === MODEL_GLB)) return undefined;
    const licence = newLicence(row);
    // made from others: only the file itself says how its text changes
    if (anonymous && !licence && files.some(({ path }) => path === LICENCE_TXT)) return undefined;
    return { object: { ...record, ...(anonymous ? { author: ANONYMOUS } : {}) }, files: Object.fromEntries(files.map((f) => [f.path, licence && f.path === LICENCE_TXT ? { sha256: sha256(licence), size: licence.byteLength } : { sha256: f.sha256, size: f.bytes }])) as unknown as ReleasedObject['files'] };
  } catch {
    return undefined;
  }
}

/**
 * Their files, each compared with the approval. An object that is wrong by itself is `bad`: a file is missing or another
 * one, or it does not pass the check any more. A storage that does not work is an error, and never a list of bad objects:
 * else a release without them would take them out of the games.
 */
export async function readFilesOf(store: Pick<DraftStore, 'getBytes' | 'head'>, rows: readonly Row[]): Promise<{ objects: CheckedObject[]; bad: Bad[] }> {
  const objects: CheckedObject[] = [];
  const bad: Bad[] = [];
  let [asked, came] = [0, 0];
  for (const row of rows) {
    const bodies = new Map<string, Uint8Array | undefined>();
    const licence = newLicence(row);
    for (const { path, key, bytes } of row.files) {
      if (licence && path === LICENCE_TXT) continue;
      asked++;
      const body = await readBody(store, key, bytes);
      if (body !== 'missing') came++;
      bodies.set(path, typeof body === 'string' ? undefined : body);
    }
    const result = checkOne(row, bodies);
    if (typeof result === 'string') bad.push({ id: row.slug, why: result });
    else objects.push(result);
  }
  // a wrong bucket or an empty one says "not found" for every file, like one that was lost
  if (asked && !came) throw new Error(`the storage has not one of the ${asked} files of the approved objects, so the storage itself or its settings are wrong`);
  return { objects, bad };
}

/** A file of at most `bytes`. An error of the storage is thrown; a file that is there and larger is `other`. */
async function readBody(store: Pick<DraftStore, 'getBytes' | 'head'>, key: string, bytes: number): Promise<Uint8Array | 'missing' | 'other'> {
  try {
    return (await store.getBytes(key, bytes)) ?? 'missing';
  } catch (error) {
    // the reading stops at the size that was approved, with an error too: only another size makes it one of the file
    const there = await store.head(key);
    if (there && there.size > bytes) return 'other';
    throw error;
  }
}

/** Both in one, for a person who looks at it: the first bad object stops it. */
export async function readApproved(pool: Pool, store: Pick<DraftStore, 'getBytes' | 'head'>, without?: readonly string[], hidden?: readonly string[]): Promise<{ objects: CheckedObject[]; notes: string[] }> {
  const { rows, notes } = await listApproved(pool, without, hidden);
  const { objects, bad } = await readFilesOf(store, rows);
  if (bad[0]) throw new Error(`${bad[0].id}: ${bad[0].why}`);
  return { objects, notes };
}

/** The object, or why it cannot be in a release. */
function checkOne(row: Row, bodies: ReadonlyMap<string, Uint8Array | undefined>): CheckedObject | string {
  const { slug, hash, anonymous, files, year } = row;
  const licence = newLicence(row);
  if (versionHash(files) !== hash) return 'its files are not the version that was approved';
  const parts = new Map<string, Uint8Array>();
  for (const { path, sha256: approved } of files) {
    if (licence && path === LICENCE_TXT) continue;
    const body = bodies.get(path);
    if (!body || sha256(body) !== approved) return `${path} is not the file that was approved, or it is missing`;
    parts.set(path, body);
  }
  try {
    // the person deleted the account and did not want the name to stay
    if (anonymous) {
      const record = JSON.parse(new TextDecoder().decode(parts.get(OBJECT_JSON))) as ObjectFile;
      parts.set(OBJECT_JSON, new TextEncoder().encode(`${JSON.stringify({ ...record, author: ANONYMOUS }, null, 2)}\n`));
      const file = parts.get(LICENCE_TXT);
      const without = licence ?? (file && (ownLicence(record, year) ?? licenceWithoutHolder(file, record)));
      if (without) parts.set(LICENCE_TXT, without);
    }
    // the standard can have changed since
    const { object, model, problems } = checkFiles(parts, slug);
    if (!object || !model || problems.length) return `it does not pass the check any more: ${problems[0]?.where}: ${problems[0]?.problem}`;
    const checked = { object, model, files: parts };
    return problemOfObject(checked) ?? checked;
  } catch (error) {
    return `it does not pass the check any more: ${(error as Error).message}`;
  }
}

/** Sorts out what the database alone shows: an id that is in objects/ too, and fields that no release takes. */
export function sortOut(rows: readonly Row[], own: ReadonlySet<string>): { rows: Row[]; bad: Bad[] } {
  const good: Row[] = [];
  const bad: Bad[] = [];
  for (const row of rows) {
    const facts = factsOfApproved(row);
    const why = own.has(row.slug) ? 'the same id is in objects/ too' : facts && problemOfFacts(facts);
    if (why) bad.push({ id: row.slug, why });
    else good.push(row);
  }
  return { rows: good, bad };
}
