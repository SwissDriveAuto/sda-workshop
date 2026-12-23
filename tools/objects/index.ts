/** What the build writes about the objects: objects/index.json and the files that later pages load. */
import { createHash } from 'node:crypto';
import { LICENCE_TXT, MODEL_GLB, OBJECT_JSON } from 'your-map-your-rules/tools/object-check';
import { checkEntry, entries } from './check.ts';
import { oneLine } from './result.ts';

export const INDEX_FORMAT = 'ymyr-object-index';
export const INDEX_VERSION = 1;

/** The files of the built site, by their path. Throws when a folder fails the check. */
export async function objectFiles(folder: string): Promise<Map<string, Uint8Array | string>> {
  const out = new Map<string, Uint8Array | string>();
  const objects: object[] = [];
  const problems: string[] = [];
  // the names are sorted, and each is the id of its object
  for (const name of await entries(folder)) {
    const entry = await checkEntry(folder, name);
    const { object, files } = entry.report ?? {};
    if (!object || !files) {
      problems.push(...entry.problems.map((p) => oneLine(`${name}: ${p.where}: ${p.problem}`)));
      continue;
    }
    const sizes: Record<string, number> = {};
    for (const file of [OBJECT_JSON, MODEL_GLB, LICENCE_TXT]) {
      const bytes = files.get(file);
      if (!bytes) continue;
      out.set(`objects/${name}/${file}`, bytes);
      sizes[file] = bytes.byteLength;
    }
    const { id, kind, name: title, size, author, licence, sources, real, place } = object;
    const sha256 = createHash('sha256').update(files.get(MODEL_GLB)!).digest('hex');
    objects.push({ id, kind, name: title, size, author, licence, sources, real, place, files: sizes, sha256 });
  }
  if (problems.length) throw new Error(`objects/ does not pass the check (npm run objects -- check):\n${problems.join('\n')}`);
  out.set('objects/index.json', `${JSON.stringify({ format: INDEX_FORMAT, version: INDEX_VERSION, objects }, null, 2)}\n`);
  return out;
}
