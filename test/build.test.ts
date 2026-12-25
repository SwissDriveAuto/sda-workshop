import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'vite';
import { en } from '../src/i18n/en.ts';
import { NEEDS_PAGE } from '../src/addresses.ts';
import { PAGES, pagesOf } from '../src/page.ts';

/** Every page, as its file in the built site. */
const GALLERY_PAGE = '/objects/index.html';
const OBJECT_PAGE = '/objects/park-bench/index.html';
const OFF = { accounts: false, uploads: false };
const ADDRESSES = [...pagesOf(OFF), NEEDS_PAGE, GALLERY_PAGE, OBJECT_PAGE];

const root = path.join(import.meta.dirname, '..');
let out = '';
const pages = new Map<string, string>();
let files: string[] = [];

before(async () => {
  // the build must not ask GitHub for the issues: they come from a file
  process.env.WORKSHOP_ISSUES = 'test/fixtures/issues.json';
  // as it is by default, also when the .env of this computer switches them on
  process.env.ACCOUNTS = 'off';
  process.env.UPLOADS = 'off';
  process.env.SITE_LOGO_URL = process.env.SITE_BACKGROUND_URL = '';
  out = await mkdtemp(path.join(tmpdir(), 'workshop-build-'));
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  for (const address of ADDRESSES) pages.set(address, await readFile(path.join(out, address), 'utf8'));
  files = await readdir(out, { recursive: true });
});

after(async () => {
  await rm(out, { recursive: true, force: true });
});

/** The scripts that a page loads by itself, with all that they import at once, by the name of the file. */
async function scriptsOf(address: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const open = [...(pages.get(address) ?? '').matchAll(/\s(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((match) => match[1] ?? '');
  while (open.length) {
    const file = open.pop()!;
    if (found.has(file)) continue;
    const content = await readFile(path.join(out, file), 'utf8');
    found.set(file, content);
    for (const match of content.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) open.push(`assets/${match[1]}`);
  }
  return found;
}

/** An address of an own file: from the root of the site, or a part of the page. */
const own = (address: string): boolean => /^(\/(?!\/)|#)/.test(address);

test('the built pages have their texts', () => {
  for (const address of pagesOf(OFF)) assert.ok(pages.get(address)?.includes(`<title>${en[PAGES[address]!.title]}</title>`), address);
  assert.ok(pages.get('/index.html')?.includes(en.intro));
  assert.ok(pages.get('/make-an-object.html')?.includes(en.wishIntro));
  assert.ok(pages.get(GALLERY_PAGE)?.includes(`<title>${en.galleryTitle}</title>`));
  assert.ok(pages.get(OBJECT_PAGE)?.includes('<title>Park bench: 3D object</title>'));
  // the frames of the pages with objects are not pages themselves
  assert.deepEqual(files.filter((name) => name.endsWith('.html')).map((name) => `/${name}`).sort(), ADDRESSES.toSorted());
  for (const html of pages.values()) assert.doesNotMatch(html, /%title%|<!--page-->/);
});

test('the page "Needs work" lists the issues of the file, and words of a stranger stay text', () => {
  const html = pages.get(NEEDS_PAGE) ?? '';
  assert.match(html, /<title>Needs work<\/title>/);
  assert.match(html, /<h2><bdi>Stone trough<\/bdi><\/h2>/);
  // Vite and the frames have places of their own, which a title must not reach
  assert.ok(html.includes('__VITE_ASSET__abc__ &lt;script&gt;'));
  assert.doesNotMatch(html, /<img|<script>/);
  // the fixture has one issue without the label "shown"
  assert.doesNotMatch(html, /not looked at yet<\/bdi>|issues\/104/);
  for (const from of ['/index.html', '/make-an-object.html', GALLERY_PAGE]) assert.ok(pages.get(from)?.includes(`href="${NEEDS_PAGE}"`), from);
  assert.ok(pages.get(OBJECT_PAGE)?.includes('template=needs-work.yml&amp;what=park-bench'));
});

test('the accounts are off: no page, no link and no word of them', async () => {
  for (const name of ['account.html', 'my-objects.html', 'review.html', 'reports.html', 'shared-object.html']) assert.ok(!files.includes(name), name);
  for (const [address, html] of pages) assert.doesNotMatch(html, /account\.html|my-objects|send-on|review\.html|reports\.html|report-form|data-reports/, address);
});

test('the uploads are off: the pages and llms.txt say that one sends an object on GitHub', async () => {
  assert.ok(pages.get('/index.html')?.includes(en.state) && pages.get('/index.html')?.includes(en.waysIntro));
  assert.ok(pages.get('/make-an-object.html')?.includes(en.makeState));
  for (const address of ['/index.html', '/make-an-object.html']) assert.ok(pages.get(address)?.includes(en.sendLink), address);
  assert.ok((await readFile(path.join(out, 'llms.txt'), 'utf8')).includes(en.llmsSendOff));
});

test('no game can be connected: no page and no word of it', () => {
  assert.ok(!files.includes('connect.html'));
  for (const [address, html] of pages) assert.ok(!html.includes(en.gamesTitle), address);
});

test('the start page has no script', () => {
  assert.doesNotMatch(pages.get('/index.html') ?? '', /<script\b/i);
});

test('every own link of the pages and of llms.txt leads to a file or a part of the page', async () => {
  const text = await readFile(path.join(out, 'llms.txt'), 'utf8');
  assert.match(text, /^# .+\n\n> .+\n/);
  const links = [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1] ?? '');
  assert.ok(links.includes('/object-guide.md') && links.includes('/make-an-object.html'));
  for (const html of pages.values()) {
    const here = [...html.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1] ?? '');
    for (const part of here.filter((link) => link.startsWith('#'))) assert.ok(html.includes(` id="${part.slice(1)}"`), part);
    links.push(...here);
  }
  for (const link of links.filter((address) => address.startsWith('/'))) assert.ok(files.includes(link.slice(1) + (link.endsWith('/') ? 'index.html' : '')), link);
});

const ENGINE = /WebGL|BufferGeometry|REVISION/;

test('three.js is in one file, which only the page of an object loads, later', async () => {
  const preview = files.filter((name) => /preview-.*\.js$/.test(name));
  assert.equal(preview.length, 1);
  for (const file of files.filter((name) => name.endsWith('.js') && !preview.includes(name))) {
    const content = await readFile(path.join(out, file), 'utf8');
    assert.ok(content.length < 60_000, `${file} has ${content.length} characters`);
    assert.doesNotMatch(content, ENGINE, file);
  }
  assert.match(await readFile(path.join(out, preview[0]!), 'utf8'), ENGINE);
  for (const address of ADDRESSES) assert.ok(!(await scriptsOf(address)).has(preview[0]!), address);
  const name = path.basename(preview[0]!);
  assert.ok([...(await scriptsOf(OBJECT_PAGE)).values()].some((content) => content.includes(name)));
  const gallery = await scriptsOf(GALLERY_PAGE);
  assert.ok(gallery.size);
  for (const content of gallery.values()) assert.ok(!content.includes(name));
  assert.ok([...gallery.values()].join('').length < 5000);
});

test('three.js is the one of the engine', async () => {
  const [own, engine] = await Promise.all(['package.json', 'upstream/package.json'].map(async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'))));
  assert.equal(own.dependencies.three, engine.dependencies.three);
  assert.equal(own.devDependencies['@types/three'], engine.devDependencies['@types/three']);
});

test('the check of a zip runs in a worker, and the licences of the code of others are there', async () => {
  assert.ok(files.some((name) => /check-worker.*\.js$/.test(name)));
  const licences = await readFile(path.join(out, 'licences.txt'), 'utf8');
  assert.equal(licences.match(/Copyright (\(c\)|©)/g)?.length, 3);
});

for (const address of ADDRESSES) test(`${address} has no inline script or style`, () => {
  const html = pages.get(address) ?? '';
  for (const [, attributes = '', content = ''] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(attributes, /\ssrc="/);
    assert.equal(content.trim(), '');
  }
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  for (const tag of tags) assert.doesNotMatch(tag, /\s(on[a-z]+|style)\s*=|javascript:/i);
  assert.doesNotMatch(html, /<style\b/i);
});

for (const address of ADDRESSES) test(`${address} loads nothing from a foreign address`, () => {
  const html = pages.get(address) ?? '';
  // links that a person follows (<a href>) are not loaded
  const loading = (html.match(/<(?!a\s)[a-z][^>]*>/gi) ?? []).flatMap((tag) =>
    [...tag.matchAll(/\s(?:src|srcset|href|poster|data|action)="([^"]*)"/gi)].map((match) => match[1] ?? ''),
  );
  assert.ok(loading.length > 0);
  for (const address of loading) assert.ok(own(address), `foreign address: ${address}`);
  assert.doesNotMatch(html, /http-equiv="refresh"/i);
});

test('the files of the pages name no foreign address', async () => {
  for (const file of files.filter((name) => /\.(css|svg|js)$/.test(name))) {
    const content = await readFile(path.join(out, file), 'utf8');
    // the xml namespaces of svg and xhtml are names, not addresses that are loaded
    assert.doesNotMatch(content.replaceAll(/http:\/\/www\.w3\.org\/(2000\/svg|1999\/xhtml)/g, ''), /https?:\/\/[\w[]|["'(]\/\/|@import/i, file);
  }
});
