/** The approved objects of the accounts, for a release. Nothing of the storage is trusted: only the files that the review saw go on. */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { checkFiles, OBJECT_JSON } from 'your-map-your-rules/tools/object-check';
import { versionHash } from '../../server/reviews.ts';
import { ANONYMOUS } from '../../src/object-list.ts';
import type { DraftStore } from '../../server/storage.ts';
import type { CheckedObject } from './index.ts';

interface Row {
  slug: string;
  hash: string;
  anonymous: boolean;
  files: { path: string; key: string; bytes: number; sha256: string }[];
}

/** Of each object the newest approved version. `without`: ids to leave out. `hidden`: the same, for those that a maintainer has hidden. */
export async function readApproved(pool: Pool, store: Pick<DraftStore, 'getBytes'>, without: readonly string[] = [], hidden: readonly string[] = []): Promise<{ objects: CheckedObject[]; notes: string[] }> {
  const { rows } = await pool.query<Row>(
    `select distinct on (o.slug) o.slug, r.hash, p.anonymous,
       (select json_agg(json_build_object('path', f.path, 'key', f.key, 'bytes', f.bytes, 'sha256', f.sha256)) from files f where f.version_id = v.id) as files
     from reviews r join versions v on v.id = r.version_id join objects o on o.id = r.object_id join profiles p on p.id = o.profile_id
     where r.state = 'approved' order by o.slug, v.number desc`,
  );
  const known = new Set(rows.map((row) => row.slug));
  const notes = without.filter((id) => !known.has(id)).map((id) => `there is no approved object ${id} of an account`);
  const objects: CheckedObject[] = [];
  for (const row of rows) if (!without.includes(row.slug) && !hidden.includes(row.slug)) objects.push(await readOne(store, row));
  return { objects, notes };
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
