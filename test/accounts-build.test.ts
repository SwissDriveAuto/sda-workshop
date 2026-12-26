/** The site with the accounts switched on, as the hosting gets it. No database is needed: none is asked here. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { zipSync } from 'fflate';
import { CONFIRMATION, CONFIRMATIONS } from '../server/confirmation.ts';
import { inspectZip } from '../server/inspect.ts';
import { drawPicture, isPicture } from '../server/pictures.ts';
import { storageOrigin } from '../server/storage.ts';
import { text } from '../src/html.ts';
import { t } from '../src/i18n.ts';
import { outputConfig, writeOutput } from '../tools/hosting/output.ts';

const root = path.join(import.meta.dirname, '..');
const ON = { ACCOUNTS: 'on', ACCOUNTS_SECRET: 'x'.repeat(32), SITE_ORIGIN: 'http://localhost:5173', MAIL: 'console', DATABASE_URL: 'postgresql://localhost:1/never', UPLOADS: 'on', UPLOADS_STORAGE: 'folder:.uploads', CONNECT_GAMES: JSON.stringify([{ id: 'test-game', name: 'Test Game', redirect: 'https://game.example.test/back', secretHash: 'a'.repeat(64), enabled: true }]) };
let folder = '';
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>';
const pictures = createServer((request, response) => response.writeHead(request.url === '/logo.svg' ? 200 : 404, { 'content-type': 'image/svg+xml' }).end(LOGO));

before(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'workshop-accounts-'));
  await once(pictures.listen(0, '127.0.0.1'), 'listening');
  const from = `http://127.0.0.1:${(pictures.address() as AddressInfo).port}`;
  // in a process of its own: the switch is read once, when the build starts
  await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', path.join(folder, 'site')], { cwd: root, env: { ...process.env, ...ON, WORKSHOP_ISSUES: 'none', GAME_URL: 'https://game.example.test/?map=a&b=c', SITE_LOGO_URL: `${from}/logo.svg`, SITE_BACKGROUND_URL: `${from}/gone.webp` } });
  await writeOutput(path.join(folder, 'site'), path.join(folder, 'output'));
});
after(async () => {
  pictures.close();
  await rm(folder, { recursive: true, force: true });
});

test('the page of the account is there, linked, with own files only and nothing of the server', async () => {
  const site = path.join(folder, 'output', 'static');
  assert.match(await readFile(path.join(site, 'index.html'), 'utf8'), /href="\/account\.html"/);
  const html = await readFile(path.join(site, 'account.html'), 'utf8');
  assert.match(html, /autocomplete="one-time-code"/);
  // the footer has links to GitHub, which a person follows
  assert.doesNotMatch(html.replaceAll(/<a\s[^>]*>/g, ''), /\s(on[a-z]+|style)\s*=\s*"|<style\b|https?:|%title%/i);
  for (const name of (await readdir(site, { recursive: true })).filter((file) => file.endsWith('.js'))) {
    assert.doesNotMatch(await readFile(path.join(site, name), 'utf8'), /better-auth|ACCOUNTS_SECRET|DATABASE_URL/, name);
  }
});

test('the logo is an own file of the site, a background that is gone is left out, and every page has the way back to the game', async () => {
  const site = path.join(folder, 'output', 'static');
  const [logo, ...more] = (await readdir(path.join(site, 'assets'))).filter((name) => name.startsWith('site-'));
  assert.match(logo!, /^site-logo-[0-9a-f]{10}\.svg$/);
  assert.deepEqual(more, []);
  assert.equal(await readFile(path.join(site, 'assets', logo!), 'utf8'), LOGO);
  for (const name of ['index.html', 'my-objects.html', 'needs-work.html', 'objects/index.html', 'objects/park-bench/index.html']) {
    const html = await readFile(path.join(site, name), 'utf8');
    assert.deepEqual(html.match(/<img class="logo"[^>]*>/g), [`<img class="logo" src="/assets/${logo}" alt="Swiss Drive Auto" />`], name);
    assert.ok(html.includes('href="https://game.example.test/?map=a&amp;b=c"'), name);
    assert.ok(!html.includes('127.0.0.1') && !html.includes('<svg'), name);
  }
});

test('the page of the uploads is there, linked, and shows the wording that the server takes', async () => {
  const site = path.join(folder, 'output', 'static');
  for (const from of ['index.html', 'account.html']) assert.match(await readFile(path.join(site, from), 'utf8'), /href="\/my-objects\.html"/, from);
  const html = await readFile(path.join(site, 'my-objects.html'), 'utf8');
  assert.match(html, new RegExp(`data-confirmation="${CONFIRMATION}"`));
  assert.deepEqual([...html.matchAll(/<option value="(\d+)">([^<]+)<\/option>/g)].map((match) => `${match[1]} ${match[2]}`), ['0 North', '45 North-east', '90 East', '135 South-east', '180 South', '225 South-west', '270 West', '315 North-west']);
  assert.match(html, /<div id="front-field" class="field" hidden>/);
  for (const line of CONFIRMATIONS[CONFIRMATION]!) assert.ok(html.includes(`<li>${line}</li>`), line);
  assert.doesNotMatch(html, /\s(on[a-z]+|style)\s*=\s*"|<style\b|%title%/i);
});

test('the page that connects a game is there, names no game itself, and the account lists the connected ones', async () => {
  const site = path.join(folder, 'output', 'static');
  const [connect, account] = await Promise.all(['connect.html', 'account.html'].map((name) => readFile(path.join(site, name), 'utf8')));
  assert.ok(connect!.includes(text('connectNever')) && !connect!.includes('Test Game'));
  assert.doesNotMatch(connect!, /\s(on[a-z]+|style)\s*=\s*"|<style\b|<form|%title%/i);
  assert.match(account!, /<ul id="games-list"/);
});

test('the pages and llms.txt say that one sends an object on the site, and GitHub is the second way', async () => {
  const site = path.join(folder, 'output', 'static');
  const [start, make, llms] = await Promise.all(['index.html', 'make-an-object.html', 'llms.txt'].map((name) => readFile(path.join(site, name), 'utf8')));
  assert.ok(start!.includes(text('stateOn')) && make!.includes(text('makeStateOn')) && llms!.includes(t('llmsSendOn')));
  for (const html of [start!, make!]) {
    assert.ok(html.indexOf('href="/my-objects.html"') < html.indexOf('template=new-object.yml'));
    for (const old of ['state', 'makeState', 'waysIntro', 'sendLink'] as const) assert.ok(!html.includes(text(old)), old);
  }
  assert.match(make!, /<button type="button" id="send-on"[^>]*>/);
  assert.doesNotMatch(llms!, /\{\{/);
  assert.ok(!llms!.includes(t('llmsSendOff')));
});

test('the form for a report is on the page of an object, and the gallery asks what is hidden', async () => {
  const site = path.join(folder, 'output', 'static');
  const [object, gallery, reports] = await Promise.all(['objects/park-bench/index.html', 'objects/index.html', 'reports.html'].map((name) => readFile(path.join(site, name), 'utf8')));
  assert.match(object!, /<form id="report-form" data-object="park-bench">/);
  assert.match(gallery!, /<ul id="objects" class="gallery" data-reports="">/);
  for (const html of [object!, reports!]) assert.doesNotMatch(html, /\s(on[a-z]+|style)\s*=\s*"|<style\b|%title%/i);
});

test('with a storage at another address, the pages may talk to it and to nothing else', () => {
  const rules = [{ source: '/(.*)', headers: [{ key: 'Content-Security-Policy', value: "default-src 'self'" }] }];
  const policy = (storage?: string): string => (outputConfig(rules, storage) as { routes: { headers: Record<string, string> }[] }).routes[0]!.headers['Content-Security-Policy']!;
  assert.equal(policy(), "default-src 'self'");
  const s3 = { endpoint: 'https://storage.example.test/path', region: 'x', bucket: 'drafts', accessKeyId: 'a', secretAccessKey: 'b' };
  assert.equal(policy(storageOrigin({ ...s3, forcePathStyle: true })), "default-src 'self'; connect-src 'self' https://storage.example.test; img-src 'self' https://storage.example.test");
  assert.equal(policy(storageOrigin({ ...s3, forcePathStyle: false })), "default-src 'self'; connect-src 'self' https://drafts.storage.example.test; img-src 'self' https://drafts.storage.example.test");
  assert.equal(storageOrigin({ folder: '/x' }), undefined);
});

test('the daily cleaning is in the output only when it is set', () => {
  assert.ok(!('crons' in outputConfig([])));
  assert.deepEqual((outputConfig([], undefined, true) as { crons: unknown }).crons, [{ path: '/api/clean', schedule: '30 3 * * *' }]);
});

test('the headers of the hosting are those of vercel.json, and every address under /api goes to the function', async () => {
  const vercel = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8')) as { headers: Parameters<typeof outputConfig>[0] };
  const { routes } = JSON.parse(await readFile(path.join(folder, 'output', 'config.json'), 'utf8')) as { routes: { src?: string; dest?: string; headers?: Record<string, string>; continue?: boolean }[] };
  const [headers, api, connect] = routes;
  assert.deepEqual(headers!.headers, Object.fromEntries(vercel.headers[0]!.headers.map(({ key, value }) => [key, value])));
  assert.ok(headers!.continue);
  for (const address of ['/', '/account.html', '/connect', '/api/me']) assert.match(address, new RegExp(headers!.src!));
  assert.equal(api!.dest, '/api');
  // the page of the yes: at this address, and never in a frame of another site
  assert.deepEqual(connect, { src: '^/connect$', dest: '/connect.html' });
  assert.match(headers!.headers!['Content-Security-Policy']!, /frame-ancestors 'none'/);
  assert.equal(headers!.headers!['X-Frame-Options'], 'DENY');
  for (const address of ['/api', '/api/me', '/api/sign-in/code']) assert.match(address, new RegExp(api!.src!));
  for (const address of ['/apis', '/objects/api/', '/account.html']) assert.doesNotMatch(address, new RegExp(api!.src!));
});

test('the check of a zip runs without the packages beside it', async () => {
  const bench = path.join(root, 'objects', 'park-bench');
  const zip = zipSync({ 'object.json': await readFile(path.join(bench, 'object.json')), 'model.glb': await readFile(path.join(bench, 'model.glb')) });
  const inspected = await inspectZip(zip, undefined, pathToFileURL(path.join(folder, 'output', 'functions', 'api.func', 'object-process.mjs')));
  assert.equal(inspected?.object?.files.length, 2);
  const picture = await drawPicture(inspected!.object!.files.find((file) => file.path === 'model.glb')!.bytes, undefined, pathToFileURL(path.join(folder, 'output', 'functions', 'api.func', 'picture-process.mjs')));
  assert.ok(isPicture(picture));
});

test('the function is one file that runs without the packages beside it', async () => {
  const func = path.join(folder, 'output', 'functions', 'api.func');
  assert.deepEqual((await readdir(func)).sort(), ['.vc-config.json', 'index.mjs', 'object-process.mjs', 'picture-process.mjs']);
  assert.match(await readFile(path.join(func, 'index.mjs'), 'utf8'), /startApp\(process\.env, \[[^\]]*"park-bench"/, 'it knows the objects of Git');
  assert.equal((JSON.parse(await readFile(path.join(func, '.vc-config.json'), 'utf8')) as { handler: string }).handler, 'index.mjs');
  // a server that calls the function as the hosting does
  const runner = path.join(folder, 'run.mjs');
  await writeFile(runner, `import { createServer } from 'node:http';
const { default: handler } = await import(${JSON.stringify(pathToFileURL(path.join(func, 'index.mjs')).href)});
const server = createServer(handler).listen(0, '127.0.0.1', () => console.log(server.address().port));`);
  const free = createServer().listen(0, '127.0.0.1');
  await once(free, 'listening');
  const closed = (free.address() as AddressInfo).port;
  free.close();
  const child = execFile(process.execPath, [runner], { cwd: folder, env: { ...ON, DATABASE_URL: `postgresql://localhost:${closed}/never` } });
  try {
    const [line] = (await once(child.stdout!, 'data')) as [string];
    const at = `http://127.0.0.1:${line.trim()}`;
    const ask = async (method: string, address: string, body?: string, origin = ON.SITE_ORIGIN) => {
      const answer = await fetch(at + address, { method, ...(body ? { body, headers: { 'content-type': 'application/json', origin } } : {}) });
      return [answer.status, await answer.json(), answer.headers.get('cache-control')];
    };
    assert.deepEqual(await ask('GET', '/api/nothing'), [404, { problem: 'not-found' }, 'private, no-store']);
    assert.deepEqual(await ask('GET', '/api/me'), [200, { signedIn: false }, 'private, no-store']);
    assert.deepEqual(await ask('POST', '/api/sign-in/code', '{"email":"nobody"}'), [400, { problem: 'email' }, 'private, no-store']);
    assert.deepEqual(await ask('POST', '/api/sign-in/code', '{"email":"nobody"}', 'https://other.example.test'), [403, { problem: 'origin' }, 'private, no-store']);
    // the database does not answer: an error without a word about it
    assert.deepEqual(await ask('POST', '/api/sign-in/code', '{"email":"person-1@example.test"}'), [500, { problem: 'server' }, 'private, no-store']);
  } finally {
    child.kill();
  }
});

test('switched off, the build writes nothing for the hosting', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/hosting/output.ts'], { cwd: root, env: { ...process.env, ACCOUNTS: 'off', UPLOADS: 'off' } });
  assert.equal(stdout, '');
});
