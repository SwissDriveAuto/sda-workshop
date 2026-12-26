import assert from 'node:assert/strict';
import { test } from 'node:test';
import { licenceWithoutName } from './anonymous.ts';

const OWN = { author: 'Person One', sources: [{ use: 'measure', title: 'My own photos' }] } as const;
const CHANGED = { author: 'Person One', sources: [{ use: 'model', title: 'A bench', author: 'Person Two', url: 'https://example.test/', licence: 'MIT' }] } as const;
const without = (text: string, object: Parameters<typeof licenceWithoutName>[1]): string => new TextDecoder().decode(licenceWithoutName(new TextEncoder().encode(text), object));

test('the name of the author goes out of the text of the licence', () => {
  for (const object of [OWN, CHANGED]) {
    assert.equal(without('MIT License\r\n\r\nCopyright (c) 2026 Person One\r\n\r\nPermission', object), 'MIT License\r\n\r\nCopyright (c) 2026 Anonymous contributor\r\n\r\nPermission');
    assert.equal(without('Made by Person One, with help of Person Oneway.', object), 'Made by Anonymous contributor, with help of Person Oneway.');
  }
  assert.equal(without('© 2026 A. (B) $1', { ...CHANGED, author: 'A. (B) $1' }), '© 2026 Anonymous contributor');
});

test('in the own work every holder is the author, in a changed model the others stay', () => {
  const lines = ['Copyright (c) 2020-2024 P. One', 'Copyright by P. One. All rights reserved.', '© P. One', '(c) 2026, P. One.'];
  assert.equal(without(lines.join('\n'), OWN), ['Copyright (c) 2020-2024 Anonymous contributor', 'Copyright by Anonymous contributor. All rights reserved.', '© Anonymous contributor', '(c) 2026, Anonymous contributor.'].join('\n'));
  assert.equal(without(lines.join('\n'), CHANGED), lines.join('\n'));
  assert.equal(without('Copyright (c) 2020 Person Two\nCopyright (c) 2026 Person One', CHANGED), 'Copyright (c) 2020 Person Two\nCopyright (c) 2026 Anonymous contributor');
});

test('the words of a licence stay, also with a short name, and the bytes when nothing changes', () => {
  const words = 'The above copyright notice and this\ncopyright notice shall be included. A\nCOPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM\n   copyright license to reproduce';
  assert.equal(without(words, OWN), words);
  assert.equal(without(`${words}\nCopyright 2026 A`, { ...CHANGED, author: 'A' }), `${words}\nCopyright 2026 Anonymous contributor`);
  const bytes = Uint8Array.of(0xff, 0x41);
  assert.equal(licenceWithoutName(bytes, OWN), bytes);
});

test('a text of 64 kB takes a moment', () => {
  const started = performance.now();
  for (const sign of ['©', ' ', '(c)', 'copyright ', '1', '. all ', 'x']) without(sign.repeat(64 * 1024 / sign.length), OWN);
  assert.ok(performance.now() - started < 1000);
});
