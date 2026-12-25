/** The list of the withdrawn files, and taking them out of a folder or a storage. See the README, "Withdraw an object". */
import { MODEL_GLB } from 'your-map-your-rules/tools/object-check';
import { mergeWithdrawn, modelKey, parseWithdrawn, RELEASE_LIMITS, withdrawnBytes, WITHDRAWN_KEY, type ReleasedObject, type WithdrawnFile } from './release-format.ts';
import { folderSource, type Source } from './release-source.ts';
import { putFile, type ReleaseStore } from './release-store.ts';

/** The withdrawn files of a source; none when it has no list. A list that cannot be read is an error, never "none". */
export async function listWithdrawn(source: Source): Promise<WithdrawnFile[]> {
  const bytes = await source.read(WITHDRAWN_KEY, RELEASE_LIMITS.bytes);
  return bytes ? parseWithdrawn(bytes) : [];
}

export function isWithdrawn(list: readonly WithdrawnFile[]): (object: Pick<ReleasedObject, 'files'>) => boolean {
  const hashes = new Set(list.map(({ sha256 }) => sha256));
  return ({ files }) => hashes.has(files[MODEL_GLB].sha256);
}

/**
 * Writes an empty list when the store has none. Many storages answer 403 and not 404 for a file that does not exist, and a
 * game that cannot read the list takes nothing. True: it was written.
 */
export async function startWithdrawn(store: ReleaseStore): Promise<boolean> {
  if (await store.head(WITHDRAWN_KEY)) return false;
  await putFile(store, WITHDRAWN_KEY, withdrawnBytes([]));
  return true;
}

/**
 * Adds files to the list of the store, then deletes every file of the list that is still there. The list comes first and
 * is read back: when it breaks later, nobody takes the files any more, and the next run finishes. Returns the whole list.
 */
export async function applyWithdrawn(store: ReleaseStore, added: readonly WithdrawnFile[], tell: (line: string) => void = () => {}): Promise<WithdrawnFile[]> {
  const before = await listWithdrawn(folderSource(store.name, store));
  const list = mergeWithdrawn(before, added);
  if (JSON.stringify(list) !== JSON.stringify(before)) {
    const bytes = withdrawnBytes(list);
    try {
      await putFile(store, WITHDRAWN_KEY, bytes);
      const back = await store.getBytes(WITHDRAWN_KEY);
      if (!back || !Buffer.from(back).equals(bytes)) throw new Error('it reads back different');
    } catch (err) {
      throw new Error(`${WITHDRAWN_KEY} could not be written: ${(err as Error).message}. No file was deleted. Run the same command again.`, { cause: err });
    }
    tell(`${WITHDRAWN_KEY} is written: ${list.length} withdrawn file(s)`);
  }
  let left = 0;
  for (const key of list.map(({ sha256 }) => modelKey(sha256))) {
    try {
      if (!(await store.head(key))) continue;
      await store.remove(key);
      if (await store.head(key)) throw new Error('it is still there after the deletion');
      tell(`Deleted, because it is withdrawn: ${key}`);
    } catch (err) {
      left++;
      tell(`NOT deleted: ${key}: ${(err as Error).message}`);
    }
  }
  if (left) throw new Error(`${left} withdrawn file(s) can still be there, see "NOT deleted" above. They are on the list ${WITHDRAWN_KEY}, so no game that reads it takes them. Run the same command again to finish.`);
  return list;
}
