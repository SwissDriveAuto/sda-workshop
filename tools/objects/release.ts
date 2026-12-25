/** Writes, compares and downloads object releases. See the README, "Object releases". */
import { createHash } from 'node:crypto';
import { checkFiles, LICENCE_TXT, LICENCES, OBJECT_FORMAT, OBJECT_JSON, OBJECT_VERSION, type ObjectFile, type ObjectSource } from 'your-map-your-rules/tools/object-check';
import { fileKey } from 'your-map-your-rules/tools/publish-format';
import { countryOf } from '../../src/country.ts';
import { foreign } from '../../src/html.ts';
import { ALL, chooser, type Choice } from '../../src/object-list.ts';
import { fitsIndex, OWN_LIMITS } from '../../src/own-rules.ts';
import type { CheckedObject } from './index.ts';
import { creditsKey, INDEX_FIELDS, INDEX_FORMAT, isSha256, jsonBytes, OBJECT_FILES, parseIndex, parsePlaces, parseReleases, PLACES_CREDIT, PLACES_FORMAT, PLACES_LICENCE, placesKey, releaseKey, RELEASE_LIMITS, RELEASES_FORMAT, RELEASES_KEY, type Changes, type PlaceRecord, type PlacesFile, type ReleasedObject, type ReleaseFile, type ReleaseIndex, type ReleaseList, WITHDRAWN_KEY } from './release-format.ts';
import { folderSource, type Source } from './release-source.ts';
import { folderToChange, putFile, type ReleaseStore } from './release-store.ts';
import { applyWithdrawn, isWithdrawn, listWithdrawn } from './withdrawn.ts';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const fileOf = (bytes: Uint8Array): ReleaseFile => ({ sha256: sha256(bytes), size: bytes.byteLength });

/** What a release says, without its files. */
export interface Contents {
  objects: readonly ReleasedObject[];
  places: readonly PlaceRecord[];
}
/** A release with the bytes of the files that belong to it as a whole. */
interface Release extends Contents {
  id: string;
  index: Uint8Array;
  credits: Uint8Array;
  placesFile?: Uint8Array;
}

// ---- making the files ----

const licenceText = (id: string): string => (Object.hasOwn(LICENCES, id) ? `${LICENCES[id]!.name}${LICENCES[id]!.data ? '' : ` (https://spdx.org/licenses/${id}.html)`}` : id);
const USED: Readonly<Record<ObjectSource['use'], string>> = { model: 'Made from', texture: 'Texture from', measure: 'Measured with' };

/** Plain text for the players. The names are words of strangers: each stays on its line (the standard allows no line break in them). */
export function creditsText({ objects, places }: Contents): string {
  const parts = objects.map(({ id, name, author, licence, sources, files }) => [
    `${foreign(name)} (${id})`,
    `  Author: ${foreign(author)}`,
    `  Licence: ${licenceText(licence)}`,
    ...(files[LICENCE_TXT] ? [`  Text of the licence: ${fileKey(files[LICENCE_TXT].sha256, LICENCE_TXT)}`] : []),
    // (the standard looks at the author and the licence only when a part of that work is in the model)
    ...sources.map((s) => `  ${USED[s.use]}: ${(s.use === 'measure' ? [s.title] : [s.title, s.author!, licenceText(s.licence!), s.url!]).map(foreign).join(', ')}`),
  ]);
  if (places.length) parts.push([`Where the objects stand: ${PLACES_CREDIT} 1.0 (https://opendatacommons.org/licenses/odbl/1-0/)`]);
  return `${[['Credits of the 3D objects'], ...parts].map((lines) => lines.join('\n')).join('\n\n')}\n`;
}

/** Everything in it comes from the objects: no time and no path, so the same objects give the same release. */
function pack({ objects, places }: Contents): Release {
  const credits = new TextEncoder().encode(creditsText({ objects, places }));
  const placesFile = places.length ? jsonBytes({ format: PLACES_FORMAT, version: 1, licence: PLACES_LICENCE, credit: PLACES_CREDIT, places: [...places] } satisfies PlacesFile) : undefined;
  const index = jsonBytes({ format: INDEX_FORMAT, version: 1, credits: fileOf(credits), ...(placesFile ? { places: fileOf(placesFile) } : {}), objects: [...objects] } satisfies ReleaseIndex);
  // what our own reader refuses is never written: nobody could read this release, and no other could come after it
  for (const [what, bytes] of [['index', index], ['text of the credits', credits], ['file of the places', placesFile]] as const) if (bytes && bytes.byteLength > RELEASE_LIMITS.bytes) throw new Error(`the ${what} would be larger than ${RELEASE_LIMITS.bytes / 1024 ** 2} MB. No release was made.`);
  return { id: sha256(index), index, credits, objects, places, ...(placesFile ? { placesFile } : {}) };
}

// ---- reading ----

/** Reads a file of a release and compares its size and hash. */
async function verified(source: Source, key: string, { sha256: hash, size }: ReleaseFile, what: string): Promise<Uint8Array> {
  const bytes = await source.read(key, size);
  if (!bytes) throw new Error(`${what} is missing (${key})`);
  if (bytes.byteLength !== size || sha256(bytes) !== hash) throw new Error(`${what} is not the file that the release names: wrong size or hash (${key})`);
  return bytes;
}

/** The releases of a source, oldest first; none when it has no list. */
export async function listReleases(source: Source): Promise<ReleaseList['releases']> {
  const bytes = await source.read(RELEASES_KEY, RELEASE_LIMITS.bytes);
  return bytes ? parseReleases(bytes).releases : [];
}

/** The full id for a release that is named by its whole id, by the start of it, or not at all (the newest). */
async function findRelease(source: Source, wanted: string | undefined): Promise<string> {
  // (with its whole id a release needs no list: a game that stays on one trusts nothing else)
  if (isSha256(wanted)) return wanted;
  if (wanted !== undefined && !/^[0-9a-f]{8,63}$/.test(wanted)) throw new Error('name a release with its id, or at least the first 8 signs of it');
  const ids = (await listReleases(source)).map(({ id }) => id);
  if (!ids.length) throw new Error(`there is no release in ${source.name}`);
  if (wanted === undefined) return ids.at(-1)!;
  const [found, more] = new Set(ids.filter((id) => id.startsWith(wanted)));
  if (!found) throw new Error(`there is no release ${wanted}`);
  if (more) throw new Error(`more than one release starts with ${wanted}: write more of its id`);
  return found;
}

interface OpenRelease extends Contents {
  id: string;
  bytes: Uint8Array;
  index: ReleaseIndex;
  placesFile?: Uint8Array;
}

/** The index of the release with this id. */
export async function openIndex(source: Source, id: string): Promise<{ bytes: Uint8Array; index: ReleaseIndex }> {
  const bytes = await source.read(releaseKey(id), RELEASE_LIMITS.bytes);
  if (!bytes) throw new Error(`the index of the release is missing (${releaseKey(id)})`);
  if (sha256(bytes) !== id) throw new Error(`the index of the release has another hash than its name (${releaseKey(id)})`);
  return { bytes, index: parseIndex(bytes) };
}

async function openRelease(source: Source, wanted?: string): Promise<OpenRelease> {
  const id = await findRelease(source, wanted);
  const { bytes, index } = await openIndex(source, id);
  const placesFile = index.places && (await verified(source, placesKey(index.places.sha256), index.places, 'the file of the places'));
  const places = placesFile ? parsePlaces(placesFile, new Set(index.objects.map((o) => o.id))) : [];
  return { id, bytes, index, objects: index.objects, places, ...(placesFile ? { placesFile } : {}) };
}

// ---- comparing ----

function changesBetween(before: Contents, after: Contents): Changes {
  const texts = ({ objects, places }: Contents): Map<string, string> => {
    const where = new Map(places.map((p) => [p.id, p]));
    return new Map(objects.map((o) => [o.id, JSON.stringify([o, where.get(o.id)])]));
  };
  const [old, now] = [texts(before), texts(after)];
  return {
    new: [...now.keys()].filter((id) => !old.has(id)),
    changed: [...now].filter(([id, text]) => old.has(id) && old.get(id) !== text).map(([id]) => id),
    removed: [...old.keys()].filter((id) => !now.has(id)),
  };
}

export interface Comparison {
  before?: string;
  after: string;
  changes: Changes;
}

/** `before` and `after` name releases; without them, the newest is compared with the one before it. */
export async function compareReleases(source: Source, before?: string, after?: string): Promise<Comparison> {
  const newer = await openRelease(source, after);
  if (before === undefined) {
    const ids = (await listReleases(source)).map(({ id }) => id);
    if (!ids.includes(newer.id)) throw new Error(`${RELEASES_KEY} does not name the release ${newer.id}: name two releases`);
    before = ids[ids.lastIndexOf(newer.id) - 1];
    if (before === undefined) return { after: newer.id, changes: changesBetween({ objects: [], places: [] }, newer) };
  }
  const older = await openRelease(source, before);
  return { before: older.id, after: newer.id, changes: changesBetween(older, newer) };
}

// ---- writing ----

export interface Saved {
  id: string;
  objects: number;
  /** False: the folder already ended with this release. */
  added: boolean;
  changes: Changes;
  /** Files that were not in the folder, with those of the release itself. */
  files: number;
  bytes: number;
}

/**
 * Puts a release into a folder or a storage. Each object is checked again by the engine, as the files and fields that a game gets.
 * `whole`: the release itself, when it exists already. The list of releases is written last: when something is wrong before, the folder still ends with its old release.
 */
async function save(store: ReleaseStore, contents: Contents, whole: Release | undefined, fileOfObject: (key: string, file: ReleaseFile, what: string) => Promise<Uint8Array>): Promise<Saved> {
  const target = folderSource(store.name, store);
  const gone = isWithdrawn(await listWithdrawn(target));
  const refused = contents.objects.filter(gone).map(({ id }) => id);
  if (refused.length) throw new Error(`the model of ${refused.join(', ')} is withdrawn (${WITHDRAWN_KEY} in the folder), so it cannot be in a release. Nothing was written. Take the object out of objects/, or give it another model.`);
  const releases = await listReleases(target);
  const last = releases.at(-1);
  const before: Contents = last ? await openRelease(target, last.id) : { objects: [], places: [] };
  if (releases.length >= RELEASE_LIMITS.releases) throw new Error(`the folder has ${RELEASE_LIMITS.releases} releases. Use a new folder.`);

  let [files, bytes] = [0, 0];
  /** The file that the folder already has, when it is whole. */
  const kept = async (key: string, { sha256: hash, size }: ReleaseFile): Promise<Uint8Array | undefined> => {
    const old = (await store.head(key))?.size === size ? await store.getBytes(key) : undefined;
    return old && sha256(old) === hash ? old : undefined;
  };
  const putNew = async (key: string, body: Uint8Array): Promise<void> => {
    if (await kept(key, fileOf(body))) return;
    await putFile(store, key, body);
    files++;
    bytes += body.byteLength;
  };

  const places = new Map(contents.places.map(({ id, place }) => [id, place]));
  for (const { files: own, ...object } of contents.objects) {
    const place = places.get(object.id);
    const parts = new Map<string, Uint8Array>([[OBJECT_JSON, recordBytes(object, place)]]);
    const fresh: [string, Uint8Array][] = [];
    for (const name of OBJECT_FILES) {
      const file = own[name];
      if (!file) continue;
      const key = fileKey(file.sha256, name);
      const old = await kept(key, file);
      const body = old ?? (await fileOfObject(key, file, `${name} of ${object.id}`));
      if (!old) fresh.push([key, body]);
      parts.set(name, body);
    }
    const problem = problemOfParts(parts, object.id);
    if (problem) throw new Error(`${object.id} ${problem}`);
    for (const [key, body] of fresh) await putNew(key, body);
  }
  // only now: the credits are made of fields that passed the check
  const release = whole ?? pack(contents);
  await putNew(creditsKey(sha256(release.credits)), release.credits);
  if (release.placesFile) await putNew(placesKey(sha256(release.placesFile)), release.placesFile);
  await putNew(releaseKey(release.id), release.index);

  // a withdrawal can come in between, and this run may have brought its model back
  const late = isWithdrawn(await listWithdrawn(target));
  if (contents.objects.some(late)) {
    await applyWithdrawn(store, []);
    throw new Error('an object was withdrawn during this run. No release was made: run it again.');
  }
  const added = last?.id !== release.id;
  const changes = changesBetween(before, release);
  if (added) await putFile(store, RELEASES_KEY, jsonBytes({ format: RELEASES_FORMAT, version: 1, releases: [...releases, { id: release.id, changes }] } satisfies ReleaseList));
  return { id: release.id, objects: release.objects.length, added, changes, files, bytes };
}

/** The object.json that a game makes of a release: the fields of the index, and the place. */
const recordBytes = (object: Omit<ReleasedObject, 'files'>, place: PlaceRecord['place'] | undefined): Uint8Array => new TextEncoder().encode(JSON.stringify({ format: OBJECT_FORMAT, version: OBJECT_VERSION, ...object, ...(place ? { place } : {}) }));
function problemOfParts(parts: ReadonlyMap<string, Uint8Array>, id: string): string | undefined {
  const [problem] = checkFiles(new Map(parts), id).problems;
  return problem && `does not pass the check of the object standard: ${problem.where}: ${problem.problem}`;
}

/** An approved object without the bytes of its files. */
export interface ObjectFacts {
  object: ObjectFile;
  /** As in a release. Others can be in it too. */
  files: ReleasedObject['files'];
}
export const factsOf = ({ object, files }: CheckedObject): ObjectFacts => ({ object, files: Object.fromEntries(OBJECT_FILES.flatMap((name) => (files.has(name) ? [[name, fileOf(files.get(name)!)]] : []))) as unknown as ReleasedObject['files'] });

/** Why no release takes an object with these fields and sizes; undefined when it can be in one. */
export function problemOfFacts({ object, files }: ObjectFacts): string | undefined {
  // lists in lists grow in the index, and an index that is too large to read would stop every later release
  if (!fitsIndex(object)) return `the fields of its ${OBJECT_JSON} are longer than ${OWN_LIMITS.fields / 1024} kB in a release`;
  if ((files[LICENCE_TXT]?.size ?? 0) > RELEASE_LIMITS.licenceText) return `${LICENCE_TXT} is larger than ${RELEASE_LIMITS.licenceText / 1024} kB`;
  return undefined;
}
/** The same with its files, checked as a game gets them. What this takes, `save` does not refuse. */
export function problemOfObject(checked: CheckedObject): string | undefined {
  const facts = factsOf(checked);
  const problem = problemOfFacts(facts);
  if (problem) return problem;
  const { objects, places } = contentsOf([facts]);
  const { files, ...object } = objects[0]!;
  const parts = new Map([[OBJECT_JSON, recordBytes(object, places[0]?.place)] as const, ...OBJECT_FILES.flatMap((name) => (files[name] ? [[name, checked.files.get(name)!] as const] : []))]);
  const wrong = problemOfParts(parts, object.id);
  return wrong && `it ${wrong}`;
}

/** What a release of these objects says. */
export function contentsOf(facts: readonly ObjectFacts[]): Contents {
  if (!facts.length) throw new Error('there is no object for a release');
  if (facts.length > RELEASE_LIMITS.objects) throw new Error(`a release has at most ${RELEASE_LIMITS.objects} objects`);
  const places: PlaceRecord[] = [];
  const objects = facts
    .toSorted((a, b) => (a.object.id < b.object.id ? -1 : 1))
    .map(({ object, files }) => {
      const problem = problemOfFacts({ object, files });
      if (problem) throw new Error(`${object.id}: ${problem}`);
      const country = countryOf(object);
      if (object.place) places.push({ id: object.id, ...(country ? { country } : {}), place: object.place });
      const own = OBJECT_FILES.flatMap((name) => (files[name] ? [[name, { sha256: files[name].sha256, size: files[name].size }] as const] : []));
      const fields = INDEX_FIELDS.map((field) => [field, object[field as keyof typeof object]] as const);
      return Object.fromEntries([...fields, ['files', Object.fromEntries(own)]]) as unknown as ReleasedObject;
    });
  return { objects, places };
}

/** Two objects with one id cannot be in a release. */
export function joined<T extends { object: ObjectFile }>(own: readonly T[], others: readonly T[]): T[] {
  const ids = new Set(own.map(({ object }) => object.id));
  const twice = others.filter(({ object }) => ids.has(object.id)).map(({ object }) => object.id);
  if (twice.length) throw new Error(`in objects/ and in an account: ${twice.join(', ')}. No release was written. Leave out the one of the account with --without <id>.`);
  return [...own, ...others];
}

/** What would change with these contents: nothing (undefined) when the newest release says the same. It writes nothing. */
export async function pendingChanges(source: Source, contents: Contents): Promise<Changes | undefined> {
  const last = (await listReleases(source)).at(-1);
  if (last?.id === pack(contents).id) return undefined;
  return changesBetween(last ? await openRelease(source, last.id) : { objects: [], places: [] }, contents);
}

/** Writes a release of these objects into a folder or a storage, after the releases that are there. */
export async function writeRelease(to: string | ReleaseStore, checked: readonly CheckedObject[]): Promise<Saved> {
  const contents = contentsOf(checked.map(factsOf));
  const bodies = new Map(checked.flatMap(({ files }) => OBJECT_FILES.flatMap((name) => (files.has(name) ? [[fileKey(sha256(files.get(name)!), name), files.get(name)!] as const] : []))));
  return save(typeof to === 'string' ? folderToChange(to) : to, contents, undefined, async (key) => bodies.get(key)!);
}

export interface Downloaded extends Saved {
  /** Ids in the choice that the release does not have. */
  unknown: string[];
  /** Ids in the choice whose model is withdrawn: left out. */
  withdrawn: string[];
}

export interface DownloadOptions {
  choice?: Choice;
  release?: string | undefined;
  /** Gets a line for each withdrawn file that is taken out of the folder. */
  tell?: (line: string) => void;
}

/**
 * Downloads a release, or a choice of it, into a folder. A choice becomes a release of its own there, with its own credits.
 * First of all the folder takes over the list of the withdrawn files: that counts also when the download fails later. The
 * list can only take away, so it needs no trust, and it can never bring in an object or another file.
 */
export async function downloadRelease(source: Source, folder: string, { choice = ALL, release: wanted, tell }: DownloadOptions = {}): Promise<Downloaded> {
  const gone = isWithdrawn(await applyWithdrawn(folderToChange(folder), await listWithdrawn(source), tell));
  const release = await openRelease(source, wanted);
  const countries = new Map(release.places.map(({ id, country }) => [id, country]));
  const takes = chooser(choice);
  const chosen = release.objects.filter(({ id, kind }) => takes({ id, kind, country: countries.get(id) }));
  if (!chosen.length && choice.objects !== 'all') throw new Error('no object of the release is in your choice');
  const objects = chosen.filter((object) => !gone(object));
  const withdrawn = chosen.filter(gone).map(({ id }) => id);
  if (withdrawn.length && !objects.length) throw new Error(`nothing is left to download: every object of the release${choice.objects === 'all' ? '' : ' in your choice'} is withdrawn (${withdrawn.join(', ')})`);
  const ids = new Set(objects.map(({ id }) => id));
  const contents: Contents = { objects, places: release.places.filter(({ id }) => ids.has(id)) };
  // everything, and nothing of it withdrawn: exactly the release that the source has
  const whole =
    objects.length === release.objects.length
      ? { ...contents, id: release.id, index: release.bytes, credits: await verified(source, creditsKey(release.index.credits.sha256), release.index.credits, 'the file of the credits'), ...(release.placesFile ? { placesFile: release.placesFile } : {}) }
      : undefined;
  const has = new Set(release.objects.map(({ id }) => id));
  const saved = await save(folderToChange(folder), contents, whole, (key, file, what) => verified(source, key, file, what));
  return { ...saved, withdrawn, unknown: choice.objects === 'all' ? [] : [...new Set(choice.objects)].filter((id) => !has.has(id)) };
}
