import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { build } from 'vite';
import { en } from '../src/i18n/en.ts';

const root = path.join(import.meta.dirname, '..');
let out = '';
let html = '';
let files: string[] = [];

before(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'ymyr-build-'));
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  html = await readFile(path.join(out, 'index.html'), 'utf8');
  files = await readdir(out, { recursive: true });
});

after(async () => {
  await rm(out, { recursive: true, force: true });
});

/** An address of an own file: from the root of the site, or a part of the page. */
const own = (address: string): boolean => /^(\/(?!\/)|#)/.test(address);

test('the built page has its texts', () => {
  assert.ok(html.includes(`<title>${en.title}</title>`));
  assert.ok(html.includes(en.intro));
});

test('the built page has no inline script or style', () => {
  for (const [, attributes = '', content = ''] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert.match(attributes, /\ssrc="/);
    assert.equal(content.trim(), '');
  }
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  for (const tag of tags) assert.doesNotMatch(tag, /\s(on[a-z]+|style)\s*=|javascript:/i);
  assert.doesNotMatch(html, /<style\b/i);
});

test('the built page loads nothing from a foreign address', async () => {
  // links that a person follows (<a href>) are not loaded
  const loading = (html.match(/<(?!a\s)[a-z][^>]*>/gi) ?? []).flatMap((tag) =>
    [...tag.matchAll(/\s(?:src|srcset|href|poster|data|action)="([^"]*)"/gi)].map((match) => match[1] ?? ''),
  );
  assert.ok(loading.length > 0);
  for (const address of loading) assert.ok(own(address), `foreign address: ${address}`);
  assert.doesNotMatch(html, /http-equiv="refresh"/i);

  for (const file of files.filter((name) => /\.(css|svg|js)$/.test(name))) {
    const content = await readFile(path.join(out, file), 'utf8');
    // the xml namespace of an svg is a name, not an address that is loaded
    assert.doesNotMatch(content.replaceAll('http://www.w3.org/2000/svg', ''), /https?:|["'(]\/\/|@import/i, file);
  }
});
