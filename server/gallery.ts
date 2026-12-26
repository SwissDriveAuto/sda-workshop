/**
 * The approved objects of the accounts, for everybody: what the next release takes (`tools/objects/approved.ts`), so
 * the newest approved version of each object that is not hidden. Drafts and older versions cannot be reached here.
 */
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { LICENCE_TXT, MODEL_GLB, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { ANONYMOUS } from '../src/object-list.ts';
import { licenceWithoutHolder, ownLicence } from './anonymous.ts';
import { Refusal } from './http.ts';
import { FILE_SECONDS, GALLERY_LIST, GALLERY_SECONDS } from './limits.ts';
import type { DraftStore } from './storage.ts';
import { signedFiles, VERSION_YEAR, type SignedFile, type Uploads } from './uploads.ts';

interface Row {
  object: string;
  anonymous: boolean;
  versionId: string;
  hidden: boolean;
  picture: string | null;
  year: number;
}
const NEWEST = `select distinct on (o.id) r.object, r.picture, p.anonymous, ${VERSION_YEAR} as year, v.id as "versionId", o.slug, r.decided_at,
    exists (select 1 from hidings h where h.slug = o.slug and h.shown_at is null) as hidden
  from reviews r join versions v on v.id = r.version_id join objects o on o.id = r.object_id join profiles p on p.id = o.profile_id
  where r.state = 'approved'`;
const ORDER = 'order by o.id, v.number desc';

/** As the release writes it. */
const publicObject = ({ object, anonymous }: Row): ObjectFile => ({ ...(JSON.parse(object) as ObjectFile), ...(anonymous ? { author: ANONYMOUS } : {}) });

/**
 * The signed addresses of pictures, each used again for half of its time: everybody may ask for the list, as often as they
 * want, and a thousand signatures take half a second.
 */
const signed = new WeakMap<DraftStore, Map<string, { address: Promise<string>; until: number }>>();
function pictureAddress(store: DraftStore, key: string): Promise<string> {
  const known = signed.get(store) ?? new Map<string, { address: Promise<string>; until: number }>();
  signed.set(store, known);
  const found = known.get(key);
  if (found && found.until > performance.now()) return found.address;
  // (an address that is over is of no use: the next list makes the ones that it needs)
  if (known.size >= 2 * GALLERY_LIST) known.clear();
  const address = store.presignGet(key, FILE_SECONDS);
  known.set(key, { address, until: performance.now() + (FILE_SECONDS / 2) * 1000 });
  address.catch(() => known.delete(key));
  return address;
}

/** What a card of the gallery needs. */
export type GalleryObject = Pick<ObjectFile, 'id' | 'kind' | 'name' | 'author' | 'licence' | 'real' | 'place'> & { /** The address of its picture; null without one. */ picture: string | null };
/** The newest first, when there are more than the list holds. */
async function galleryObjects({ pool, store }: Uploads): Promise<GalleryObject[]> {
  const { rows } = await pool.query<Row>(`select * from (${NEWEST} ${ORDER}) n where object is not null and not hidden order by decided_at desc limit $1`, [GALLERY_LIST]);
  return Promise.all(
    rows.map(async (row) => {
      const { id, kind, name, author, licence, real, place } = publicObject(row);
      return { id, kind, name, author, licence, real, ...(place ? { place: { map: place.map, at: place.at, heading: place.heading } } : {}), picture: row.picture && (await pictureAddress(store, row.picture)) };
    }),
  );
}

const lists = new WeakMap<DraftStore, { list: Promise<GalleryObject[]>; until: number }>();
/** The same list for all who ask within some seconds: it reads much, and everybody may ask as often as they want. */
export function keptGallery(uploads: Uploads): Promise<GalleryObject[]> {
  const { store, gallerySeconds = GALLERY_SECONDS } = uploads;
  const kept = lists.get(store);
  if (kept && kept.until > performance.now()) return kept.list;
  const list = galleryObjects(uploads);
  lists.set(store, { list, until: performance.now() + gallerySeconds * 1000 });
  list.catch(() => lists.delete(store));
  return list;
}

export interface ShownObject {
  object: ObjectFile;
  hidden: boolean;
  /** The model and the text of its licence, as in a release. */
  files: SignedFile[];
  seconds: number;
}
/** `maintainer`: who may also see a hidden one. */
async function shownRow(pool: Pool, slug: string, maintainer: boolean): Promise<Row> {
  const { rows } = await pool.query<Row>(`${NEWEST} and o.slug = $1 ${ORDER}`, [slug]);
  const [row] = rows;
  // the same for a hidden one, a draft and none
  if (!row?.object || (row.hidden && !maintainer)) throw new Refusal(404, 'not-found');
  return row;
}
/** One object by its id. */
export async function galleryObject({ pool, store }: Uploads, slug: string, maintainer: boolean): Promise<ShownObject> {
  const row = await shownRow(pool, slug, maintainer);
  const files = await signedFiles(pool, store, row.versionId, [MODEL_GLB, LICENCE_TXT]);
  // the file in the storage still has the name
  const at = files.findIndex(({ path }) => path === LICENCE_TXT);
  if (row.anonymous && at >= 0) {
    const text = await readLicence(pool, store, row);
    // without it when it cannot be read: the rest of the page works
    files.splice(at, 1, ...(text ? [{ path: LICENCE_TXT, bytes: text.byteLength, sha256: createHash('sha256').update(text).digest('hex'), url: `${LICENCE_ADDRESS}?id=${encodeURIComponent(slug)}` }] : []));
  }
  return { object: publicObject(row), hidden: row.hidden, seconds: FILE_SECONDS, files };
}

export const LICENCE_ADDRESS = '/api/object/licence';
/** As in a release; undefined when there is none, or when the storage does not give it. */
async function readLicence(pool: Pool, store: DraftStore, { versionId, object, year }: Row): Promise<Uint8Array | undefined> {
  const { rows } = await pool.query<{ key: string; bytes: number }>('select key, bytes::float8 as bytes from files where version_id = $1 and path = $2', [versionId, LICENCE_TXT]);
  if (!rows[0]) return undefined;
  const record = JSON.parse(object) as ObjectFile;
  const own = ownLicence(record, year);
  if (own) return own;
  const file = await store.getBytes(rows[0].key, rows[0].bytes).catch(() => undefined);
  return file && licenceWithoutHolder(file, record);
}
/** The text of the licence without the name of the author, as in a release. Only for an object whose author did not want the name to stay: all others have the address of the file. */
export async function anonymousLicence({ pool, store }: Uploads, slug: string, maintainer: boolean): Promise<Uint8Array> {
  const row = await shownRow(pool, slug, maintainer);
  const text = row.anonymous ? await readLicence(pool, store, row) : undefined;
  if (!text) throw new Refusal(404, 'not-found');
  return text;
}
