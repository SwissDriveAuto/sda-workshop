import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sendZip } from './upload.ts';

const real = globalThis.fetch;
afterEach(() => void (globalThis.fetch = real));

const PLACE = { id: 'u1', url: 'https://storage.example.test/zip', headers: { 'content-type': 'application/zip' } };
interface Asked {
  method: string;
  address: string;
  body: unknown;
}
/** Answers in this order; an Error is a broken connection. */
function answers(...list: ([number, object] | Error)[]): Asked[] {
  const asked: Asked[] = [];
  globalThis.fetch = async (address, init) => {
    const { method = 'GET', body } = init ?? {};
    asked.push({ method, address: String(address), body: typeof body === 'string' ? JSON.parse(body) : body });
    const next = list.shift();
    if (!next) throw new Error('one question too many');
    if (next instanceof Error) throw next;
    return Response.json(next[1], { status: next[0] });
  };
  return asked;
}
const zip = new Blob(['zip']);

test('an address, the file, the check: a new draft', async () => {
  const asked = answers([201, PLACE], [200, {}], [200, { report: {}, object: 'o1' }]);
  assert.deepEqual(await sendZip(zip, 1, undefined, 0), { object: 'o1' });
  const { sha256, ...rest } = asked[0]!.body as Record<string, unknown>;
  assert.match(String(sha256), /^[0-9a-f]{64}$/);
  assert.deepEqual(rest, { bytes: 3, confirmation: 1 });
  assert.deepEqual([asked[1]!.method, asked[1]!.address], ['PUT', PLACE.url]);
  assert.equal((asked[1]!.body as ArrayBuffer).byteLength, 3);
  assert.deepEqual(asked[2]!.body, { id: 'u1' });
});
test('a new version names its draft', async () => {
  const asked = answers([201, PLACE], [200, {}], [200, { object: 'o1' }]);
  await sendZip(zip, 1, 'o1', 0);
  assert.equal((asked[0]!.body as Record<string, unknown>).object, 'o1');
});
test('the problems that the server finds come back', async () => {
  const report = { problems: [{ rule: 'zip', where: 'x', problem: 'y', fix: 'z' }], notes: [] };
  answers([201, PLACE], [200, {}], [422, { report }]);
  assert.deepEqual(await sendZip(zip, 1, undefined, 0), report);
});
test('a refusal stops before the file is sent', async () => {
  const asked = answers([409, { problem: 'space' }]);
  const sent = await sendZip(zip, 1, undefined, 0);
  assert.equal('answer' in sent && sent.answer.body.problem, 'space');
  assert.equal(asked.length, 1);
});
test('the storage refuses, or does not answer', async () => {
  for (const [answer, problem] of [[[403, {}], 'storage'], [new Error('gone'), 'offline']] as [[number, object] | Error, string][]) {
    answers([201, PLACE], answer);
    const sent = await sendZip(zip, 1, undefined, 0);
    assert.equal('answer' in sent && sent.answer.body.problem, problem);
  }
});
test('the check is asked again after a broken connection and while it runs, but not for ever', async () => {
  answers([201, PLACE], [200, {}], new Error('gone'), [409, { problem: 'busy' }], [200, { object: 'o1' }]);
  assert.deepEqual(await sendZip(zip, 1, undefined, 0), { object: 'o1' });
  // a short fault in the middle of a long check
  answers([201, PLACE], [200, {}], ...Array.from({ length: 20 }, (): [number, object] => [409, { problem: 'busy' }]), new Error('gone'), [409, { problem: 'busy' }], [200, { object: 'o1' }]);
  assert.deepEqual(await sendZip(zip, 1, undefined, 0), { object: 'o1' });
  // a check that goes on can take most of a minute, a connection that is gone is said earlier
  for (const [answer, problem, times] of [[[409, { problem: 'busy' }], 'busy', 30], [new Error('gone'), 'offline', 6]] as [[number, object] | Error, string, number][]) {
    const asked = answers([201, PLACE], [200, {}], ...Array.from({ length: 50 }, () => answer));
    const sent = await sendZip(zip, 1, undefined, 0);
    assert.equal('answer' in sent && sent.answer.body.problem, problem);
    assert.equal(asked.length, 2 + times);
  }
});
