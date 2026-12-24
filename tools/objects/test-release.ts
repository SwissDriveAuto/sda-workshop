/** Invented objects and temporary folders for the tests of the releases. */
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { OBJECTS_FOLDER } from './check.ts';
import { readObjects } from './index.ts';
import { writeRelease } from './release.ts';

export const root = await mkdtemp(path.join(tmpdir(), 'workshop-release-'));
after(() => rm(root, { recursive: true, force: true }));
let folders = 0;
export const newFolder = (): string => path.join(root, String(folders++));

const bench = path.join(OBJECTS_FOLDER, 'park-bench');
const json = JSON.parse(await readFile(path.join(bench, 'object.json'), 'utf8'));
const benchModel = await readFile(path.join(bench, 'model.glb'));
export const PLACE = { map: 'lv95', at: [2600000, 1200000], heading: 90 };
/** Invented objects: benches, one that stands somewhere, one under a licence that needs its text. */
export const OBJECTS: Record<string, object> = {
  'a-bench': {},
  'b-tower': { kind: 'landmark', real: true, place: PLACE, collision: 'none' },
  'c-fountain': { kind: 'fountain', author: 'Person \u202eOne', licence: 'MIT', sources: [{ use: 'model', title: 'Old fountain', author: 'Person Two', url: 'https://example.test/fountain', licence: 'MIT' }, { use: 'measure', title: 'My photos', author: { not: 'text' } }] },
};

/** The model of the bench with another letter in the name of a material. */
function otherModel(letter: string): Buffer {
  const text = benchModel.toString('latin1').replace('"name": "w', `"name": "${letter}`);
  return Buffer.from(text, 'latin1');
}

/** `model`: a letter, for a model with other bytes. */
export async function objects(wanted: Record<string, object> = OBJECTS): Promise<string> {
  const folder = newFolder();
  for (const [id, fields] of Object.entries(wanted)) {
    await cp(bench, path.join(folder, id), { recursive: true });
    const { model, ...own } = fields as { model?: string };
    await writeFile(path.join(folder, id, 'object.json'), JSON.stringify({ ...json, id, ...own }));
    if (model) await writeFile(path.join(folder, id, 'model.glb'), otherModel(model));
    if ('licence' in fields) await writeFile(path.join(folder, id, 'LICENSE.txt'), 'MIT License. Copyright Person Two');
  }
  return folder;
}
export const release = async (to: string, wanted?: Record<string, object>) => writeRelease(to, await readObjects(await objects(wanted)));

export async function allFiles(folder: string): Promise<Map<string, string>> {
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  return new Map(await Promise.all(files.sort().map(async (f) => [path.relative(folder, f), (await readFile(f)).toString('hex')] as const)));
}
export const readJson = async (folder: string, key: string) => JSON.parse(await readFile(path.join(folder, key), 'utf8'));
export const hash = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
