/**
 * The files of an object release (README, "Object releases"), and their strict readers: a release can come from any
 * address, so nothing in it is trusted. The fields of an object itself are checked by the engine, together with its
 * model (release.ts); here is what the release adds.
 *
 *   releases.json                      the releases, oldest first; it changes
 *   withdrawn.json                     the models that were taken out of all releases; it changes, and only gets longer
 *   hidden.json                        the objects that are hidden on the site at the moment; it changes in both directions
 *   releases/<sha256>.json             the index of a release, named by its own hash
 *   files/<aa>/<sha256>.<ext>          models, licence texts, places and credits, by their hash (layout of the engine)
 */
import { LICENCE_TXT, MODEL_GLB, OBJECT_FIELDS, PACKAGE_LIMITS, type ObjectFile, type ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { fileKey, type IndexedFile } from 'your-map-your-rules/tools/publish-format';
import { isCountry, isId } from '../../src/object-list.ts';
import { OWN_LIMITS } from '../../src/own-rules.ts';

const MB = 1024 * 1024;
export const RELEASE_LIMITS = {
  objects: 10_000,
  releases: 1000,
  /** Of releases.json, of withdrawn.json, of hidden.json, of an index, of the places and of the credits. */
  bytes: 32 * MB,
  licenceText: OWN_LIMITS.licenceText,
  /** Entries of withdrawn.json. */
  withdrawn: 10_000,
  /** Signs of a reason in it. */
  reason: 200,
} as const;

export type ReleaseFile = Pick<IndexedFile, 'sha256' | 'size'>;

/** The fields of its object.json, without the place, and its files. */
export interface ReleasedObject extends Omit<ObjectFile, 'format' | 'version' | 'place'> {
  files: { [MODEL_GLB]: ReleaseFile; [LICENCE_TXT]?: ReleaseFile };
}
/** Where an object stands: map data under another licence than the model, so it is in a file of its own. */
export interface PlaceRecord {
  id: string;
  country?: string;
  place: ObjectPlace;
}

export const INDEX_FORMAT = 'ymyr-object-release';
export interface ReleaseIndex {
  format: typeof INDEX_FORMAT;
  version: 1;
  /** Text to show to players. */
  credits: ReleaseFile;
  /** Only when an object has a place. */
  places?: ReleaseFile;
  /** Sorted by id. */
  objects: ReleasedObject[];
}

export const PLACES_FORMAT = 'ymyr-object-places';
export const PLACES_LICENCE = 'ODbL-1.0';
/** The words that the ODbL page of the engine (LICENSE-DATA.md) asks for. */
export const PLACES_CREDIT = 'Contains community map data from Your Map, Your Rules, ODbL';
export interface PlacesFile {
  format: typeof PLACES_FORMAT;
  version: 1;
  licence: typeof PLACES_LICENCE;
  credit: string;
  places: PlaceRecord[];
}

/** Ids of objects. */
export interface Changes {
  new: string[];
  changed: string[];
  removed: string[];
}
export const RELEASES_FORMAT = 'ymyr-object-releases';
export const RELEASES_KEY = 'releases.json';
export interface ReleaseList {
  format: typeof RELEASES_FORMAT;
  version: 1;
  /** Oldest first: the last one is the newest. `id`: the SHA-256 of its index. `changes`: since the one before. */
  releases: { id: string; changes: Changes }[];
}

export const WITHDRAWN_FORMAT = 'ymyr-object-withdrawn';
export const WITHDRAWN_KEY = 'withdrawn.json';
/** The only reasons that we write, the first one is the default. Never a free text: the list is public, and personal data must not get into it. */
export const WITHDRAWN_REASONS = ['removed on request', 'breaks a rule of the workshop', 'faulty file'] as const;
export type WithdrawnReason = (typeof WITHDRAWN_REASONS)[number];
/** A `model.glb` that no release gives any more. */
export interface WithdrawnFile {
  sha256: string;
  /** Ids of all objects that had it, sorted. */
  objects: string[];
  /** YYYY-MM-DD */
  date: string;
  /** One of ours, or the text of a newer list. Words of a stranger: never show them as HTML. */
  reason: string;
}
export interface WithdrawnList {
  format: typeof WITHDRAWN_FORMAT;
  version: 1;
  /** Sorted by hash, each once. */
  files: WithdrawnFile[];
}

/**
 * The ids of the objects that a maintainer has hidden and not shown again: a game does not show them while they are in it.
 * The release alone cannot say this: an object can also be missing for another reason, and then a game may keep it.
 */
export const HIDDEN_FORMAT = 'ymyr-object-hidden';
export const HIDDEN_KEY = 'hidden.json';
export interface HiddenList {
  format: typeof HIDDEN_FORMAT;
  version: 1;
  /** Sorted. */
  objects: string[];
}

export const releaseKey = (id: string): string => `releases/${id}.json`;
export const modelKey = (sha256: string): string => fileKey(sha256, MODEL_GLB);
export const placesKey = (sha256: string): string => fileKey(sha256, 'places.json');
export const creditsKey = (sha256: string): string => fileKey(sha256, 'credits.txt');
/** The files of an object that a release has. The names in an index are only these, so they are never a path. */
export const OBJECT_FILES = [MODEL_GLB, LICENCE_TXT] as const;

export const isSha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

type Fields = Record<string, unknown>;
type Fail = (why: string) => never;

/** Reads JSON of this format; `read` gets its fields and a way to refuse them. */
function parse<T>(bytes: Uint8Array, format: string, what: string, read: (json: Fields, fail: Fail) => T): T {
  const fail: Fail = (why) => {
    throw new Error(`${what} is not valid: ${why}`);
  };
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('it is not JSON');
  }
  const top = fields(json, 'the file', fail);
  if (top.format !== format || top.version !== 1) fail(`it is not "${format}" version 1. A newer version needs a newer workshop.`);
  return read(top, fail);
}
function fields(value: unknown, where: string, fail: Fail): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : fail(`${where} is not a list of fields`);
}
const list = (value: unknown, max: number, where: string, fail: Fail): unknown[] => (Array.isArray(value) && value.length <= max ? value : fail(`"${where}" is not a list of at most ${max}`));
function file(value: unknown, max: number, where: string, fail: Fail): ReleaseFile {
  const { sha256, size } = fields(value, where, fail);
  if (!isSha256(sha256)) return fail(`${where}: "sha256" is not a SHA-256`);
  if (!Number.isInteger(size) || (size as number) < 0 || (size as number) > max) return fail(`${where}: "size" is not a number of bytes up to ${max}`);
  return { sha256, size: size as number };
}
/** The id of an entry; each only once. */
function newId(value: unknown, seen: Set<string>, where: string, fail: Fail): string {
  if (!isId(value)) return fail(`${where}: "id" is not an id`);
  if (seen.has(value)) fail(`"${value}" is in it twice`);
  seen.add(value);
  return value;
}

export function parseIndex(bytes: Uint8Array): ReleaseIndex {
  return parse(bytes, INDEX_FORMAT, 'the index of the release', (json, fail) => {
    const seen = new Set<string>();
    const objects = list(json.objects, RELEASE_LIMITS.objects, 'objects', fail).map((value, i) => {
      const entry = fields(value, `object ${i + 1}`, fail);
      const id = newId(entry.id, seen, `object ${i + 1}`, fail);
      if ('format' in entry || 'version' in entry || 'place' in entry) fail(`${id}: "format", "version" and "place" do not belong into the index`);
      const files = fields(entry.files, `the files of ${id}`, fail);
      if (Object.keys(files).some((name) => !(OBJECT_FILES as readonly string[]).includes(name))) fail(`${id}: only ${OBJECT_FILES.join(' and ')} can be files of an object`);
      const model = file(files[MODEL_GLB], PACKAGE_LIMITS.bytes, `${id}, ${MODEL_GLB}`, fail);
      const licence = files[LICENCE_TXT] === undefined ? undefined : file(files[LICENCE_TXT], RELEASE_LIMITS.licenceText, `${id}, ${LICENCE_TXT}`, fail);
      // the other fields are checked with the model, before the object is used
      return { ...entry, files: { [MODEL_GLB]: model, ...(licence ? { [LICENCE_TXT]: licence } : {}) } } as unknown as ReleasedObject;
    });
    return {
      format: INDEX_FORMAT,
      version: 1,
      credits: file(json.credits, RELEASE_LIMITS.bytes, 'credits', fail),
      ...(json.places === undefined ? {} : { places: file(json.places, RELEASE_LIMITS.bytes, 'places', fail) }),
      objects,
    };
  });
}

/** The places for the objects with these ids. */
export function parsePlaces(bytes: Uint8Array, ids: ReadonlySet<string>): PlaceRecord[] {
  return parse(bytes, PLACES_FORMAT, 'the file of the places', (json, fail) => {
    const seen = new Set<string>();
    return list(json.places, RELEASE_LIMITS.objects, 'places', fail).map((value, i) => {
      const entry = fields(value, `place ${i + 1}`, fail);
      const id = newId(entry.id, seen, `place ${i + 1}`, fail);
      if (!ids.has(id)) fail(`the release has no object "${id}"`);
      if (entry.country !== undefined && !isCountry(entry.country)) fail(`${id}: "country" is not a country`);
      // (the engine checks what is in it)
      return { id, ...(entry.country === undefined ? {} : { country: entry.country as string }), place: fields(entry.place, `the place of ${id}`, fail) as unknown as ObjectPlace };
    });
  });
}

export function parseReleases(bytes: Uint8Array): ReleaseList {
  return parse(bytes, RELEASES_FORMAT, RELEASES_KEY, (json, fail) => ({
    format: RELEASES_FORMAT,
    version: 1,
    releases: list(json.releases, RELEASE_LIMITS.releases, 'releases', fail).map((value, i) => {
      const entry = fields(value, `release ${i + 1}`, fail);
      if (!isSha256(entry.id)) return fail(`release ${i + 1}: "id" is not a SHA-256`);
      const changes = fields(entry.changes, `the changes of release ${i + 1}`, fail);
      const ids = (name: keyof Changes): string[] => list(changes[name], RELEASE_LIMITS.objects, name, fail).map((id) => (isId(id) ? id : fail(`release ${i + 1}: "${name}" has something that is not an id`)));
      return { id: entry.id, changes: { new: ids('new'), changed: ids('changed'), removed: ids('removed') } };
    }),
  }));
}

export const isReason = (value: unknown): value is WithdrawnReason => (WITHDRAWN_REASONS as readonly unknown[]).includes(value);
const isShortText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= RELEASE_LIMITS.reason && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

export function parseWithdrawn(bytes: Uint8Array): WithdrawnFile[] {
  return parse(bytes, WITHDRAWN_FORMAT, WITHDRAWN_KEY, (json, fail) => {
    const seen = new Set<string>();
    return list(json.files, RELEASE_LIMITS.withdrawn, 'files', fail).map((value, i) => {
      const { sha256, objects, date, reason } = fields(value, `file ${i + 1}`, fail);
      if (!isSha256(sha256)) return fail(`file ${i + 1}: "sha256" is not a SHA-256`);
      if (seen.has(sha256)) fail(`${sha256} is in it twice`);
      seen.add(sha256);
      const own = new Set<string>();
      const ids = list(objects, RELEASE_LIMITS.objects, 'objects', fail).map((id) => newId(id, own, `file ${i + 1}`, fail));
      if (!ids.length) fail(`file ${i + 1}: "objects" is empty`);
      if (!isDate(date)) return fail(`file ${i + 1}: "date" is not a date like 2026-01-31`);
      // a later version can have other reasons: an old reader must still take the files out
      if (!isShortText(reason)) return fail(`file ${i + 1}: "reason" is not a text of one line with at most ${RELEASE_LIMITS.reason} signs`);
      return { sha256, objects: ids, date, reason };
    });
  });
}

/** Both lists as one. A file that is in both keeps the date and the reason of the first. */
export function mergeWithdrawn(first: readonly WithdrawnFile[], second: readonly WithdrawnFile[]): WithdrawnFile[] {
  const files = new Map<string, WithdrawnFile>();
  for (const file of [...first, ...second]) {
    const known = files.get(file.sha256) ?? file;
    files.set(file.sha256, { sha256: known.sha256, objects: [...new Set([...known.objects, ...file.objects])].sort(), date: known.date, reason: known.reason });
  }
  return [...files.values()].sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
}

/** The bytes of the list. It must stay readable: what our own reader refuses is never written. */
export function withdrawnBytes(files: WithdrawnFile[]): Uint8Array {
  const bytes = jsonBytes({ format: WITHDRAWN_FORMAT, version: 1, files } satisfies WithdrawnList);
  if (bytes.byteLength > RELEASE_LIMITS.bytes) throw new Error(`${WITHDRAWN_KEY} would be too large`);
  parseWithdrawn(bytes);
  return bytes;
}

/** The bytes of the list of the hidden objects. */
export function hiddenBytes(ids: readonly string[]): Uint8Array {
  if (ids.length > RELEASE_LIMITS.objects) throw new Error(`${HIDDEN_KEY} would have more than ${RELEASE_LIMITS.objects} objects`);
  return jsonBytes({ format: HIDDEN_FORMAT, version: 1, objects: [...ids].sort() } satisfies HiddenList);
}

/** The fields that an index takes over from an object.json, always in this order. */
export const INDEX_FIELDS: readonly string[] = OBJECT_FIELDS.filter((field) => !['format', 'version', 'place'].includes(field));
/** As text of a file of the release: the same value always gives the same bytes. */
export const jsonBytes = (value: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
