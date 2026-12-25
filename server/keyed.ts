/** Hashes with the secret of the server as key: without it, nobody can try all codes or all addresses. */
import { createHmac } from 'node:crypto';

export type Purpose = 'blocked' | 'code' | 'files' | 'identifier' | 'limit' | 'library';

/** `purpose` keeps the hashes apart: the same text gives another hash for another use. */
export const keyed = (secret: string, purpose: Purpose, text: string): string => createHmac('sha256', secret).update(`${purpose}\0${text}`).digest('base64url');
