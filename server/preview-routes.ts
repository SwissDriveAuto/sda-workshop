/** The addresses of the link to a game: switching it on and off, for the author and for a moderator, and the public answer behind it. */
import { json, Refusal, type Call, type Fields, type Routes } from './http.ts';
import type { Profile } from './profiles.ts';
import { endPreview, openPreview, previewOf, startPreview, type Preview, type Subject } from './previews.ts';
import { moderatorOrRefuse } from './reviews.ts';
import { idIn, isVersion } from './upload-routes.ts';
import type { Uploads } from './uploads.ts';

const ADDRESS = '/api/preview';

/** Every page may read this answer, without cookies. No other address of the server has these headers. */
const FOR_ALL = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after' };

export interface PreviewSite {
  /** The address of the site. */
  origin: string;
  /** The address of a game that reads the links. Undefined: the page offers the link to copy only. */
  game: string | undefined;
}

/** `limit`: counts a request of a network, or refuses it. */
export function previewRoutes(uploads: Uploads, { origin, game }: PreviewSite, personOf: (request: Request) => Promise<Profile>, limit: (call: Call) => Promise<void>): Routes {
  async function subjectOf(request: Request, { object, version, review }: Fields): Promise<Subject> {
    const person = await personOf(request);
    if (review !== undefined) {
      moderatorOrRefuse(person);
      return { review: idIn(review) };
    }
    if (!isVersion(version)) throw new Refusal(400, 'request');
    return { profile: person.id, object: idIn(object), number: version };
  }
  /** The key is behind the #: a browser sends that part to nobody, so it is in no log and in no Referer. */
  const shown = (preview: Preview | undefined): Response => {
    if (!preview) return json(200, { on: false });
    const link = `${origin}${ADDRESS}#${preview.key}`;
    return json(200, { on: true, link, endsAt: preview.endsAt, ...(game ? { game: `${game}#preview=${encodeURIComponent(link)}` } : {}) });
  };
  return {
    '/api/preview-link': {
      GET: async ({ request }) => {
        const { version, ...asked } = Object.fromEntries(new URL(request.url).searchParams);
        return shown(await previewOf(uploads, await subjectOf(request, { ...asked, version: Number(version) })));
      },
      POST: async ({ request, body }) => shown(await startPreview(uploads, await subjectOf(request, body))),
      DELETE: async ({ request, body }) => {
        await endPreview(uploads, await subjectOf(request, body));
        return shown(undefined);
      },
    },
    [ADDRESS]: {
      // the question of a browser before a request with the header "Authorization"
      OPTIONS: async () => new Response(null, { status: 204, headers: { ...FOR_ALL, 'access-control-allow-methods': 'GET', 'access-control-allow-headers': 'authorization', 'access-control-max-age': '86400' } }),
      GET: async (call) => {
        try {
          await limit(call);
          const key = /^Bearer (\S+)$/i.exec(call.request.headers.get('authorization') ?? '')?.[1];
          return json(200, await openPreview(uploads, key, origin), FOR_ALL);
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          for (const [name, value] of Object.entries(FOR_ALL)) error.response.headers.set(name, value);
          return error.response;
        }
      },
    },
  };
}
