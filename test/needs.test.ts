/** The reading of the issues for the page "Needs work", and the page. No network: the fetch function is made up. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countryCode, countryName } from '../src/country.ts';
import { renderNeedsPage, type NeedEntry } from '../src/needs-page.ts';
import { en } from '../src/i18n/en.ts';
import { entries, entry, LIMITS, links, readNeeds } from '../tools/needs/issues.ts';
import { NEED_FIELDS, type NeedField } from '../tools/objects/issue-form.ts';

const body = (fields: Partial<Record<NeedField, string>>): string =>
  Object.entries(fields).map(([field, value]) => `### ${NEED_FIELDS[field as NeedField]}\n\n${value}`).join('\n\n');
const issue = (more: Record<string, unknown> = {}): Record<string, unknown> => ({
  number: 1,
  state: 'open',
  title: 'Wish: a thing',
  labels: [{ name: 'wish' }, { name: 'shown' }],
  assignees: [],
  body: body({ what: 'Thing', place: 'Square', country: 'Italy', kind: 'Fountain', level: 'Hard', size: '2 m', why: 'Because.', sources: 'https://example.org/a' }),
  ...more,
});
const page = (...issues: unknown[]): string => renderNeedsPage({ entries: entries(issues) });
/** The tags of the page that it does not write itself would show here. */
const tags = (html: string): Set<string> => new Set([...html.matchAll(/<([a-z0-9-]+)/gi)].map((match) => match[1]!));
const OWN_TAGS = tags(page(issue()));
const hrefs = (html: string): string[] => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]!);

test('an issue of the form becomes an entry', () => {
  assert.deepEqual(entry(issue({ assignees: [{ login: 'person-1' }] })), {
    number: 1,
    need: 'wish',
    name: 'Thing',
    taken: true,
    place: 'Square',
    country: 'it',
    kind: 'fountain',
    level: 'hard',
    size: '2 m',
    why: 'Because.',
    sources: [{ url: 'https://example.org/a', host: 'example.org' }],
  });
  const html = page(issue({ assignees: [{ login: 'person-1' }] }));
  assert.ok(html.includes(en.needTaken) && !html.includes('person-1'));
  assert.ok(html.includes('href="https://github.com/SwissDriveAuto/sda-workshop/issues/1"'));
  assert.ok(html.includes('href="/make-an-object.html"'));
});

test('pull requests, closed issues, issues without the labels and things that are no issues are left out', () => {
  for (const other of [issue({ pull_request: {} }), issue({ state: 'closed' }), issue({ labels: [{ name: 'bug' }] }), issue({ labels: undefined }), issue({ number: '1' }), issue({ number: -1 }), null, 'text', []])
    assert.equal(entry(other), undefined);
  assert.equal(entry(issue({ labels: ['improve', 'shown'] }))?.need, 'improve');
  assert.equal(entries([issue(), issue()]).length, 1);
});

test('an issue that nobody has shown is not on the page', () => {
  for (const labels of [['wish'], ['improve'], ['shown'], [{ name: 'wish' }, { name: 'Shown ' }]]) assert.equal(entry(issue({ labels })), undefined);
  assert.ok(!page(issue({ labels: ['wish'] })).includes('Thing'));
});

test('unknown kind, level and country are not given', () => {
  const found = entry(issue({ body: body({ what: 'Thing', country: 'Atlantis', kind: 'constructor', level: '__proto__' }) }))!;
  assert.deepEqual([found.country, found.kind, found.level, found.place, found.size, found.why, found.sources], [undefined, undefined, undefined, undefined, undefined, undefined, []]);
  assert.equal(page(issue({ body: body({ what: 'Thing' }) })).split(en.notGiven).length > 6, true);
});

test('a wrong form, a missing body and a very long body give the title only', () => {
  const twice = `${body({ what: 'Other' })}\n### ${NEED_FIELDS.what}\nAgain`;
  for (const text of [null, undefined, 42, '', 'Just words.', twice, body({ what: 'x'.repeat(LIMITS.body) })]) {
    const found = entry(issue({ body: text }))!;
    assert.deepEqual([found.name, found.kind, found.why, found.sources], ['a thing', undefined, undefined, []]);
  }
  for (const title of [undefined, '', 'Wish: ', '\u200b\u200b', '...']) assert.equal(entry(issue({ title, body: null })), undefined);
});

test('script tags, Markdown and images are shown as text', () => {
  const hostile = '<script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1)) ![i](https://example.org/i.png) "&';
  const html = page(issue({ title: hostile, body: body({ what: hostile, place: hostile, country: hostile, kind: hostile, level: hostile, size: hostile, why: hostile }) }), issue({ number: 2, title: hostile, body: null }));
  assert.deepEqual([...tags(html)].filter((tag) => !OWN_TAGS.has(tag)), []);
  assert.doesNotMatch(html, /<script|<img|href="javascript:/i);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  for (const tag of html.match(/<[a-z][^>]*>/gi)!) assert.doesNotMatch(tag.replace(/"[^"]*"/g, '""'), /\son[a-z]+=/i);
});

test('very long texts are cut, and control and direction characters are removed', () => {
  const long = 'é'.repeat(4000);
  const found = entry(issue({ body: body({ what: long, place: long, size: long, why: long }) }))!;
  for (const key of ['name', 'place', 'size', 'why'] as const) assert.equal([...found[key]!].length, LIMITS[key]);
  const signs = entry(issue({ body: body({ what: 'a\u0000b\u001b[31mc\u202ed\u2067e\u200ff\ud800g', why: 'one\ntwo\ttwo\u2028three' }) }))!;
  assert.equal(signs.name, 'ab[31mcdefg');
  assert.equal(signs.why, 'one two two three');
});

test('only https links without a user name, to a host with a dot, and not too many', () => {
  const refused = [
    'javascript:alert(1)',
    'JAVASCRIPT:https://example.org',
    'data:text/html,x',
    'http://example.org/',
    '//example.org/',
    'https://user@example.org/',
    'https://user:secret@example.org/',
    'https://localhost/',
    'https://intranet./',
    'https:example.org',
    'https://',
    `https://example.org/${'a'.repeat(LIMITS.url)}`,
    'www.example.org',
  ];
  for (const address of refused) assert.deepEqual(links(address), [], address);
  assert.deepEqual(links('See (https://en.wikipedia.org/wiki/Trough_(water)), [b](https://example.org/b) and <https://example.org/c>.').map((l) => l.url), [
    'https://en.wikipedia.org/wiki/Trough_(water)',
    'https://example.org/b',
    'https://example.org/c',
  ]);
  assert.equal(links(Array.from({ length: 50 }, (_, i) => `https://example.org/${i}`).join('\n')).length, LIMITS.links);
  const html = page(issue({ body: body({ what: 'Thing', sources: 'https://commons.wikimedia.org/a"onmouseover="x https://еxample.org/' }) }));
  // shown by the host name, and letters that only look like others show as they are
  assert.ok(html.includes('<a href="https://commons.wikimedia.org/a" rel="nofollow noopener noreferrer">commons.wikimedia.org</a>'));
  assert.match(html, />xn--xample-[a-z0-9]+\.org<\/a>/);
  for (const href of hrefs(html)) assert.match(href, /^(https:\/\/|\/|#)/);
});

test('countries are known by their English names', () => {
  assert.equal(countryCode(' switzerland '), 'ch');
  assert.equal(countryCode('USA'), 'us');
  assert.equal(countryCode(countryName('tr')), 'tr');
  assert.equal(countryCode('Mars'), undefined);
});

const answers = (...pages: (unknown | Response)[]): { fetch: typeof fetch; asked: { url: string; headers: Record<string, string> }[] } => {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  return {
    asked,
    fetch: (async (url: string, init: RequestInit) => {
      asked.push({ url, headers: init.headers as Record<string, string> });
      const next = pages.shift() ?? [];
      return next instanceof Response ? next : Response.json(next);
    }) as typeof fetch,
  };
};
const root = import.meta.dirname;

test('all pages of both labels are read, and a token is sent only when there is one', async () => {
  const full = Array.from({ length: 100 }, (_, i) => issue({ number: i + 1 }));
  const net = answers(full, [issue({ number: 200 }), issue({ number: 201, pull_request: {} })], [issue({ number: 300, labels: [{ name: 'improve' }, { name: 'shown' }] })]);
  const list = await readNeeds({ root, fetch: net.fetch });
  assert.equal(list.entries?.length, 102);
  assert.equal(list.warning, undefined);
  assert.deepEqual(net.asked.map(({ url }) => url.replace(/^.*\?/, '')), ['state=open&labels=wish,shown&per_page=100&page=1', 'state=open&labels=wish,shown&per_page=100&page=2', 'state=open&labels=improve,shown&per_page=100&page=1']);
  assert.equal(net.asked[0]!.headers.authorization, undefined);
  const known = answers();
  await readNeeds({ root, fetch: known.fetch, token: 'test-token' });
  assert.equal(known.asked[0]!.headers.authorization, 'Bearer test-token');
});

test('no network, a request limit, a wrong answer and no end give a warning, without the token', async () => {
  const failing = [
    (async () => {
      throw new TypeError('Headers.append: "Bearer test-token" is an invalid header value');
    }) as typeof fetch,
    answers(new Response('', { status: 403 })).fetch,
    answers(new Response('', { status: 500 })).fetch,
    answers({ message: 'no list' }).fetch,
    answers(new Response('<html>')).fetch,
    answers([issue()], new Response('', { status: 429 })).fetch,
    (async () => Response.json(Array.from({ length: 100 }, () => issue()))) as typeof fetch,
    (async (_: unknown, init: RequestInit) => new Promise<Response>((_, reject) => {
      // the timer of the time limit does not keep the test alive by itself
      const alive = setTimeout(() => {}, 5000);
      init.signal!.addEventListener('abort', () => (clearTimeout(alive), reject(init.signal!.reason)));
    })) as typeof fetch,
  ];
  for (const fetch of failing) {
    const list = await readNeeds({ root, fetch, token: 'test-token', timeoutMs: 50 });
    assert.equal(list.entries, undefined);
    assert.match(list.warning!, /^the page "Needs work" has no list: /);
    assert.doesNotMatch(list.warning!, /test-token/);
  }
});

test('the list can come from a file or be skipped, without a request', async () => {
  const net = answers();
  assert.equal((await readNeeds({ from: 'fixtures/issues.json', root, fetch: net.fetch })).entries?.length, 3);
  assert.deepEqual(await readNeeds({ from: 'none', root, fetch: net.fetch }), { entries: undefined });
  assert.ok((await readNeeds({ from: 'fixtures/none.json', root, fetch: net.fetch })).warning);
  assert.equal(net.asked.length, 0);
});

test('an empty list and a list that could not be read have their own words and the links', () => {
  const [empty, unread] = [renderNeedsPage({ entries: [] }), renderNeedsPage({ entries: undefined })];
  assert.ok(empty.includes(en.needsEmpty) && !empty.includes(en.needsUnread));
  assert.ok(unread.includes(en.needsUnread) && !unread.includes(en.needsEmpty));
  for (const html of [empty, unread]) for (const part of ['template=wish.yml', 'template=needs-work.yml', 'label%3Awish%2Cimprove']) assert.ok(html.includes(part), part);
});

test('filters show only with two choices or more, and have "not given"', () => {
  const one = renderNeedsPage({ entries: entries([issue()]) as NeedEntry[] });
  assert.doesNotMatch(one, /<select/);
  const two = page(issue(), issue({ number: 2, labels: ['improve', 'shown'], body: null }));
  for (const id of ['need', 'level', 'kind', 'country']) assert.ok(two.includes(`<select id="${id}">`), id);
  assert.ok(two.includes('<option value="it">Italy</option>'));
});
