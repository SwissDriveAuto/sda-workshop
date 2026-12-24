/** The server part behind the web server of Node: for `npm run dev`, `npm run preview` and the function of the hosting. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type { App } from './app.ts';

export type NodeHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

/** `after` keeps the server awake for work that goes on after the answer; a server that runs all the time needs none. */
export const nodeHandler = (app: App, after: (work: Promise<void>) => void = () => undefined): NodeHandler => async (request, response) => {
  const headers = new Headers();
  for (let i = 0; i < request.rawHeaders.length; i += 2) if (!request.rawHeaders[i]!.startsWith(':')) headers.append(request.rawHeaders[i]!, request.rawHeaders[i + 1]!);
  const method = request.method ?? 'GET';
  const body = method === 'GET' || method === 'HEAD' ? undefined : (Readable.toWeb(request) as unknown as BodyInit);
  let answer: Response;
  try {
    // only the path counts: the settings name the site, not this header
    const url = new URL(request.url ?? '/', 'http://localhost');
    answer = await app(new Request(url, { method, headers, ...(body ? { body, duplex: 'half' } : {}) }), { connection: request.socket?.remoteAddress, after });
  } catch {
    // an address or a method that is none
    answer = new Response(null, { status: 400 });
  }
  response.statusCode = answer.status;
  for (const [name, value] of answer.headers) if (name !== 'set-cookie') response.setHeader(name, value);
  const cookies = answer.headers.getSetCookie();
  if (cookies.length) response.setHeader('set-cookie', cookies);
  response.end(new Uint8Array(await answer.arrayBuffer()));
};
