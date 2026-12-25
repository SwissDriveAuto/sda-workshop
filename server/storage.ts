/** The private storage of the uploads: a bucket of its own, or a folder on this computer. */
import { createLocalStore, createS3Store, receiveLocalObject, serveLocalObject, type LocalStore, type ObjectStore, type ObjectUploads, type S3Config } from 'your-map-your-rules/tools/storage';
import { removeFromFolder, removeFromS3 } from '../tools/objects/release-store.ts';

export type UploadStorage = { folder: string } | S3Config;

export interface DraftStore extends ObjectStore, ObjectUploads {
  /** Deletes one file. One that is not there is no error. */
  remove(key: string): Promise<void>;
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
    return { ...store, remove: (key) => removeFromS3(store, key) };
  }
  const store = createLocalStore({ dir: settings.folder, secret, urlPrefix: FILES });
  return { ...store, remove: (key) => removeFromFolder(settings.folder, key), serve: (request) => serveFolder(request, store) };
}

async function serveFolder(request: Request, store: LocalStore): Promise<Response> {
  const answer = await (request.method === 'PUT' ? receiveLocalObject(request, store) : serveLocalObject(request, store));
  // a file of a stranger never becomes a page of the site
  answer.headers.set('x-content-type-options', 'nosniff');
  answer.headers.set('content-disposition', 'attachment');
  answer.headers.set('content-security-policy', "default-src 'none'; sandbox");
  return answer;
}
