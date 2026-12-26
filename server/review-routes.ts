/** The addresses of the review: sending a draft to it, and deciding. */
import { json, Refusal, type Call, type Routes } from './http.ts';
import { atLeast, type Profile } from './profiles.ts';
import { blockedAccounts } from './reports.ts';
import { decide, isDecision, moderatorOrRefuse, readReason, reviewOf, setReviewMails, submit, takeBack, waitingReviews, wantsReviewMails, type Decided, type Decision } from './reviews.ts';
import { idIn, isVersion } from './upload-routes.ts';
import type { Uploads } from './uploads.ts';

/** `personOf`: who asks, or a refusal. `tell`: writes to the author after the answer. `submitted`: writes to the moderators, in the same way. */
export function reviewRoutes(uploads: Uploads, personOf: (request: Request) => Promise<Profile>, tell: (call: Call, decided: Decided, decision: Decision, reason: string) => void, submitted: (call: Call, profileId: string) => void): Routes {
  return {
    '/api/draft/review': {
      POST: async (call) => {
        const { body } = call;
        const { id } = await personOf(call.request);
        if (!isVersion(body.version)) throw new Refusal(400, 'request');
        await submit(uploads, id, idIn(body.id), body.version);
        submitted(call, id);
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
    '/api/reviews/mails': {
      GET: async ({ request }) => json(200, { on: await wantsReviewMails(uploads.pool, moderatorOrRefuse(await personOf(request))) }),
      PUT: async ({ request, body: { on } }) => {
        const moderator = moderatorOrRefuse(await personOf(request));
        if (typeof on !== 'boolean') throw new Refusal(400, 'request');
        await setReviewMails(uploads.pool, moderator, on);
        return json(200, { on });
      },
    },
    '/api/review': {
      GET: async ({ request }) => json(200, await reviewOf(uploads, moderatorOrRefuse(await personOf(request)), idIn(new URL(request.url).searchParams.get('id')))),
      POST: async (call) => {
        const { id } = moderatorOrRefuse(await personOf(call.request));
        const { body } = call;
        if (!isDecision(body.decision) || typeof body.hash !== 'string' || !/^[0-9a-f]{64}$/.test(body.hash)) throw new Refusal(400, 'request');
        const reason = body.decision === 'approved' ? '' : readReason(body.reason);
        if (reason === undefined) throw new Refusal(400, 'review-text');
        const decided = await decide(uploads, id, idIn(body.id), body.hash, body.decision, reason);
        tell(call, decided, body.decision, reason);
        return json(200, {});
      },
    },
  };
}
