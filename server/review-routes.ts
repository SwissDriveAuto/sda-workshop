/** The addresses of the review: sending a draft to it, and deciding. */
import { json, Refusal, type Call, type Routes } from './http.ts';
import { atLeast, type Profile } from './profiles.ts';
import { blockedAccounts } from './reports.ts';
import { decide, isDecision, moderatorOrRefuse, readReason, reviewOf, submit, takeBack, waitingReviews, type Decided, type Decision } from './reviews.ts';
import { idIn, isVersion } from './upload-routes.ts';
import type { Uploads } from './uploads.ts';

/** `personOf`: who asks, or a refusal. `tell`: writes to the author after the answer. */
export function reviewRoutes(uploads: Uploads, personOf: (request: Request) => Promise<Profile>, tell: (call: Call, decided: Decided, decision: Decision, reason: string) => void): Routes {
  return {
    '/api/draft/review': {
      POST: async ({ request, body }) => {
        const { id } = await personOf(request);
        if (!isVersion(body.version)) throw new Refusal(400, 'request');
        await submit(uploads, id, idIn(body.id), body.version);
        return json(200, {});
      },
      DELETE: async ({ request, body }) => {
        await takeBack(uploads, (await personOf(request)).id, idIn(body.id));
        return json(200, {});
      },
    },
    '/api/reviews': {
      GET: async ({ request }) => {
        const moderator = moderatorOrRefuse(await personOf(request));
        return json(200, { waiting: await waitingReviews(uploads.pool, moderator), ...(atLeast(moderator.role, 'maintainer') ? { blocked: await blockedAccounts(uploads.pool) } : {}) });
      },
    },
    '/api/review': {
      GET: async ({ request }) => json(200, await reviewOf(uploads, moderatorOrRefuse(await personOf(request)), idIn(new URL(request.url).searchParams.get('id')))),
      POST: async (call) => {
        const { id } = moderatorOrRefuse(await personOf(call.request));
        const { body } = call;
        if (!isDecision(body.decision) || typeof body.hash !== 'string') throw new Refusal(400, 'request');
        const reason = body.decision === 'approved' ? '' : readReason(body.reason);
        if (reason === undefined) throw new Refusal(400, 'review-text');
        const decided = await decide(uploads, id, idIn(body.id), body.hash, body.decision, reason);
        tell(call, decided, body.decision, reason);
        return json(200, {});
      },
    },
  };
}
