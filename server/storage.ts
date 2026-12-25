/** The private storage of the uploads: a bucket of its own, or a folder on this computer. */
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { createLocalStore, createS3Store, receiveLocalObject, serveLocalObject, type LocalStore, type ObjectStore, type ObjectUploads, type S3Config } from 'your-map-your-rules/tools/storage';
import { STORAGE } from './limits.ts';
import { listFromS3, removeFromFolder, removeFromS3, type Listed } from '../tools/objects/release-store.ts';

export type UploadStorage = { folder: string } | S3Config;

export interface DraftStore extends ObjectStore, ObjectUploads {
  /** Deletes one file. One that is not there is no error. */
  remove(key: string): Promise<void>;
  /** One page of the files whose name starts with `prefix`, a folder with its `/`. `after`: the `next` of the page before. */
  list(prefix: string, after?: string): Promise<Listed>;
  /** For a folder: answers the addresses that it signed. */
  serve?: (request: Request) => Promise<Response>;
}

/** Where the browser sends the files; undefined when it is the site itself. */
export const storageOrigin = (settings: UploadStorage): string | undefined => ('folder' in settings ? undefined : new URL(createS3Store(settings).objectUrl('x')).origin);

/** The signed addresses of a folder start here. */
export const FILES = '/api/files/';

export function openStorage(settings: UploadStorage, secret: string): DraftStore {
  if (!('folder' in settings)) {
    const store = createS3Store(settings);
    return withTimeLimit({ ...store, remove: (key) => removeFromS3(store, key), list: (prefix, after) => listFromS3(store, prefix, after) });
  }
  const store = createLocalStore({ dir: settings.folder, secret, urlPrefix: FILES });
  return { ...store, remove: (key) => removeFromFolder(settings.folder, key), list: (prefix) => listFolder(settings.folder, prefix), serve: (request) => serveFolder(request, store) };
}

/** A storage that does not answer gives an error in time. The request itself goes on: a file can still be written after that. */
export function withTimeLimit(store: DraftStore, ms: number = STORAGE.ms): DraftStore {
  const inTime =
    <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('the storage did not answer in time')), ms)));
      try {
        return await Promise.race([call(...args), late]);
      } finally {
        clearTimeout(timer);
      }
    };
  return { ...store, head: inTime(store.head), put: inTime(store.put), getBytes: inTime(store.getBytes), remove: inTime(store.remove), list: inTime(store.list) };
}

async function listFolder(dir: string, prefix: string): Promise<Listed> {
  const entries = await readdir(path.join(dir, prefix), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? [] : Promise.reject(error)));
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    // another cleaning can delete it at this moment
    const found = await stat(path.join(dir, prefix, entry.name)).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? undefined : Promise.reject(error)));
    if (found) files.push({ key: `${prefix}${entry.name}`, written: found.mtime });
  }
  return { files };
}

async function serveFolder(request: Request, store: LocalStore): Promise<Response> {
  const answer = await (request.method === 'PUT' ? receiveLocalObject(request, store) : serveLocalObject(request, store));
  // a file of a stranger never becomes a page of the site
  answer.headers.set('x-content-type-options', 'nosniff');
  answer.headers.set('content-disposition', 'attachment');
  answer.headers.set('content-security-policy', "default-src 'none'; sandbox");
  return answer;
}
