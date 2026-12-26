import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

/** What the script of the page needs of an element. */
class FakeElement extends EventTarget {
  hidden = false;
  value = '';
  textContent = '';
  checked = false;
  dataset: Record<string, string> = {};
  setAttribute(): void {}
  getAttribute(): null {
    return null;
  }
  removeAttribute(): void {}
  focus(): void {}
}
const elements = new Map<string, FakeElement>();
const byId = (id: string): FakeElement => elements.get(id) ?? (elements.set(id, new FakeElement()), elements.get(id)!);
/** Parts that a site without reviews and games does not have. */
const MISSING = ['mails', 'games-list'];
let kept = true;
let status = 200;
Object.assign(globalThis, {
  ...Object.fromEntries(['HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'HTMLButtonElement'].map((name) => [name, FakeElement])),
  document: { body: new FakeElement(), getElementById: (id: string) => (MISSING.includes(id) ? null : byId(id)) },
  caches: { delete: async () => ((kept = false), true) },
  fetch: async (_: string, { method }: { method: string }) => (method === 'GET' ? Response.json({ signedIn: true, email: 'person-1@example.test', name: 'Person One', role: 'contributor' }) : Response.json({}, { status })),
});

test('who signs out or deletes the account leaves no zip for the next person at this computer', async () => {
  await import('./account.ts');
  for (const button of ['sign-out', 'delete-yes']) {
    for (const [answer, stays] of [[500, true], [200, false]] as const) {
      [kept, status] = [true, answer];
      await sleep(10);
      byId(button).dispatchEvent(new Event('click'));
      await sleep(10);
      assert.equal(kept, stays, `${button}, ${answer}`);
    }
  }
});
