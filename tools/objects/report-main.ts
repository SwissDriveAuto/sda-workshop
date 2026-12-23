/** Runs report.ts in GitHub Actions: the event from GITHUB_EVENT_PATH, the API with GITHUB_TOKEN. */
import { readFile } from 'node:fs/promises';
import { report, type Api } from './report.ts';

const { GITHUB_API_URL = 'https://api.github.com', GITHUB_EVENT_PATH, GITHUB_TOKEN } = process.env;
if (!GITHUB_EVENT_PATH || !GITHUB_TOKEN) throw new Error('GITHUB_EVENT_PATH and GITHUB_TOKEN are needed');

async function request(method: string, address: string, body?: unknown): Promise<Response> {
  const response = await fetch(`${GITHUB_API_URL}${address}`, {
    method,
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${address.split('?')[0]}`);
  return response;
}

const api: Api = {
  json: async (method, address, body) => (await request(method, address, body)).json(),
  bytes: async (address, limit) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    // fetch drops the token when the download leads to another server
    for await (const chunk of (await request('GET', address)).body!) {
      total += chunk.byteLength;
      if (total > limit) throw new Error('the download is too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  },
};

console.log(await report(api, JSON.parse(await readFile(GITHUB_EVENT_PATH, 'utf8'))));
