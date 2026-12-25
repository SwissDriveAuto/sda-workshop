/** The approved objects of the accounts, for a release. Nothing of the storage is trusted: only the files that the review saw go on. */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { checkFiles, OBJECT_JSON, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { versionHash } from '../../server/reviews.ts';
import { ANONYMOUS } from '../../src/object-list.ts';
import type { DraftStore } from '../../server/storage.ts';
import type { CheckedObject } from './index.ts';
import type { ReleasedObject } from './release-format.ts';
import type { ObjectFacts } from './release.ts';

interface Row {
  slug: string;
  hash: string;
  anonymous: boolean;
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
    `select distinct on (o.slug) o.slug, r.hash, r.object, p.anonymous, p.blocked,
       (select json_agg(json_build_object('path', f.path, 'key', f.key, 'bytes', f.bytes, 'sha256', f.sha256)) from files f where f.version_id = v.id) as files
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

/** What the database alone says about them; undefined when it does not know one well enough. */
export function factsOfApproved(rows: readonly Row[]): ObjectFacts[] | undefined {
  const facts: ObjectFacts[] = [];
  for (const { object, anonymous, files } of rows) {
    if (object === null) return undefined;
    facts.push({ object: { ...(JSON.parse(object) as ObjectFile), ...(anonymous ? { author: ANONYMOUS } : {}) }, files: Object.fromEntries(files.map((f) => [f.path, { sha256: f.sha256, size: f.bytes }])) as unknown as ReleasedObject['files'] });
  }
  return facts;
}

/** Their files too, each compared with the approval. */
export async function readFilesOf(store: Pick<DraftStore, 'getBytes'>, rows: readonly Row[]): Promise<CheckedObject[]> {
  const objects: CheckedObject[] = [];
  for (const row of rows) objects.push(await readOne(store, row));
  return objects;
}

/** Both in one. */
export async function readApproved(pool: Pool, store: Pick<DraftStore, 'getBytes'>, without?: readonly string[], hidden?: readonly string[]): Promise<{ objects: CheckedObject[]; notes: string[] }> {
  const { rows, notes } = await listApproved(pool, without, hidden);
  return { objects: await readFilesOf(store, rows), notes };
}

async function readOne(store: Pick<DraftStore, 'getBytes'>, { slug, hash, anonymous, files }: Row): Promise<CheckedObject> {
  if (versionHash(files) !== hash) throw new Error(`${slug}: its files are not the version that was approved`);
  const parts = new Map<string, Uint8Array>();
  for (const { path, key, bytes, sha256 } of files) {
    const body = await store.getBytes(key, bytes);
    if (!body || createHash('sha256').update(body).digest('hex') !== sha256) throw new Error(`${slug}: ${path} is not the file that was approved, or it is missing`);
    parts.set(path, body);
  }
  // the person deleted the account and did not want the name to stay
  if (anonymous) parts.set(OBJECT_JSON, new TextEncoder().encode(`${JSON.stringify({ ...(JSON.parse(new TextDecoder().decode(parts.get(OBJECT_JSON))) as object), author: ANONYMOUS }, null, 2)}\n`));
  // the standard can have changed since
  const { object, model, problems } = checkFiles(parts, slug);
  if (!object || !model || problems.length) throw new Error(`${slug} does not pass the check any more: ${problems[0]?.where}: ${problems[0]?.problem}`);
  return { object, model, files: parts };
}
