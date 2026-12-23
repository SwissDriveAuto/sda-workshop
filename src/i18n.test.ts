import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { en } from './i18n/en.ts';
import { t, type MessageKey } from './i18n.ts';
import { PAGE_SLOT, TITLE_SLOT, renderPage } from './page.ts';

const root = path.join(import.meta.dirname, '..');
const sources = ['src/page.ts', 'vite.config.ts'].map((file) => readFileSync(path.join(root, file), 'utf8')).join('\n');
/** The text a reader gets from some HTML: no tags, no entities. */
const visible = (html: string): string =>
  html.replace(/<[^>]*>/g, '\n').replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');

test('every text of the catalog is used and not empty', () => {
  for (const [key, value] of Object.entries(en)) {
    assert.ok(value.trim(), `${key} is empty`);
    assert.ok(sources.includes(`'${key}'`), `${key} is not used`);
  }
});

test('a missing key is an error', () => {
  assert.throws(() => t('nothing' as MessageKey), /missing text: nothing/);
  assert.throws(() => t('toString' as MessageKey), /missing text/);
});

test('the page holds no text from outside the catalog', () => {
  const template = readFileSync(path.join(root, 'index.html'), 'utf8').replace(TITLE_SLOT, '').replace(PAGE_SLOT, '');
  assert.equal(visible(template).trim(), '', 'index.html has its own text');

  let rest = visible(renderPage());
  // longest first: a short text can be a part of a longer one
  for (const value of Object.values(en).sort((a, b) => b.length - a.length)) rest = rest.replaceAll(value, '');
  assert.equal(rest.trim(), '');
});
