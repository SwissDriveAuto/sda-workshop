/** Answers of the server part, and what a route gets. */
import type { Surroundings } from './app.ts';

/** What a page gets when something is not right: a word that it has a text for. */
export type Problem =
  | 'not-found' | 'method' | 'origin' | 'request' | 'server' | 'wait'
  | 'email' | 'mails' | 'code' | 'signed-out' | 'fresh' | `name-${string}`
  /** An upload: today there were too many of all; too many drafts; no space left, for the person or for all together; not there yet; checked at this moment. */
  | 'uploads' | 'drafts' | 'space' | 'full' | 'no-file' | 'busy'
  /**
   * A review: not the newest version; this one was there already; another one waits; an approved object keeps its id;
   * another object has it; somebody decided already; an own object; no text for the author, or a long one. And an
   * approved version cannot be deleted.
   */
  | 'newer' | 'reviewed' | 'in-review' | 'object-id' | 'object-id-taken' | 'decided' | 'own' | 'review-text' | 'approved'
  /** A link to a game: the object has no place yet. */
  | 'no-place'
  /** The request of a game to be connected is not one that the workshop knows. */
  | 'connect'
  /** A report without a good reason or with a long text; today there were too many without an account; a maintainer cannot be blocked from the page. */
  | 'report' | 'reports' | 'maintainer';

export const json = (status: number, body: object, headers?: HeadersInit): Response => {
  const answer = new Headers(headers);
  answer.set('content-type', 'application/json; charset=utf-8');
  answer.set('cache-control', 'private, no-store');
  answer.set('x-content-type-options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers: answer });
};
export const refuse = (status: number, problem: Problem, headers?: HeadersInit): Response => json(status, { problem }, headers);

export type Fields = Record<string, unknown>;
export interface Call {
  request: Request;
  around: Surroundings;
  body: Fields;
}
export type Routes = Record<string, Record<string, (call: Call) => Promise<Response>>>;

/** Ends the answer early, from any depth. */
export class Refusal extends Error {
  readonly response: Response;
  constructor(status: number, problem: Problem, headers?: HeadersInit, body: object = { problem }) {
    super(problem);
    this.response = json(status, body, headers);
  }
}
/** What the server of a game gets: the names of RFC 6749, and `invalid_token` of RFC 6750. */
export type GameError = 'invalid_request' | 'invalid_client' | 'invalid_grant' | 'unsupported_grant_type' | 'temporarily_unavailable' | 'server_error' | 'invalid_token';
export const gameRefusal = (status: number, error: GameError, headers?: HeadersInit): Refusal => new Refusal(status, 'request', headers, { error });
/** `seconds` until the next try. */
export const waitFor = (seconds: number): Refusal => new Refusal(429, 'wait', { 'retry-after': String(seconds) });
