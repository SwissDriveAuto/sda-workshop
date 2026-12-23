import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'vite';
import { en } from '../src/i18n/en.ts';
import { PAGES } from '../src/page.ts';

const root = path.join(import.meta.dirname, '..');
let out = '';
const pages = new Map<string, string>();
let files: string[] = [];

before(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'ymyr-build-'));
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  for (const address of Object.keys(PAGES)) pages.set(address, await readFile(path.join(out, address), 'utf8'));
  files = await readdir(out, { recursive: true });
});

after(async () => {
  await rm(out, { recursive: true, force: true });
});

/** An address of an own file: from the root of the site, or a part of the page. */
const own = (address: string): boolean => /^(\/(?!\/)|#)/.test(address);

test('the built pages have their texts', () => {
  for (const [address, { title }] of Object.entries(PAGES)) assert.ok(pages.get(address)?.includes(`<title>${en[title]}</title>`), address);
  assert.ok(pages.get('/index.html')?.includes(en.intro));
  assert.ok(pages.get('/make-an-object.html')?.includes(en.wishIntro));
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
  for (const link of links.filter((address) => address.startsWith('/'))) assert.ok(files.includes(link === '/' ? 'index.html' : link.slice(1)), link);
});

test('the check is a file of its own, without the engine', async () => {
  const worker = files.find((name) => /check-worker.*\.js$/.test(name));
  assert.ok(worker);
  for (const file of files.filter((name) => name.endsWith('.js'))) {
    const content = await readFile(path.join(out, file), 'utf8');
    assert.ok(content.length < 60_000, `${file} has ${content.length} characters`);
    assert.doesNotMatch(content, /WebGL|BufferGeometry|REVISION/, file);
  }
  const licences = await readFile(path.join(out, 'licences.txt'), 'utf8');
  assert.equal(licences.match(/Copyright \(c\)/g)?.length, 2);
});

for (const address of Object.keys(PAGES)) test(`${address} has no inline script or style`, () => {
  const html = pages.get(address) ?? '';
  for (const [, attributes = '', content = ''] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(attributes, /\ssrc="/);
    assert.equal(content.trim(), '');
  }
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  for (const tag of tags) assert.doesNotMatch(tag, /\s(on[a-z]+|style)\s*=|javascript:/i);
  assert.doesNotMatch(html, /<style\b/i);
});

for (const address of Object.keys(PAGES)) test(`${address} loads nothing from a foreign address`, () => {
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
    // the xml namespace of an svg is a name, not an address that is loaded
    assert.doesNotMatch(content.replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\/[\w[]|["'(]\/\/|@import/i, file);
  }
});
