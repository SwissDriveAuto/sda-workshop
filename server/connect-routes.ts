/** The addresses of the connection with a game: for the page of the yes, for the page of the account, and for the server of the game. */
import { allow, connectionsOf, disconnect, endKey, exchange, gameOf, RANDOM, readerOf } from './connections.ts';
import { gameRefusal, json, Refusal, waitFor, type Call, type Fields, type Routes } from './http.ts';
import { keyed } from './keyed.ts';
import { count, type Count, type Rule } from './limits.ts';
import { ownObjects, ownObjectsAnswer } from './own-objects.ts';
import type { Profile } from './profiles.ts';
import type { Game } from './settings.ts';
import { idIn } from './upload-routes.ts';
import type { Uploads } from './uploads.ts';

const TOKEN = '/api/connect/token';
const REVOKE = '/api/connect/revoke';
const OBJECTS = '/api/connect/objects';
/** Asked by the server of a game: no cookie counts here, a body is a form, and a refusal is `{ error }`. */
export const FOR_GAMES: ReadonlySet<string> = new Set([TOKEN, REVOKE, OBJECTS]);

/** The longest `state` that comes back. */
const LONGEST_STATE = 512;

export interface ConnectSite {
  /** The address of the site. */
  origin: string;
  games: readonly Game[];
  /** Who is signed in, with the own address, which only this person sees. */
  personOf(request: Request): Promise<{ email: string; profile: Profile } | undefined>;
  /** The counters of the networks of a request. */
  networks(what: 'games' | 'secrets' | 'keys', call: Call, rules: readonly Rule[]): Count[];
}

export function connectRoutes(uploads: Uploads, { origin, games, personOf, networks }: ConnectSite): Routes {
  const { pool, secret, rules } = uploads;

  /** What the game asks for. Anything that is not right stays on the page: nobody is sent to an address that is not known. */
  function readRequest(asked: Fields): { game: Game; challenge: string; back(answer: Record<string, string>): string } {
    const game = games.find((each) => each.enabled && each.id === asked.client_id && each.redirect === asked.redirect_uri);
    const { state, code_challenge: challenge } = asked;
    const goodState = state === undefined || (typeof state === 'string' && state.length <= LONGEST_STATE);
    if (!game || !goodState || asked.response_type !== 'code' || asked.code_challenge_method !== 'S256' || typeof challenge !== 'string' || !RANDOM.test(challenge)) throw new Refusal(400, 'connect');
    const back = (answer: Record<string, string>): string => {
      const url = new URL(game.redirect);
      for (const [name, value] of Object.entries({ ...answer, ...(state === undefined ? {} : { state }) })) url.searchParams.append(name, value);
      return url.href;
    };
    return { game, challenge, back };
  }
  async function signedIn(request: Request): Promise<Profile> {
    const person = await personOf(request);
    if (!person) throw new Refusal(401, 'signed-out');
    return person.profile;
  }

  async function limit(counts: readonly Count[]): Promise<void> {
    const wait = await count(pool, counts);
    if (wait) throw gameRefusal(429, 'temporarily_unavailable', { 'retry-after': String(wait) });
  }
  /** The game that asks, by its id and its secret in the header. */
  async function gameOrRefuse(call: Call): Promise<Game> {
    await limit(networks('games', call, rules.gamesPerNetwork));
    const basic = /^Basic ([\w+/]+=*)$/i.exec(call.request.headers.get('authorization') ?? '')?.[1];
    const [, id = '', given = ''] = /^([^:]*):(.*)$/s.exec(Buffer.from(basic ?? '', 'base64').toString()) ?? [];
    const game = gameOf(games, id, given);
    if (game) return game;
    await limit(networks('secrets', call, rules.wrongSecretsPerNetwork));
    throw gameRefusal(401, 'invalid_client', { 'www-authenticate': 'Basic realm="workshop"' });
  }
  const field = (body: Fields, name: string): string => {
    const value = body[name];
    if (typeof value !== 'string' || !value) throw gameRefusal(400, 'invalid_request');
    return value;
  };

  return {
    '/api/connect': {
      GET: async ({ request }) => {
        const { searchParams } = new URL(request.url);
        // a field that is there twice could be read in two ways
        if (new Set(searchParams.keys()).size !== searchParams.size) throw new Refusal(400, 'connect');
        const { game, back } = readRequest(Object.fromEntries(searchParams));
        const person = await personOf(request);
        return json(200, { game: game.name, cancel: back({ error: 'access_denied' }), person: person ? { id: person.profile.id, name: person.profile.name ?? person.email } : null });
      },
      POST: async ({ request, body }) => {
        const { game, challenge, back } = readRequest(body);
        const profile = await signedIn(request);
        // somebody else signed in since the page was opened: it must show the new account first
        if (body.person !== profile.id) throw new Refusal(401, 'signed-out');
        const wait = await count(pool, [{ key: keyed(secret, 'limit', `connects ${profile.id}`), rules: rules.connectsPerPerson }]);
        if (wait) throw waitFor(wait);
        return json(200, { address: back({ code: await allow(uploads, profile.id, game, challenge) }) });
      },
    },
    '/api/connections': {
      GET: async ({ request }) => json(200, { connections: await connectionsOf(pool, games, (await signedIn(request)).id) }),
      DELETE: async ({ request, body }) => {
        await disconnect(pool, (await signedIn(request)).id, idIn(body.id));
        return json(200, {});
      },
    },
    [TOKEN]: {
      POST: async (call) => {
        const game = await gameOrRefuse(call);
        if (field(call.body, 'grant_type') !== 'authorization_code') throw gameRefusal(400, 'unsupported_grant_type');
        const made = await exchange(uploads, game, { code: field(call.body, 'code'), verifier: field(call.body, 'code_verifier'), redirect: field(call.body, 'redirect_uri') });
        if (!made) throw gameRefusal(400, 'invalid_grant');
        return json(200, { access_token: made.key, token_type: 'Bearer', scope: 'objects:read', connection: made.connection });
      },
    },
    [REVOKE]: {
      POST: async (call) => {
        const game = await gameOrRefuse(call);
        // the same answer for a key that is over, or that is none (RFC 7009)
        await endKey(uploads, game, field(call.body, 'token'));
        return json(200, {});
      },
    },
    [OBJECTS]: {
      GET: async (call) => {
        const { headers } = call.request;
        const reader = await readerOf(uploads, games, /^Bearer (\S+)$/i.exec(headers.get('authorization') ?? '')?.[1] ?? '');
        if (!reader) {
          await limit(networks('keys', call, rules.gamesPerNetwork));
          throw gameRefusal(401, 'invalid_token', { 'www-authenticate': 'Bearer error="invalid_token"' });
        }
        await limit([{ key: keyed(secret, 'limit', `reads ${reader.connection}`), rules: rules.readsPerConnection }]);
        const own = await ownObjects(uploads, reader.profile);
        const known = headers.get('if-none-match')?.split(',').map((tag) => tag.trim().replace(/^(?!W\/)/, 'W/'));
        if (known?.includes(own.etag)) return new Response(null, { status: 304, headers: { etag: own.etag, 'cache-control': 'private, no-store' } });
        return json(200, await ownObjectsAnswer(uploads, own, origin), { etag: own.etag });
      },
    },
  };
}
