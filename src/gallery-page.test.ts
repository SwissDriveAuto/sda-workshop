import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ObjectFile } from 'your-map-your-rules/tools/object-check';
import { countryOf } from './country.ts';
import { objectTitle, renderGallery, renderObjectPage } from './gallery-page.ts';
import { foreignLink } from './object-facts.ts';
import { fillPage, PAGE_SLOT, TITLE_SLOT } from './page.ts';

const SIZE = { width: 560, height: 420 };
const object = (fields: Partial<ObjectFile> = {}): ObjectFile => ({
  format: 'yourmap-object', version: 1, id: 'stone-bench', kind: 'bench', name: 'Stone bench', size: { width: 2, length: 0.5, height: 0.4 },
  author: 'Person One', licence: 'CC0-1.0', sources: [], real: false, collision: 'box', ...fields,
});
const page = (fields: Partial<ObjectFile> = {}): string =>
  renderObjectPage({ object: object(fields), model: { triangles: 1234, materials: 2, images: [], bytes: 2048, min: [0, 0, 0], max: [1, 1, 1] }, zipBytes: 4096 }, SIZE);
const place = { map: 'lv95', at: [2600000.4, 1200000], heading: 0 } as const;

/** Tags of a page without the values of their attributes. */
const tags = (html: string): string[] => (html.match(/<[^>]*>/g) ?? []).map((tag) => tag.replace(/"[^"]*"/g, '""'));
const HOSTILE = [`<img src=x onerror=alert(1)>`, `" onload="alert(1)" x="`, `'><script>alert(1)</script>`, `&lt;b&gt; &amp;`, `$& $1 {name} {count} %title% <!--page-->`, `\u202Egnp.exe`, `</title><svg/onload=1>`];

test('words from a file never become HTML, in no place of the pages', () => {
  const clean = object({ sources: [{ use: 'model', title: 'x', author: 'x', url: 'https://example.test/', licence: 'MIT' }] });
  for (const words of HOSTILE) {
    const fields = { ...clean, name: words, author: words, sources: [{ ...clean.sources[0]!, title: words, author: words }] };
    for (const [bad, good] of [[page(fields), page(clean)], [renderGallery([fields], SIZE), renderGallery([clean], SIZE)]] as const) {
      assert.deepEqual(tags(bad), tags(good), words);
      assert.doesNotMatch(bad, /[\u202a-\u202e]/);
      if (words.startsWith('&lt;')) assert.ok(bad.includes('&amp;lt;b&amp;gt; &amp;amp;'));
    }
    const html = fillPage(`<title>${TITLE_SLOT}</title>${PAGE_SLOT}`, objectTitle(fields), 'body');
    assert.deepEqual(tags(html), ['<title>', '</title>']);
    assert.ok(html.endsWith('body'));
  }
});

test('a link of a source shows where it leads, and only http and https are links', () => {
  assert.equal(foreignLink('https://example.test/a?b=1&c="2"'), '<a href="https://example.test/a?b=1&amp;c=%222%22" rel="nofollow noopener noreferrer">https://example.test/a?b=1&amp;c=%222%22</a>');
  assert.match(foreignLink('http://example.test'), />http:\/\/example\.test\/<\/a>$/);
  // a name in front of the server, and letters that only look like others
  assert.match(foreignLink('https://github.com:x@evil.test/'), /href="https:\/\/evil\.test\/"/);
  assert.match(foreignLink('https://gіthub.com/'), />https:\/\/xn--/);
  for (const address of ['javascript:alert(1)', 'data:text/html,x', ' JaVaScRiPt:alert(1)', 'ftp://example.test/', '//example.test', 'x', '']) assert.equal(foreignLink(address), '', address);
  assert.doesNotMatch(page({ sources: [{ use: 'measure', title: 'x', url: 'javascript:alert(1)' }] }), /javascript/i);
});

test('fields that the check does not look at do no harm', () => {
  const odd = page({ sources: [{ use: 'measure', title: 'My photos', author: { a: 1 }, licence: 'constructor' }] as unknown as ObjectFile['sources'] });
  assert.match(odd, /Measured or looked at: My photos<br \/>Licence: constructor<\/li>/);
});

test('the place and the country are only those of a real object', () => {
  const real = object({ real: true, place });
  assert.equal(countryOf(real), 'ch');
  assert.match(page(real), /href="https:\/\/map\.geo\.admin\.ch\/#\/map\?lang=en&amp;center=2600000,1200000&/);
  const elsewhere = { real: true, place: { ...place, map: 'other-map' } };
  assert.equal(countryOf(object(elsewhere)), undefined);
  assert.match(page(elsewhere), /East 2600000, north 1200000 on the map &quot;other-map&quot;/);
  for (const fields of [{ real: false, place }, { real: true }, {}]) {
    assert.equal(countryOf(object(fields)), undefined);
    assert.doesNotMatch(page(fields), /map\.geo\.admin\.ch|2600000|Switzerland/);
  }
});

test('a filter shows only when there is something to choose', () => {
  const [bench, fountain, tower] = [object(), object({ id: 'b', kind: 'fountain' }), object({ id: 'c', real: true, place })];
  const has = (objects: ObjectFile[]): boolean[] => ['kind', 'country'].map((id) => renderGallery(objects, SIZE).includes(`<select id="${id}"`));
  assert.deepEqual(has([bench]), [false, false]);
  assert.deepEqual(has([bench, fountain]), [true, false]);
  assert.deepEqual(has([bench, tower]), [false, true]);
  assert.deepEqual(has([tower]), [false, false]);
  assert.match(renderGallery([], SIZE), /There is no object yet/);
});

test('the list is sorted by name and holds its size before the pictures load', () => {
  const html = renderGallery([object({ id: 'a', name: 'Zebra' }), object({ id: 'b', name: 'älter' }), object({ id: 'c', name: 'Bench' })], SIZE);
  assert.deepEqual([...html.matchAll(/data-name="([^"]*)"/g)].map((m) => m[1]), ['älter', 'Bench', 'Zebra']);
  assert.equal(html.match(/<img [^>]*width="560" height="420" alt="" loading="lazy"/g)?.length, 3);
});
