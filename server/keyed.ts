/** Hashes with the secret of the server as key: without it, nobody can try all codes or all addresses. */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export type Purpose = 'blocked' | 'code' | 'connection-code' | 'connection-key' | 'files' | 'identifier' | 'limit' | 'library' | 'preview' | 'preview-hash';

/** `purpose` keeps the hashes apart: the same text gives another hash for another use. */
export const keyed = (secret: string, purpose: Purpose, text: string): string => createHmac('sha256', secret).update(`${purpose}\0${text}`).digest('base64url');

/** Whether two texts are the same, in a time that does not tell how much of them is. */
export function sameText(a: string, b: string): boolean {
  const key = randomBytes(32);
  const digest = (text: string): Buffer => createHmac('sha256', key).update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}
