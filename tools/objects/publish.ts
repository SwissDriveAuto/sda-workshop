/**
 * The releases in the object storage, as games read them: one run brings them up to what is approved, hidden and
 * withdrawn at this moment. For a person, and for a timer. See the README, "Publish the releases".
 */
import type { Pool, PoolClient } from 'pg';
import { hiddenObjects } from '../../server/reports.ts';
import type { DraftStore } from '../../server/storage.ts';
import { factsOfApproved, listApproved, markReleased, readFilesOf, sortOut, type Bad, type Row } from './approved.ts';
import type { CheckedObject } from './index.ts';
import { HIDDEN_KEY, hiddenBytes, RELEASE_LIMITS, WITHDRAWN_KEY, type Changes } from './release-format.ts';
import { folderSource } from './release-source.ts';
import { putFile, type ReleaseStore } from './release-store.ts';
import { contentsOf, factsOf, joined, listReleases, pendingChanges, writeRelease, type ObjectFacts, type Saved } from './release.ts';
import { isWithdrawn, listWithdrawn, startWithdrawn } from './withdrawn.ts';

export interface PublishOptions {
  pool: Pool;
  /** The private storage of the uploads. */
  drafts: Pick<DraftStore, 'getBytes' | 'head'>;
  /** Where the releases are. */
  target: ReleaseStore;
  /** The objects of Git. */
  own: readonly CheckedObject[];
  without?: readonly string[] | undefined;
  /** Without it nothing is written. */
  yes: boolean;
}
export interface Published {
  /** False: everything was as it should be already. */
  changed: boolean;
  /** Undefined when no new release is necessary. */
  changes?: Changes | undefined;
  /** The release that was made. */
  saved?: Saved | undefined;
  /** What was, or would be, written beside the release. */
  lists: string[];
  hidden: string[];
  /** Objects of accounts that are not in the release, although they should be: somebody must look at them. */
  bad: Bad[];
  notes: string[];
  /** Objects of accounts whose version was, or would be, noted in the database as part of a release for the first time. */
  marked: string[];
  /** Why that did not work. The release is not touched by this, and the next run tries it again. */
  markProblem?: string | undefined;
}

/** Writes the list of the hidden objects when it is another one than before. True: it was, or would be, written. */
export async function putHidden(store: ReleaseStore, ids: readonly string[], yes = true): Promise<boolean> {
  const bytes = hiddenBytes(ids);
  const before = await folderSource(store.name, store).read(HIDDEN_KEY, RELEASE_LIMITS.bytes);
  if (before && Buffer.from(before).equals(bytes)) return false;
  if (yes) await putFile(store, HIDDEN_KEY, bytes);
  return true;
}

/** One run at a time. The lock ends with the transaction, so also when this process or its connection breaks. */
async function alone<T>(pool: Pool, work: () => Promise<T>): Promise<T> {
  const db: PoolClient = await pool.connect();
  // (a connection that breaks during the work ends the lock: the next request to the database says so)
  let broken = false;
  const breaks = (): void => void (broken = true);
  db.on('error', breaks);
  try {
    await db.query('begin');
    // the files can take longer than a database lets a transaction wait
    await db.query('set local idle_in_transaction_session_timeout = 0');
    const { rows } = await db.query<{ free: boolean }>("select pg_try_advisory_xact_lock(hashtext('object release ' || current_schema())) as free");
    if (!rows[0]!.free) throw new Error('another run is at work at this moment. This one changed nothing.');
    return await work();
  } finally {
    await db.query('rollback').catch(() => (broken = true));
    db.off('error', breaks);
    db.release(broken);
  }
}

/** Brings the releases of `target` up to date. Safe to repeat: when nothing changed, it reads a few small files and writes nothing. */
export const publish = (options: PublishOptions): Promise<Published> => (options.yes ? alone(options.pool, () => run(options)) : run(options));

async function run({ pool, drafts, target, own, without, yes }: PublishOptions): Promise<Published> {
  const source = folderSource(target.name, target);
  // first what takes away: it counts also when the release fails
  const hidden = await hiddenObjects(pool);
  const lists = (await putHidden(target, hidden, yes)) ? [HIDDEN_KEY] : [];
  if (yes ? await startWithdrawn(target) : !(await target.head(WITHDRAWN_KEY))) lists.push(WITHDRAWN_KEY);

  const { rows, notes } = await listApproved(pool, without, hidden);
  const gone = isWithdrawn(await listWithdrawn(source));
  const withdrawn = new Set<string>();
  const stays = (facts: ObjectFacts): boolean => {
    if (!gone(facts)) return true;
    withdrawn.add(facts.object.id);
    return false;
  };
  const ofGit = own.filter(({ object }) => !hidden.includes(object.id)).filter((checked) => stays(factsOf(checked)));
  // one bad object of an account is left out, and all others go on
  const sorted = sortOut(rows, new Set(ofGit.map(({ object }) => object.id)));
  const bad = [...sorted.bad];
  const known = sorted.rows.map((row) => ({ row, facts: factsOfApproved(row) })).filter(({ facts }) => !facts || stays(facts));
  /** `released`: the versions that are in the newest release, or would be. Without a new one among them it asks nothing. */
  const result = async (released: readonly Row[], changes?: Changes, saved?: Saved): Promise<Published> => {
    if (withdrawn.size) notes.push(`left out, because the model is withdrawn: ${[...withdrawn].join(', ')}`);
    const news = released.filter((row) => !row.released);
    let marked = news.map(({ slug }) => slug);
    let markProblem: string | undefined;
    if (yes && news.length) {
      try {
        marked = await markReleased(pool, news, saved?.id ?? (await listReleases(source)).at(-1)!.id);
      } catch (error) {
        [marked, markProblem] = [[], (error as Error).message];
      }
    }
    return { changed: lists.length > 0 || !!changes, changes, saved, lists, hidden, bad, notes, marked, markProblem };
  };

  const ofGitFacts = ofGit.map(factsOf);
  const facts = known.flatMap((one) => one.facts ?? []);
  // the files are read only when something is new, or when the database does not know enough
  if (facts.length === known.length && !(await pendingChanges(source, contentsOf(joined(ofGitFacts, facts))))) return result(known.map(({ row }) => row));
  const read = await readFilesOf(drafts, known.map(({ row }) => row));
  bad.push(...read.bad);
  const others = read.objects.filter((checked) => stays(factsOf(checked)));
  if (bad.length && !ofGit.length && !others.length) throw new Error(`no object is left for a release, so the last one stays. ${bad.map(({ id, why }) => `${id}: ${why}`).join('. ')}`);
  const ids = new Set(others.map(({ object }) => object.id));
  const released = known.map(({ row }) => row).filter(({ slug }) => ids.has(slug));
  const changes = await pendingChanges(source, contentsOf(joined(ofGitFacts, others.map(factsOf))));
  if (!changes) return result(released);
  const releases = (await listReleases(source)).length;
  if (releases >= RELEASE_LIMITS.releases * 0.9) notes.push(`the storage has ${releases} releases, and ${RELEASE_LIMITS.releases} is the end`);
  if (!yes) return result(released, changes);
  const saved = await writeRelease(target, joined(ofGit, others));
  return result(released, saved.changes, saved);
}
