/** The addresses for everybody (the approved objects, the list of what is hidden, a report) and those of the maintainers. */
import { anonymousLicence, galleryObject, keptGallery, LICENCE_ADDRESS } from './gallery.ts';
import { json, Refusal, type Call, type Routes } from './http.ts';
import { atLeast, type Profile } from './profiles.ts';
import { act, addReport, blockAuthor, hiddenObjects, isAction, maintainerOrRefuse, objectIn, readReport, reportedObjects } from './reports.ts';
import { idIn } from './upload-routes.ts';
import type { Uploads } from './uploads.ts';

interface People {
  /** Who asks, or a refusal. */
  personOf(request: Request): Promise<Profile>;
  /** The same, undefined for a visitor without an account. */
  visitorOf(request: Request): Promise<Profile | undefined>;
}
/** `limit`: counts a report of this network, or ends the answer. `known`: of a person with an account. `siteObjects`: the ids of the objects of Git. */
export function publicRoutes(uploads: Uploads, { personOf, visitorOf }: People, limit: (call: Call, known: boolean) => Promise<void>, siteObjects?: readonly string[]): Routes {
  const { pool } = uploads;
  const asked = async (request: Request): Promise<{ slug: string; maintainer: boolean }> => {
    const slug = objectIn(new URL(request.url).searchParams.get('id'));
    const visitor = await visitorOf(request);
    return { slug, maintainer: !!visitor && atLeast(visitor.role, 'maintainer') };
  };
  return {
    '/api/objects': {
      GET: async () => json(200, { objects: await keptGallery(uploads) }),
    },
    '/api/object': {
      GET: async ({ request }) => {
        const { slug, maintainer } = await asked(request);
        return json(200, await galleryObject(uploads, slug, maintainer));
      },
    },
    [LICENCE_ADDRESS]: {
      GET: async ({ request }) => {
        const { slug, maintainer } = await asked(request);
        const text = await anonymousLicence(uploads, slug, maintainer);
        return new Response(text as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
      },
    },
    '/api/report': {
      POST: async (call) => {
        const report = readReport(call.body);
        const visitor = await visitorOf(call.request);
        await limit(call, !!visitor);
        await addReport(pool, report, visitor?.id);
        return json(201, {});
      },
    },
    '/api/hidden': {
      GET: async () => json(200, { objects: await hiddenObjects(pool) }),
    },
    '/api/reports': {
      GET: async ({ request }) => {
        maintainerOrRefuse(await personOf(request));
        return json(200, { objects: await reportedObjects(pool, siteObjects) });
      },
      POST: async ({ request, body }) => {
        const { id } = maintainerOrRefuse(await personOf(request));
        const { action, newest } = body;
        if (!isAction(action) || typeof newest !== 'number' || !Number.isSafeInteger(newest) || newest < 0) throw new Refusal(400, 'request');
        await act(pool, id, objectIn(body.object), action, newest);
        return json(200, {});
      },
    },
    '/api/block': {
      POST: async ({ request, body }) => {
        const { id } = maintainerOrRefuse(await personOf(request));
        if (typeof body.blocked !== 'boolean') throw new Refusal(400, 'request');
        await blockAuthor(pool, id, idIn(body.account), body.blocked);
        return json(200, {});
      },
    },
  };
}
