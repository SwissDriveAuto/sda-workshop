import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNT_PAGE, GALLERY, MAKE_PAGE, NEEDS_PAGE, objectPage, REPORTS_PAGE, REVIEW_PAGE, SHARED_PAGE, START_PAGE, UPLOADS_PAGE } from './addresses.ts';
import { framed, NOTHING_ON, type Site } from './frame.ts';

const ON: Site = { accounts: true, uploads: true };
const header = (address: string, site?: Site): string => /<header[\s\S]*?<\/header>/.exec(framed('<main></main>', address, site))![0];
const ways = (address: string, site?: Site): string[] => [...header(address, site).matchAll(/<li><a href="([^"]*)"/g)].map((match) => match[1]!);
const marked = (address: string): string[] => [...header(address, ON).matchAll(/href="([^"]*)" aria-current="([^"]*)"/g)].map((match) => `${match[1]} ${match[2]}`);

test('the header marks the page, and the gallery on the page of an object', () => {
  assert.deepEqual(marked(START_PAGE), ['/ page']);
  for (const address of [GALLERY, MAKE_PAGE, NEEDS_PAGE, UPLOADS_PAGE, ACCOUNT_PAGE, REVIEW_PAGE, REPORTS_PAGE]) assert.deepEqual(marked(address), [`${address} page`]);
  for (const address of [objectPage('park-bench'), SHARED_PAGE]) assert.deepEqual(marked(address), [`${GALLERY} true`]);
});

test('the header has only the ways that are switched on, and those of the moderators on their pages', () => {
  assert.deepEqual(ways(GALLERY), [GALLERY, MAKE_PAGE, NEEDS_PAGE]);
  assert.deepEqual(ways(GALLERY, { ...NOTHING_ON, accounts: true }), [GALLERY, MAKE_PAGE, NEEDS_PAGE, ACCOUNT_PAGE]);
  const all = [GALLERY, MAKE_PAGE, NEEDS_PAGE, UPLOADS_PAGE, ACCOUNT_PAGE];
  assert.deepEqual(ways(START_PAGE, ON), all);
  assert.deepEqual(ways(REVIEW_PAGE, ON), [...all, REVIEW_PAGE]);
  assert.deepEqual(ways(REPORTS_PAGE, ON), [...all, REVIEW_PAGE, REPORTS_PAGE]);
});

test('without the settings there is no way to a game, no picture, and the name as text', () => {
  const page = framed('<main></main>', GALLERY);
  assert.doesNotMatch(page, /<img|Back to the game/);
  assert.match(page, /<span class="name">SDA Workshop<\/span>/);
});
