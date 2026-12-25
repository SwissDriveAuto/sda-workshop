/**
 * What a connected game reads: the newest version of each own object of a person, also drafts. docs/connect-a-game.md
 * describes the answer: a change that a reader cannot take needs a new `version`. No name of a person is in it, so
 * neither the author, the sources nor the text of the licence.
 */
import { createHash } from 'node:crypto';
import { MODEL_GLB, OBJECT_JSON, type ObjectFile, type ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { CONNECTED_LIST, FILE_SECONDS } from './limits.ts';
import { recordOf, versionHash, type ReviewState } from './reviews.ts';
import { HIDDEN, signedFiles, type Uploads } from './uploads.ts';

interface Newest {
  object: string;
  version: string;
  number: number;
  name: string;
  kind: string;
  state: Exclude<ReviewState, 'refused'> | null;
  files: { path: string; sha256: string }[];
}
export interface OwnObjects {
  /** Of everything that matters, without the addresses of the files. A version never changes, so its hash stands for its place too. */
  etag: string;
  rows: Newest[];
}

/** One query, and nothing from the storage. Without a refused version and a hidden object, and without vehicles, which never have a place. */
export async function ownObjects({ pool }: Pick<Uploads, 'pool'>, profileId: string): Promise<OwnObjects> {
  const { rows } = await pool.query<Newest>(
    `select * from (
       select distinct on (o.id) o.id as object, v.id as version, v.number, v.name, v.kind, r.state, v.created_at,
         (select json_agg(json_build_object('path', f.path, 'sha256', f.sha256)) from files f where f.version_id = v.id) as files
       from objects o join versions v on v.object_id = o.id left join reviews r on r.version_id = v.id
       where o.profile_id = $1 and r.state is distinct from 'refused' and not ${HIDDEN} order by o.id, v.number desc
     ) n where n.kind <> 'vehicle' order by n.created_at desc, n.object`,
    [profileId],
  );
  const matters = rows.map(({ object, number, state, files }) => [object, number, state, versionHash(files)]);
  return { etag: `W/"${createHash('sha256').update(JSON.stringify(matters)).digest('base64url')}"`, rows };
}

/** The object.json of these versions, by the id of the version. One from before the column is read from the storage, once. */
async function recordsOf({ pool, store }: Uploads, versions: readonly string[]): Promise<Map<string, ObjectFile>> {
  const { rows } = await pool.query<{ id: string; object: string | null; key: string; sha256: string }>(
    'select v.id, coalesce(v.object, r.object) as object, f.key, f.sha256 from versions v join files f on f.version_id = v.id and f.path = $2 left join reviews r on r.version_id = v.id where v.id = any($1)',
    [versions, OBJECT_JSON],
  );
  return new Map(
    await Promise.all(
      rows.map(async ({ id, object, ...file }) => {
        if (object !== null) return [id, JSON.parse(object) as ObjectFile] as const;
        const record = await recordOf(store, file);
        await pool.query('update versions set object = $2 where id = $1', [id, JSON.stringify(record)]);
        return [id, record] as const;
      }),
    ),
  );
}

/** Only the fields that the standard knows: a file can have more, with anything in them. */
const placeOf = ({ map, at, heading, height, replaces, clears }: ObjectPlace): ObjectPlace => ({ map, at, heading, ...(height === undefined ? {} : { height }), ...(replaces ? { replaces } : {}), ...(clears ? { clears } : {}) });

export interface OwnObjectsAnswer {
  format: 'ymyr-own-objects';
  version: 1;
  /** With a place, the newest first. */
  objects: {
    /** Of the object in the workshop: the same for all its versions. */
    id: string;
    /** The `id` in its object.json. */
    slug: string;
    version: number;
    /** Of all files of the version. */
    hash: string;
    state: 'draft' | Exclude<ReviewState, 'refused'>;
    name: string;
    kind: string;
    size: ObjectFile['size'];
    place: ObjectPlace;
    files: Record<string, { sha256: string; size: number; url: string }>;
  }[];
  /** How many own objects have no place yet. */
  withoutPlace: number;
  /** How long the addresses of the files work. */
  seconds: number;
}
/** `site`: for the addresses of a storage that is a folder. */
export async function ownObjectsAnswer(uploads: Uploads, { rows }: OwnObjects, site: string): Promise<OwnObjectsAnswer> {
  const records = await recordsOf(uploads, rows.map((row) => row.version));
  // (one that was deleted at this moment has no record)
  const all = rows.flatMap((row) => records.get(row.version) ? [{ ...row, record: records.get(row.version)! }] : []);
  const placed = all.flatMap(({ record, ...row }) => (record.place ? [{ ...row, record, place: record.place }] : []));
  const objects = await Promise.all(
    placed.slice(0, CONNECTED_LIST).map(async ({ object, version, number, state, name, kind, files, record: { id: slug, size }, place }) => ({
      id: object,
      slug,
      version: number,
      hash: versionHash(files),
      state: state ?? ('draft' as const),
      name,
      kind,
      size: { width: size.width, length: size.length, height: size.height },
      place: placeOf(place),
      files: Object.fromEntries((await signedFiles(uploads.pool, uploads.store, version, [MODEL_GLB])).map(({ path, sha256, bytes, url }) => [path, { sha256, size: bytes, url: new URL(url, site).href }])),
    })),
  );
  return { format: 'ymyr-own-objects', version: 1, objects: objects.filter(({ files }) => files[MODEL_GLB]), withoutPlace: all.length - placed.length, seconds: FILE_SECONDS };
}
