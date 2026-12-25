/** Requests of a page to the server part of the site. */
import type { Answer } from './account-text.ts';

export async function send(method: string, path: string, body?: object): Promise<Answer> {
  try {
    const answer = await fetch(path, { method, ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }) });
    const data: unknown = await answer.json();
    return { ok: answer.ok, body: data && typeof data === 'object' ? (data as Record<string, unknown>) : {}, wait: Number(answer.headers.get('retry-after')) || undefined };
  } catch {
    return { ok: false, body: { problem: 'offline' } };
  }
}

let busy = false;
/** Runs one request at a time: a second click does nothing. */
export async function once(work: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  try {
    await work();
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
}
