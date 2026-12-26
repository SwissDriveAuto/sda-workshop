/** Sends a zip: an address from the server, the file to the storage, and the check there. */
import type { Finding } from 'your-map-your-rules/tools/object-check';
import type { Answer } from './account-text.ts';
import { send } from './request.ts';

/** The draft, or what the check of the server found, or a refusal. */
export type Sent = { object: string } | { problems: Finding[]; notes: Finding[] } | { answer: Answer };

/** How often it asks for the check, counted apart: `busy` for as long as one can take. */
const TRIES: Readonly<Record<string, number>> = { busy: 30, offline: 6 };
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendZip(file: Blob, confirmation: number, object: string | undefined, waitMs = 2000): Promise<Sent> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { answer: { ok: false, body: { problem: 'unreadable' } } };
  }
  const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const place = await send('POST', '/api/uploads', { bytes: bytes.byteLength, sha256, confirmation, ...(object ? { object } : {}) });
  if (!place.ok) return { answer: place };
  const { id, url, headers } = place.body as { id: string; url: string; headers: Record<string, string> };
  try {
    const put = await fetch(url, { method: 'PUT', headers, body: bytes });
    if (!put.ok) return { answer: { ok: false, body: { problem: 'storage' } } };
  } catch {
    return { answer: { ok: false, body: { problem: 'offline' } } };
  }
  // the same question gets the same answer, so it can be asked again after a broken connection
  const tries: Record<string, number> = {};
  for (;;) {
    const checked = await send('POST', '/api/uploads/check', { id });
    if (checked.ok) return { object: String(checked.body.object) };
    if (checked.body.report) return checked.body.report as { problems: Finding[]; notes: Finding[] };
    const problem = String(checked.body.problem);
    tries[problem] = (tries[problem] ?? 0) + 1;
    if (tries[problem] >= (TRIES[problem] ?? 0)) return { answer: checked };
    await pause(waitMs);
  }
}
