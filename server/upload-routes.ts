/** The addresses of the uploads and drafts. Each needs a person who is signed in, and shows only what is theirs. */
import { CONFIRMATION } from './confirmation.ts';
import { json, Refusal, type Call, type Fields, type Routes } from './http.ts';
import { checkUpload, cleanStorage, deleteDraft, draftOf, draftsOf, MAX_ZIP, startUpload, type Uploads } from './uploads.ts';

const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const idIn = (value: unknown): string => {
  if (!isId(value)) throw new Refusal(404, 'not-found');
  return value;
};

function readZip({ bytes, sha256 }: Fields): { bytes: number; sha256: string } {
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 1 || bytes > MAX_ZIP) throw new Refusal(400, 'request');
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Refusal(400, 'request');
  return { bytes, sha256 };
}

/** `personOf`: the profile of who asks, or a refusal. */
export function uploadRoutes(uploads: Uploads, personOf: (request: Request) => Promise<string>, logError: (where: string, error: unknown) => void): Routes {
  /** After the answer: nobody waits for the storage. */
  const cleanAfter = ({ around }: Call): void => around.after(cleanStorage(uploads, 50).then(() => undefined, (error: unknown) => logError('cleaning the storage', error)));
  return {
    '/api/uploads': {
      POST: async (call) => {
        const person = await personOf(call.request);
        const { body } = call;
        const zip = readZip(body);
        if (body.confirmation !== CONFIRMATION) throw new Refusal(400, 'request');
        const upload = await startUpload(uploads, person, zip, body.object === undefined ? undefined : idIn(body.object));
        cleanAfter(call);
        return json(201, upload);
      },
    },
    '/api/uploads/check': {
      POST: async ({ request, body }) => {
        const checked = await checkUpload(uploads, await personOf(request), idIn(body.id));
        return json(checked.object ? 200 : 422, checked);
      },
    },
    '/api/drafts': {
      GET: async ({ request }) => json(200, await draftsOf(uploads, await personOf(request))),
    },
    '/api/draft': {
      GET: async ({ request }) => {
        const person = await personOf(request);
        const { searchParams } = new URL(request.url);
        const version = searchParams.get('version');
        if (version !== null && !/^[1-9]\d{0,6}$/.test(version)) throw new Refusal(404, 'not-found');
        return json(200, await draftOf(uploads, person, idIn(searchParams.get('id')), version === null ? undefined : Number(version)));
      },
      DELETE: async (call) => {
        await deleteDraft(uploads, await personOf(call.request), idIn(call.body.id));
        cleanAfter(call);
        return json(200, {});
      },
    },
  };
}
