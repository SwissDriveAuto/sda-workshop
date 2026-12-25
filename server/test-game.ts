/** For the tests: the server of a made-up game that connects people with the workshop, as docs/connect-a-game.md says. */
import { createHash, randomBytes } from 'node:crypto';
import type { Game } from './settings.ts';

const SECRET = 'a-made-up-secret-of-the-test-game';
export const GAME: Game = { id: 'test-game', name: 'Test Game', redirect: 'https://game.example.test/workshop/back?from=workshop', secretHash: createHash('sha256').update(SECRET).digest('hex'), enabled: true };

const text = (): string => randomBytes(32).toString('base64url');

/** What the game keeps for one player between the start and the way back. */
export interface Started {
  state: string;
  verifier: string;
  /** Where the game sends the player. */
  address: string;
}

export function testGame(site: string, fetch: (request: Request) => Promise<Response>, { id, redirect }: Game = GAME, secret = SECRET) {
  const post = (path: string, fields: Record<string, string>): Promise<Response> =>
    fetch(new Request(`${site}${path}`, { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }));
  return {
    start(state = text()): Started {
      const verifier = text();
      const asked = { response_type: 'code', client_id: id, redirect_uri: redirect, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
      return { state, verifier, address: `${site}/connect?${new URLSearchParams(asked)}` };
    },
    /** The player is back at `address`: changes the code into a key. */
    async back(address: string, { state, verifier }: Started, more: Record<string, string> = {}): Promise<Response> {
      const { searchParams } = new URL(address);
      if (searchParams.get('state') !== state) throw new Error('not the player who started');
      return post('/api/connect/token', { grant_type: 'authorization_code', code: searchParams.get('code') ?? '', code_verifier: verifier, redirect_uri: redirect, ...more });
    },
    objects: (key: string, etag?: string): Promise<Response> => fetch(new Request(`${site}/api/connect/objects`, { headers: { authorization: `Bearer ${key}`, ...(etag ? { 'if-none-match': etag } : {}) } })),
    revoke: (key: string): Promise<Response> => post('/api/connect/revoke', { token: key }),
    post,
  };
}
