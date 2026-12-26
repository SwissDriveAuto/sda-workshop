import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OWN_WORK } from 'your-map-your-rules/tools/object-check';
import { OWN_LIMITS } from '../src/own-rules.ts';
import { licenceWithoutHolder, ownLicence } from './anonymous.ts';

type Credits = Parameters<typeof licenceWithoutHolder>[1];
const source = (author: string) => ({ use: 'model', title: 'A bench', author, url: 'https://example.test/', licence: 'MIT' }) as const;
const made = (author: string, from = 'Person Two'): Credits => ({ author, licence: 'MIT', sources: [source(from)] });
const without = (text: string, author = 'Anna Muster', from?: string): string => Buffer.from(licenceWithoutHolder(Buffer.from(text), made(author, from))).toString();
const stays = (text: string, author?: string, from?: string): void => assert.equal(without(text, author, from), text);

test('own work gets a new text, and one made from others does not', () => {
  for (const licence of OWN_WORK) {
    const text = Buffer.from(ownLicence({ author: 'Anna', licence, sources: [{ use: 'measure', title: 'My own photos' }] }, 2026)!).toString();
    assert.match(text, /Anonymous contributor/);
    assert.match(text, /https:\/\/creativecommons\.org\//);
    assert.doesNotMatch(text, /Anna/);
  }
  assert.match(Buffer.from(ownLicence({ author: 'Anna', licence: 'CC-BY-4.0', sources: [] }, 2026)!).toString(), /^Copyright \(c\) 2026 Anonymous contributor\n/);
  assert.equal(ownLicence(made('Anna'), 2026), undefined);
});

test('a copyright line whose whole holder is the author changes, and nothing else', () => {
  for (const [before, after] of [['Copyright (c) 2026 ', ''], ['  Copyright © 2020–2026, ', '.'], ['© ', '\r'], ['(c) 2026 by ', ''], ['\ufeffCopyright: ', '. All rights reserved.']]) assert.equal(without(`${before}Anna Muster${after}`), `${before}Anonymous contributor${after}`);
  assert.equal(without('Copyright (c) 2020 Person Two\r\nCopyright (c) 2026 Anna Muster\r\n\r\nMade by Anna Muster'), 'Copyright (c) 2020 Person Two\r\nCopyright (c) 2026 Anonymous contributor\r\n\r\nMade by Anna Muster');
  assert.equal(without('Copyright 2026 Zoë', 'Zoë'), 'Copyright 2026 Anonymous contributor');
});

test('a part of a longer name stays', () => {
  stays('Copyright (c) 2026 Anna Muster', 'Anna');
  stays('Copyright (c) 2026 Anna Muster', 'Muster');
  stays('Copyright (c) 2026 Anna Muster and Person Two');
  stays('Copyright (c) 2026 Joanna', 'anna');
});
test('a line with only a year stays', () => stays('Copyright (c) 2026\nCopyright 2020-2026\n(c) 2026\n'));
test('the points of a list in a licence stay', () => {
  stays('   (c) You must retain, in the Source form of any Derivative Works\n   (c) You', 'You');
});
test('the line of a source whose author has the same name stays', () => stays('Copyright (c) 2020 Anna Muster', 'Anna Muster', 'Anna Muster'));
test('a name that is a word of the licence changes no word of it', () => {
  stays('2. Grant of Copyright License. Subject to\n   3. Grant of Patent License.\nGrant', 'Grant');
  assert.equal(without('Copyright 2026 Grant\nGrant of Copyright License', 'Grant'), 'Copyright 2026 Anonymous contributor\nGrant of Copyright License');
});
test('a text that would get too long for a release stays', () => {
  const line = 'Copyright 2026 Al\n';
  stays(line.repeat(Math.floor(OWN_LIMITS.licenceText / line.length)), 'Al');
});
test('a short name goes, too', () => assert.equal(without('Copyright (c) 2026 Al', 'Al'), 'Copyright (c) 2026 Anonymous contributor'));

test('the other bytes stay, also those that are no UTF-8, and a long line takes a moment', () => {
  const rest = Buffer.from([0xff, 0x0a, 0xc3]);
  const file = Buffer.concat([rest, Buffer.from('\nCopyright 2026 Al\n'), rest]);
  assert.deepEqual(Buffer.from(licenceWithoutHolder(file, made('Al'))), Buffer.concat([rest, Buffer.from('\nCopyright 2026 Anonymous contributor\n'), rest]));
  const started = performance.now();
  for (const sign of ['©', ' ', '(c)', 'copyright ', '1', 'x']) for (const text of [`${sign.repeat(20_000)}Al`, `© Al${sign.repeat(20_000)}x`]) without(text, 'Al');
  assert.ok(performance.now() - started < 1000);
});
