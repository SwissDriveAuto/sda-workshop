/** What the build writes about the objects: objects/index.json, and for each object its files, its pictures and its zip. */
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { LICENCE_TXT, MODEL_GLB, OBJECT_JSON, type ModelFacts, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { BESIDE_FILE, objectPage, PICTURE_FILE, zipName } from '../../src/addresses.ts';
import type { ObjectPageData } from '../../src/gallery-page.ts';
import { drawObject } from '../pictures/object.ts';
import { checkEntry, entries } from './check.ts';
import { oneLine } from './result.ts';

export const INDEX_FORMAT = 'ymyr-object-index';
export const INDEX_VERSION = 1;

/** An object that passed the check. */
export interface CheckedObject {
  object: ObjectFile;
  model: ModelFacts;
  files: ReadonlyMap<string, Uint8Array>;
}
type SiteFiles = Map<string, Uint8Array | string>;

/** These folders of `folder`, or all. Throws when one fails the check. */
export async function readObjects(folder: string, names?: readonly string[]): Promise<CheckedObject[]> {
  const objects: CheckedObject[] = [];
  const problems: string[] = [];
  // the names are sorted, and each is the id of its object
  for (const name of names ?? (await entries(folder))) {
    const entry = await checkEntry(folder, name);
    const { object, model, files } = entry.report ?? {};
    if (object && model && files) objects.push({ object, model, files });
    else problems.push(...entry.problems.map((p) => oneLine(`${name}: ${p.where}: ${p.problem}`)));
  }
  if (problems.length) throw new Error(`objects/ does not pass the check (npm run objects -- check):\n${problems.join('\n')}`);
  return objects;
}

/** The files of its folder that the site serves one by one. */
function ownFiles({ object, files }: CheckedObject): Map<string, Uint8Array> {
  return new Map([OBJECT_JSON, MODEL_GLB, LICENCE_TXT].flatMap((file) => (files.has(file) ? [[file, files.get(file)!] as const] : [])));
}

export function indexJson(objects: readonly CheckedObject[]): string {
  const list = objects.map((checked) => {
    const { id, kind, name, size, author, licence, sources, real, place } = checked.object;
    const files = Object.fromEntries([...ownFiles(checked)].map(([file, bytes]) => [file, bytes.byteLength]));
    const sha256 = createHash('sha256').update(checked.files.get(MODEL_GLB)!).digest('hex');
    return { id, kind, name, size, author, licence, sources, real, place, files, sha256 };
  });
  return `${JSON.stringify({ format: INDEX_FORMAT, version: INDEX_VERSION, objects: list }, null, 2)}\n`;
}

/** The whole folder of the object, as it passed the check. The same files always give the same zip. */
export function zipOf({ object, files }: CheckedObject): Uint8Array {
  const sorted = [...files].sort(([a], [b]) => (a < b ? -1 : 1));
  return zipSync(Object.fromEntries(sorted.map(([file, bytes]) => [`${object.id}/${file}`, bytes])), { mtime: new Date(2026, 0, 1) });
}

/** Everything of one object that the site serves beside its page, and what the page says about it. */
export async function objectFiles(checked: CheckedObject): Promise<{ files: SiteFiles; page: ObjectPageData }> {
  const { object, model } = checked;
  const { id } = object;
  const zip = zipOf(checked);
  let pictures: Awaited<ReturnType<typeof drawObject>>;
  try {
    pictures = await drawObject(checked.files.get(MODEL_GLB)!);
  } catch (err) {
    throw new Error(oneLine(`${id}: the pictures could not be drawn: ${(err as Error).message}`), { cause: err });
  }
  const files: SiteFiles = new Map([...ownFiles(checked), [PICTURE_FILE, pictures.alone], [BESIDE_FILE, pictures.beside], [zipName(id), zip]]);
  const home = objectPage(id).slice(1);
  return { files: new Map([...files].map(([file, bytes]) => [`${home}${file}`, bytes])), page: { object, model, zipBytes: zip.byteLength } };
}

/** All files of the built site for these objects, by their path, and the data of their pages. */
export async function siteFiles(objects: readonly CheckedObject[]): Promise<{ files: SiteFiles; pages: ObjectPageData[] }> {
  const files: SiteFiles = new Map([['objects/index.json', indexJson(objects)]]);
  const pages: ObjectPageData[] = [];
  for (const checked of objects) {
    const one = await objectFiles(checked);
    for (const [file, bytes] of one.files) files.set(file, bytes);
    pages.push(one.page);
  }
  return { files, pages };
}
