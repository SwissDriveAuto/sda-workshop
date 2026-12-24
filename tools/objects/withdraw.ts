/** Takes an object, or one version of it, out of all releases. See the README, "Withdraw an object". */
import { MODEL_GLB } from 'your-map-your-rules/tools/object-check';
import { isId } from '../../src/object-list.ts';
import { modelKey, type WithdrawnFile, type WithdrawnReason } from './release-format.ts';
import { folderSource } from './release-source.ts';
import type { ReleaseStore } from './release-store.ts';
import { listReleases, openIndex } from './release.ts';
import { applyWithdrawn, listWithdrawn } from './withdrawn.ts';

export interface PlannedFile {
  sha256: string;
  size: number;
  /** Ids of the releases that name it, oldest first. */
  releases: string[];
  /** Ids of all objects that have it as their model. */
  objects: string[];
  /** Its entry, when it is on the list already. */
  listed?: WithdrawnFile;
  there: boolean;
}
export interface Withdrawal {
  id: string;
  files: PlannedFile[];
  /** Other files of the list that are still there: an earlier withdrawal did not finish. */
  leftovers: string[];
}

/** What a withdrawal would do. It reads every release first: when one cannot be read, there is no plan and so no change. */
export async function planWithdrawal(store: ReleaseStore, id: string, file?: string): Promise<Withdrawal> {
  if (!isId(id)) throw new Error('that is not the id of an object');
  if (file !== undefined && !/^[0-9a-f]{8,64}$/.test(file)) throw new Error('name a file with its SHA-256, or at least the first 8 signs of it');
  const source = folderSource(store.name, store);
  const list = await listWithdrawn(source);
  const releases = new Set((await listReleases(source)).map((release) => release.id));
  if (!releases.size) throw new Error(`there is no release in ${store.name}`);

  const models = new Map<string, { size: number; releases: Set<string>; objects: Set<string> }>();
  for (const release of releases) {
    for (const object of (await openIndex(source, release)).index.objects) {
      const { sha256, size } = object.files[MODEL_GLB];
      const model = models.get(sha256) ?? { size, releases: new Set(), objects: new Set() };
      model.releases.add(release);
      model.objects.add(object.id);
      models.set(sha256, model);
    }
  }
  const own = [...models].filter(([, { objects }]) => objects.has(id));
  if (!own.length) throw new Error(`no release in ${store.name} has an object "${id}"`);
  const wanted = own.filter(([sha256]) => sha256.startsWith(file ?? ''));
  if (!wanted.length) throw new Error(`no release has a model of "${id}" that starts with ${file}`);
  if (file !== undefined && wanted.length > 1) throw new Error(`more than one model of "${id}" starts with ${file}: write more of its hash`);

  const files: PlannedFile[] = [];
  for (const [sha256, model] of wanted) {
    const listed = list.find((entry) => entry.sha256 === sha256);
    files.push({ sha256, size: model.size, releases: [...model.releases], objects: [...model.objects].sort(), ...(listed ? { listed } : {}), there: (await store.head(modelKey(sha256))) !== undefined });
  }
  const leftovers: string[] = [];
  for (const { sha256 } of list) {
    if (!files.some((f) => f.sha256 === sha256) && (await store.head(modelKey(sha256)))) leftovers.push(modelKey(sha256));
  }
  return { id, files, leftovers };
}

/** Does what the plan says. Running it again finishes what broke, and changes no date and no reason of earlier. */
export async function withdraw(store: ReleaseStore, { files }: Withdrawal, reason: WithdrawnReason, tell?: (line: string) => void, date: string = new Date().toISOString().slice(0, 10)): Promise<void> {
  await applyWithdrawn(store, files.map(({ sha256, objects }) => ({ sha256, objects, date, reason })), tell);
}
