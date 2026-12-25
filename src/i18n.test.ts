import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { CONFIRMATION, CONFIRMATIONS } from '../server/confirmation.ts';
import { framed } from './frame.ts';
import { en } from './i18n/en.ts';
import { t, type MessageKey } from './i18n.ts';
import { PAGES, PAGE_SLOT, TITLE_SLOT } from './page.ts';

const root = path.join(import.meta.dirname, '..');
const sources = readdirSync(path.join(root, 'src'))
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
  .map((file) => readFileSync(path.join(root, 'src', file), 'utf8'))
  .join('\n');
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

test('placeholders are filled once, and a missing value is an error', () => {
  assert.equal(t('promptWish', { wish: '$& {wish}' }), 'What I want: $& {wish}');
  assert.throws(() => t('promptWish'), /missing value: wish/);
});

for (const [address, page] of Object.entries(PAGES)) test(`the page ${address} holds no text from outside the catalog`, () => {
  const template = readFileSync(path.join(root, address), 'utf8').replace(TITLE_SLOT, '').replace(PAGE_SLOT, '');
  assert.equal(visible(template).trim(), '', 'the HTML file has its own text');

  let rest = visible(framed(page.body(), address));
  // longest first: a short text can be a part of a longer one
  // what a person confirms has a number instead: it never changes (server/confirmation.ts)
  for (const value of [...Object.values(en), ...CONFIRMATIONS[CONFIRMATION]!].sort((a, b) => b.length - a.length)) {
    // a text with a value in it: the value can be anything on its line
    const pattern = value.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\n]*?');
    rest = rest.replace(new RegExp(pattern, 'g'), '');
  }
  assert.equal(rest.trim(), '');
});
