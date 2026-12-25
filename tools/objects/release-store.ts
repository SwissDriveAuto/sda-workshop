/**
 * A folder or an object storage whose files can also be deleted, for the withdrawal of an object. The storage code of the
 * engine reads and writes; it has no way to delete, on purpose, so that is here and nowhere else.
 */
import { createHash } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { checkKey, contentTypeFor, immutableCacheControl, storeFromEnv, type LocalStore, type ObjectStore, type ObjectWriter, type S3Store } from 'your-map-your-rules/tools/storage';
import { RELEASES_KEY, WITHDRAWN_KEY } from './release-format.ts';
import { folderStore } from './release-source.ts';

export interface ReleaseStore extends ObjectWriter {
  /** For messages. */
  name: string;
  /** Deletes one file. One that is not there is no error. */
  remove(key: string): Promise<void>;
}

const CHANGING: readonly string[] = [RELEASES_KEY, WITHDRAWN_KEY];
/** Writes a file of a release with its content type and cache time. */
export const putFile = (store: ObjectWriter, key: string, body: Uint8Array): Promise<void> =>
  store.put(key, body, { contentType: key.endsWith('.txt') ? 'text/plain; charset=utf-8' : contentTypeFor(key), cacheControl: CHANGING.includes(key) ? 'no-cache' : immutableCacheControl(false) });

export function folderToChange(dir: string): ReleaseStore {
  const { head, put, getBytes } = folderStore(dir);
  return {
    name: dir,
    head,
    put,
    getBytes,
    remove: (key) => removeFromFolder(dir, key),
  };
}
export async function removeFromFolder(dir: string, key: string): Promise<void> {
  const parts = checkKey(key).split('/');
  // first what the store wrote beside the file: when this breaks in between, the file is still found the next time
  await rm(`${path.resolve(dir, '.meta', ...parts)}.json`, { force: true });
  await rm(path.resolve(dir, ...parts), { force: true });
}

/** The code of an S3 error, for example AccessDenied. Never its text: that can repeat the key id and the signed request. */
const errorCode = (answer: string): string => /<Code>(\w{1,60})<\/Code>/.exec(answer)?.[1] ?? '';

/** An error of the storage without the answer of the server and without addresses. */
function plainError(err: unknown): Error {
  const { message } = err as Error;
  const [status] = /^[A-Z]+ \S+: HTTP \d{3}/.exec(message) ?? [];
  return new Error(status ? `${status} ${errorCode(message)}`.trim() : `the object storage: ${message.replace(/\S*:\/\/\S*/g, '(address)')}`);
}

/** Deletes with the standard request DeleteObjects: the storage code of the engine signs requests to the bucket, but no DELETE of a file. */
export async function removeFromS3(store: S3Store, key: string): Promise<void> {
  const body = `<?xml version="1.0" encoding="UTF-8"?><Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Object><Key>${checkKey(key)}</Key></Object></Delete>`;
  const digest = (algorithm: string) => createHash(algorithm).update(body);
  const response = await store.bucketRequest('POST', 'delete', {
    body,
    headers: { 'Content-Type': 'application/xml', 'Content-MD5': digest('md5').digest('base64'), 'X-Amz-Content-Sha256': digest('sha256').digest('hex') },
  });
  const answer = await response.text();
  if (!response.ok) throw new Error(`DELETE ${key}: HTTP ${response.status} ${answer}`);
  // an error for a single file comes with the status 200
  if (/<Error[\s>]/.test(answer)) throw new Error(`DELETE ${key}: ${errorCode(answer) || 'unknown error'}`);
}

/** The storage of the environment variables of the engine (its tools/storage/README.md), with the keys that may write. */
export function storageToChange(env: NodeJS.ProcessEnv): ReleaseStore {
  const store = storeFromEnv(env, 'publish') as ObjectStore & (LocalStore | S3Store);
  if ('dir' in store) return folderToChange(store.dir);
  const plain =
    <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T> =>
      call(...args).catch((err: unknown) => {
        throw plainError(err);
      });
  return { name: 'the object storage', head: plain(store.head), put: plain(store.put), getBytes: plain(store.getBytes), remove: plain((key: string) => removeFromS3(store, key)) };
}
