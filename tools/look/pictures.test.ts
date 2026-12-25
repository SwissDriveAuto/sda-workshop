import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { readPictures } from './pictures.ts';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>';
/** By path: status, content type and content. `/slow` never ends. */
const ANSWERS: Record<string, [number, string, string | Buffer]> = {
  '/logo.svg': [200, 'image/svg+xml; charset=utf-8', SVG],
  '/back.webp': [200, 'image/webp', 'a picture'],
  '/gone.svg': [404, 'image/svg+xml', SVG],
  '/page.svg': [200, 'text/html', SVG],
  '/empty.svg': [200, 'image/svg+xml', ''],
  '/large.svg': [200, 'image/svg+xml', Buffer.alloc(100 * 1024 + 1)],
  '/large.webp': [200, 'image/webp', Buffer.alloc(1024 * 1024 + 1)],
};
let server: Server;
let at = '';
before(async () => {
  server = createServer(({ url = '' }, response) => {
    if (url === '/moved.svg') return void response.writeHead(302, { location: '/logo.svg' }).end();
    if (url === '/slow.svg') return void response.writeHead(200, { 'content-type': 'image/svg+xml' }).write('<svg');
    const [status, type, content] = ANSWERS[url]!;
    response.writeHead(status, { 'content-type': type }).end(content);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const read = async (env: NodeJS.ProcessEnv, timeoutMs?: number) => {
  const warnings: string[] = [];
  return { ...(await readPictures(env, (line) => warnings.push(line), timeoutMs)), warnings };
};

test('a good file gets a name of the site with a hash of its content', async () => {
  const { logo, background, warnings } = await read({ SITE_LOGO_URL: `${at}/logo.svg`, SITE_BACKGROUND_URL: ` ${at}/back.webp ` });
  assert.match(logo!.fileName, /^assets\/site-logo-[0-9a-f]{10}\.svg$/);
  assert.equal(Buffer.from(logo!.content).toString(), SVG);
  assert.match(background!.fileName, /^assets\/site-background-[0-9a-f]{10}\.webp$/);
  assert.deepEqual(warnings, []);
});

test('without a setting there is no picture and no word about it', async () => {
  assert.deepEqual(await read({ SITE_LOGO_URL: ' ' }), { warnings: [] });
});

test('a file that cannot be used is left out, with one line that says why', async () => {
  const refused = async (env: NodeJS.ProcessEnv, why: RegExp, timeoutMs?: number): Promise<void> => {
    const { warnings, ...pictures } = await read(env, timeoutMs);
    assert.deepEqual(pictures, {});
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, why);
    assert.match(warnings[0]!, new RegExp(`^${Object.keys(env)[0]} is not used[^\\n]*$`));
  };
  await refused({ SITE_LOGO_URL: `${at}/gone.svg` }, /the answer was 404/);
  await refused({ SITE_LOGO_URL: `${at}/moved.svg` }, /the answer was 302/);
  await refused({ SITE_LOGO_URL: `${at}/page.svg` }, /its type is none of image\/svg\+xml/);
  // a picture, but not of a type for this place
  await refused({ SITE_BACKGROUND_URL: `${at}/logo.svg` }, /its type is none of image\/avif/);
  await refused({ SITE_LOGO_URL: `${at}/empty.svg` }, /the file is empty/);
  await refused({ SITE_LOGO_URL: `${at}/large.svg` }, /larger than 100 kB/);
  await refused({ SITE_BACKGROUND_URL: `${at}/large.webp` }, /larger than 1 MB/);
  await refused({ SITE_LOGO_URL: `${at}/slow.svg` }, /took too long/, 200);
  for (const address of ['logo.svg', 'http://pictures.example.test/logo.svg', 'file:///logo.svg', 'data:image/svg+xml,x']) await refused({ SITE_LOGO_URL: address }, /not an address with https/);
});
