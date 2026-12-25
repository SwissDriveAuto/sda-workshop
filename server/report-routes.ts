/** The addresses of the reports: one for everybody, the list of what is hidden, and those of the maintainers. */
import type { Pool } from 'pg';
import { json, Refusal, type Call, type Routes } from './http.ts';
import type { Profile } from './profiles.ts';
import { act, addReport, blockAuthor, hiddenObjects, isAction, maintainerOrRefuse, objectIn, readReport, reportedObjects } from './reports.ts';
import { idIn } from './upload-routes.ts';

interface People {
  /** Who asks, or a refusal. */
  personOf(request: Request): Promise<Profile>;
  /** The same, undefined for a visitor without an account. */
  visitorOf(request: Request): Promise<Profile | undefined>;
}
/** `limit`: counts a report of this network, or ends the answer. */
export function reportRoutes(pool: Pool, { personOf, visitorOf }: People, limit: (call: Call) => Promise<void>): Routes {
  return {
    '/api/report': {
      POST: async (call) => {
        const report = readReport(call.body);
        await limit(call);
        await addReport(pool, report, (await visitorOf(call.request))?.id);
        return json(201, {});
      },
    },
    '/api/hidden': {
      GET: async () => json(200, { objects: await hiddenObjects(pool) }),
    },
    '/api/reports': {
      GET: async ({ request }) => json(200, { objects: await reportedObjects(pool, maintainerOrRefuse(await personOf(request))) }),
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
