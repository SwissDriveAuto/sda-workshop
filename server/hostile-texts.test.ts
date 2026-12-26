/**
 * Hostile texts for every field that the server reads, and what comes out of it for others. A new address needs an entry
 * in `FIELDS`, or the first test fails. All people are made up.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { ObjectFile } from 'your-map-your-rules/tools/object-check';
import { zipSync } from 'fflate';
import { drawAlone } from '../tools/pictures/object.ts';
import { sharedCard } from '../src/gallery-page.ts';
import { REPORT_LENGTH } from '../src/name-length.ts';
import { factsHtml, objectFacts, sourcesHtml } from '../src/object-facts.ts';
import { CONFIRMATION } from './confirmation.ts';
import type { GalleryObject } from './gallery.ts';
import { RULES, type Rules } from './limits.ts';
import { accountOf, profileOf, setRole } from './profiles.ts';
import type { Reported } from './reports.ts';
import { openStorage, type DraftStore } from './storage.ts';
import { GAME } from './test-game.ts';
import { ORIGIN, P1, P2, SECRET, skip, testSite, type Browser } from './test-site.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const model = readFileSync(path.join(BENCH, 'model.glb'));
const record = JSON.parse(readFileSync(path.join(BENCH, 'object.json'), 'utf8')) as ObjectFile;

const HOSTILE: Readonly<Record<string, string>> = {
  html: '<img src=x onerror=alert(1)><script>alert(2)</script>',
  attribute: '" onmouseover="alert(3)" x=\'',
  address: 'javascript:alert(4)',
  sql: "'; drop table users; --",
  template: '${7*7}{{7*7}}%s%n',
  zero: 'a\u0000b',
  control: 'a\u001b[2J\u0007\r\nBcc: other@example.test\r\n\r\nb',
  direction: 'a\u202egnp.exe\u2066\u200fb',
  half: 'a\ud800b',
  path: '../../../../etc/passwd',
  proto: '__proto__',
  long: 'x'.repeat(3000),
  empty: '',
};
/** Values of another kind. */
const ODD: readonly unknown[] = [null, true, -1, 1e308, [], ['x'], {}, { toString: 'x' }];

/** A limit that nobody reaches here. */
const NO_LIMITS = Object.fromEntries(Object.keys(RULES).map((name) => [name, [{ max: 1e6, seconds: 60 }]])) as unknown as Rules;

const ID = randomUUID();
const HASH = '0'.repeat(64);
const CONNECT = { response_type: 'code', client_id: GAME.id, redirect_uri: GAME.redirect, state: 's', code_challenge: 'c'.repeat(43), code_challenge_method: 'S256' };
interface Entry {
  /** A good request, each of its fields becomes hostile in turn: the body, or the query of a GET. */
  fields?: Record<string, unknown>;
  headers?: Record<string, string>;
  /** The account is gone after it. */
  ends?: true;
}
/** Every address with everything that it reads. */
const FIELDS: Readonly<Record<string, Entry>> = {
  'POST /api/uploads': { fields: { bytes: 10, sha256: HASH, confirmation: CONFIRMATION, object: ID } },
  'POST /api/uploads/check': { fields: { id: ID } },
  'GET /api/drafts': {},
  'GET /api/draft': { fields: { id: ID, version: '1' } },
  'DELETE /api/draft': { fields: { id: ID } },
  'POST /api/draft/review': { fields: { id: ID, version: 1 } },
  'DELETE /api/draft/review': { fields: { id: ID } },
  'GET /api/reviews': {},
  'GET /api/reviews/mails': {},
  'PUT /api/reviews/mails': { fields: { on: false } },
  'GET /api/review': { fields: { id: ID } },
  'POST /api/review': { fields: { id: ID, decision: 'refused', reason: 'x', hash: HASH } },
  'GET /api/objects': {},
  'GET /api/object': { fields: { id: 'made-up-bench' } },
  'GET /api/object/licence': { fields: { id: 'made-up-bench' } },
  'POST /api/report': { fields: { object: 'made-up-bench', reason: 'other', words: 'x' } },
  'GET /api/hidden': {},
  'GET /api/reports': {},
  'POST /api/reports': { fields: { object: 'made-up-bench', action: 'close', newest: 0 } },
  'POST /api/block': { fields: { account: ID, blocked: true } },
  'GET /api/preview-link': { fields: { object: ID, version: '1', review: ID } },
  'POST /api/preview-link': { fields: { object: ID, version: 1, review: ID } },
  'DELETE /api/preview-link': { fields: { object: ID, version: 1, review: ID } },
  'OPTIONS /api/preview': {},
  'GET /api/preview': { headers: { authorization: 'Bearer x' } },
  'GET /api/connect': { fields: CONNECT },
  'POST /api/connect': { fields: { ...CONNECT, person: ID } },
  'GET /api/connections': {},
  'DELETE /api/connections': { fields: { id: ID } },
  'POST /api/connect/token': { fields: { grant_type: 'authorization_code', code: 'c'.repeat(43), code_verifier: 'c'.repeat(43), redirect_uri: GAME.redirect }, headers: { authorization: 'Basic eDp4' } },
  'POST /api/connect/revoke': { fields: { token: 'x' }, headers: { authorization: 'Basic eDp4' } },
  'GET /api/connect/objects': { headers: { authorization: 'Bearer x', 'if-none-match': 'x' } },
  'GET /api/clean': { headers: { authorization: 'Bearer x' } },
  'POST /api/sign-in/code': { fields: { email: 'person-3@example.test' } },
  'POST /api/sign-in': { fields: { email: 'person-3@example.test', code: '000000' }, headers: { cookie: '__Host-workshop-code=x' } },
  'POST /api/sign-out': { ends: true },
  'GET /api/me': { headers: { cookie: 'x=y' } },
  'DELETE /api/me': { fields: { keepName: true }, ends: true },
  'PUT /api/me/name': { fields: { name: 'Person Three' } },
};
const FORMS = new Set(['POST /api/connect/token', 'POST /api/connect/revoke']);

/** No element and no attribute that the workshop did not write. */
function assertHarmless(html: string, where: string): void {
  const tags = [...html.matchAll(/<\/?([a-z0-9]+)([^>]*)>/gi)];
  assert.equal(html.split('<').length - 1, tags.length, `${where}: a lone <`);
  for (const [tag, name, attributes] of tags) {
    assert.match(name!, /^(a|bdi|br|dd|dl|dt|h2|h3|img|li|p|span|ul)$/, `${where}: ${tag}`);
    assert.match(attributes!, /^(?: (?:alt|class|data-[a-z]+|decoding|height|href|loading|rel|src|width)="[^"<>]*")*(?: \/)?$/, `${where}: ${tag}`);
    for (const [, address] of attributes!.matchAll(/ (?:href|src)="([^"]*)"/g)) assert.match(address!, /^(?:https?:\/\/|[a-z./#-])(?!avascript)/i, `${where}: ${tag}`);
  }
  assert.doesNotMatch(html, /[\u202a-\u202e\u2066-\u2069]/, `${where}: a sign that turns the writing`);
}

/** Texts that the check of an object takes: the others never come so far. */
const TAKEN = ['html', 'attribute', 'address', 'sql', 'template', 'direction', 'half', 'path', 'proto'] as const;
const hostileObject = (words: string, id = 'made-up-bench'): ObjectFile =>
  ({ ...record, id, name: words, author: words, licence: 'CC-BY-4.0', sources: [{ use: 'model', title: words, author: words, url: `https://example.test/?${words.replace(/[^\x21-\x7e]/g, '')}`, licence: 'CC-BY-4.0' }] }) as ObjectFile;

test('the pages show the words of an object as plain text', () => {
  for (const [kind, words] of Object.entries(HOSTILE)) {
    const object = hostileObject(words);
    assertHarmless(sharedCard({ ...object, picture: null } as GalleryObject & ObjectFile), `card, ${kind}`);
    assertHarmless(factsHtml(objectFacts(object)), `facts, ${kind}`);
    assertHarmless(sourcesHtml(object.sources), `sources, ${kind}`);
    // the check refuses these, so they stand here only in case that it changes
    assertHarmless(sourcesHtml([{ ...object.sources[0]!, url: words, licence: words }] as ObjectFile['sources']), `address, ${kind}`);
  }
});

test('only known places of the pages write HTML', () => {
  const folder = path.join(import.meta.dirname, '..', 'src');
  const found = readdirSync(folder)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .flatMap((name) => [...readFileSync(path.join(folder, name), 'utf8').matchAll(/\b(?:innerHTML|outerHTML|insertAdjacentHTML|srcdoc|document\.write|createContextualFragment|setHTMLUnsafe)\b[^\n;]*/g)].map(([line]) => `${name}: ${line.trim()}`));
  // each of them gets its words from the functions of the test above, or only texts of the workshop
  assert.deepEqual(found.map((line) => line.split(':')[0]).sort(), WRITES_HTML, `text of others belongs into textContent, or through foreignHtml. Now:\n${found.join('\n')}`);
});
const WRITES_HTML = ['review.ts', 'review.ts', 'shared-cards.ts', 'shared-cards.ts', 'shared.ts', 'shared.ts', 'uploads.ts'];

describe('hostile texts', { skip }, () => {
  const site = testSite();
  const root = mkdtempSync(path.join(tmpdir(), 'workshop-hostile-'));
  let store: DraftStore;
  before(() => void (store = openStorage({ folder: root }, 'for the addresses')));
  after(() => rmSync(root, { recursive: true, force: true }));
  const browser = (): Browser => site.browser({ store, games: [GAME], cleaning: { secret: SECRET, store }, rules: NO_LIMITS, draw: () => (picture ??= drawAlone(model)) });
  let picture: ReturnType<typeof drawAlone> | undefined;
  /** A maintainer: may use every address. */
  async function maintainer(email = P1): Promise<Browser> {
    const who = browser();
    await who.signIn(email);
    await setRole(site.pool, (await profileOf(site.pool, (await accountOf(site.pool, email))!.userId)).id, 'maintainer', null);
    return who;
  }

  test('every address has an entry', () => {
    assert.deepEqual([...browser().routes].sort(), Object.keys(FIELDS).sort());
  });

  for (const [route, { fields = {}, headers = {}, ends }] of Object.entries(FIELDS)) {
    if (!Object.keys(fields).length && !Object.keys(headers).length) continue;
    test(route, async () => {
      const [method, address] = route.split(' ') as [string, string];
      const form = FORMS.has(route);
      let who = await maintainer();
      async function ask(change: Record<string, unknown>, more: Record<string, string>, what: string): Promise<void> {
        if (ends) who = await maintainer();
        const all = { ...fields, ...change };
        const query = method === 'GET' ? `?${new URLSearchParams(all as Record<string, string>)}` : '';
        let request: Request;
        try {
          const body = method === 'GET' ? {} : { body: form ? new URLSearchParams(all as Record<string, string>) : JSON.stringify(all) };
          request = new Request(`${ORIGIN}${address}${query}`, { method, ...body, headers: { origin: ORIGIN, cookie: who.cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded', ...headers } : { 'content-type': 'application/json' }), ...more } });
        } catch {
          return; // no header can hold it
        }
        const answer = await who.fetch(request);
        assert.ok(answer.status < 500, `${what}: ${answer.status}`);
        assert.match(answer.headers.get('content-type') ?? '', /^application\/json/, what);
        assert.equal(answer.headers.get('x-content-type-options'), 'nosniff', what);
        await who.settled();
        assert.deepEqual(site.logs, [], what);
      }
      for (const [kind, words] of Object.entries(HOSTILE)) {
        for (const name of Object.keys(fields)) await ask({ [name]: words }, {}, `${name}, ${kind}`);
        for (const [name, good] of Object.entries(headers)) for (const value of [words, good.replace(/\S+$/, () => words), good.replace(/\S+$/, () => Buffer.from(`${words}:${words}`).toString('base64'))]) await ask({}, { [name]: value }, `${name}, ${kind}`);
      }
      if (method !== 'GET' && !form) for (const value of ODD) for (const name of Object.keys(fields)) await ask({ [name]: value }, {}, `${name}, ${JSON.stringify(value)}`);
    });
  }

  async function upload(who: Browser, object: object, more: Record<string, Uint8Array> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const zip = zipSync({ 'object.json': Buffer.from(JSON.stringify(object)), 'model.glb': model, 'LICENSE.txt': Buffer.from(`Copyright ${HOSTILE.html}`), ...more });
    const { status, body } = await who.send('POST', '/api/uploads', { bytes: zip.length, sha256: createHash('sha256').update(zip).digest('hex'), confirmation: CONFIRMATION });
    assert.equal(status, 201, JSON.stringify(body));
    await who.fetch(new Request(`${ORIGIN}${String(body.url)}`, { method: 'PUT', headers: body.headers as Record<string, string>, body: zip as Uint8Array<ArrayBuffer> }));
    return who.send('POST', '/api/uploads/check', { id: body.id });
  }

  test('an object with hostile words: from the upload to the gallery, the game and the mail', async () => {
    const [author, moderator] = [await maintainer(P1), await maintainer(P2)];
    for (const kind of TAKEN) {
      const words = HOSTILE[kind]!;
      const checked = await upload(author, hostileObject(words, `bench-${kind}`));
      assert.equal(checked.status, 200, `${kind}: ${JSON.stringify(checked.body)}`);
      assert.equal((await author.send('POST', '/api/draft/review', { id: checked.body.object, version: 1 })).status, 200, kind);
      const { waiting } = (await moderator.send('GET', '/api/reviews')).body as { waiting: { id: string }[] };
      const { hash } = (await moderator.send('GET', `/api/review?id=${waiting[0]!.id}`)).body;
      site.mails = [];
      assert.equal((await moderator.send('POST', '/api/review', { id: waiting[0]!.id, decision: 'approved', hash })).status, 200, kind);
      await moderator.settled();
      const [mail] = site.mails;
      assert.equal(mail!.to, P1);
      assert.doesNotMatch(mail!.subject + mail!.text, /[^\P{Cc}\n]|[\u202a-\u202e\u2066-\u2069]/u, kind);
      const shown = await browser().send('GET', `/api/object?id=bench-${kind}`);
      assert.equal(shown.status, 200, kind);
      assertHarmless(factsHtml(objectFacts(shown.body.object as ObjectFile)), kind);
    }
    const { objects } = (await browser().send('GET', '/api/objects')).body as { objects: GalleryObject[] };
    assert.equal(objects.length, TAKEN.length);
    for (const object of objects) assertHarmless(sharedCard(object), object.id);
    assert.deepEqual(site.logs, []);
  });

  test('an object that the check refuses: the report with its words is stored, and it is short', async () => {
    const who = await maintainer();
    const long = 'x'.repeat(299) + '😀'.repeat(20);
    for (const [kind, words] of Object.entries({ html: HOSTILE.html!, zero: HOSTILE.zero!, half: HOSTILE.half!, direction: HOSTILE.direction!, long })) {
      for (const change of [{ id: words }, { kind: words }, { licence: words }, { author: 7, name: words }, { place: { map: words, at: [1, 1], heading: 0 }, real: true }, { [words]: words, id: words }, { sources: [{ use: words, title: words, url: words }] }, { size: words }, { format: words }]) {
        const { status, body } = await upload(who, { ...record, id: 'made-up-bench', ...change });
        assert.ok(status === 422 || status === 200, `${kind} in ${Object.keys(change)[0]}: ${status} ${JSON.stringify(body)}`);
      }
    }
    for (const name of ['source/<img src=x>.txt', 'source/\u202egnp.txt', 'source/a\u0000b.txt', '../x.txt', '__proto__', `source/${long}.txt`]) assert.ok((await upload(who, { ...record, id: 'made-up-bench' }, { [name]: Buffer.from('x') })).status < 500, name);
    assert.deepEqual(site.logs, []);
  });

  test('the words of a report and of a review, and a name', async () => {
    const [author, moderator] = [await maintainer(P1), await maintainer(P2)];
    for (const [kind, words] of Object.entries(HOSTILE)) {
      const sent = await browser().send('POST', '/api/report', { object: 'made-up-bench', reason: 'broken', words: words.slice(0, REPORT_LENGTH) });
      assert.equal(sent.status, 201, kind);
      const named = await author.send('PUT', '/api/me/name', { name: words });
      // (letters and signs that names have: a name like others)
      assert.equal(named.status, kind === 'proto' ? 200 : 400, kind);
      if (kind === 'empty') continue;
      const { body } = await upload(author, { ...record, id: 'made-up-bench' });
      await author.send('POST', '/api/draft/review', { id: body.object, version: 1 });
      const [one] = (await moderator.send('GET', '/api/reviews')).body.waiting as { id: string }[];
      const { hash } = (await moderator.send('GET', `/api/review?id=${one!.id}`)).body;
      site.mails = [];
      assert.equal((await moderator.send('POST', '/api/review', { id: one!.id, decision: 'needs-changes', reason: words.slice(0, 900), hash })).status, 200, kind);
      await moderator.settled();
      assert.doesNotMatch(site.mails[0]!.text, /[^\P{Cc}\n]|[\u202a-\u202e\u2066-\u2069]/u, kind);
      assert.equal(site.mails.length, 1, kind);
      assert.equal(site.mails[0]!.to, P1);
    }
    const [reported] = (await moderator.send('GET', '/api/reports')).body.objects as Reported[];
    assert.ok(reported!.reports.length > 5);
    for (const { words } of reported!.reports) assert.doesNotMatch(words, /[^\P{Cc}\n]|[\u202a-\u202e\u2066-\u2069]/u);
    assert.deepEqual(site.logs, []);
  });

  test('the state of a game comes back as it was, and only to the address of the game', async () => {
    const who = await maintainer();
    const { id } = await profileOf(site.pool, (await accountOf(site.pool, P1))!.userId);
    for (const [kind, words] of Object.entries(HOSTILE)) {
      const state = words.slice(0, 512);
      const { status, body } = await who.send('POST', '/api/connect', { ...CONNECT, person: id, state });
      assert.equal(status, 200, kind);
      const url = new URL(String(body.address));
      assert.equal(url.origin + url.pathname, 'https://game.example.test/workshop/back', kind);
      assert.deepEqual([...url.searchParams.keys()], ['from', 'code', 'state'], kind);
      assert.equal(url.searchParams.get('state'), state.replace(/\ud800/g, '\ufffd'), kind);
    }
  });
});
