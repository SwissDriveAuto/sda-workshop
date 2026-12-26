/** The files of an object whose author deleted the account and did not want the name to stay. */
import type { ObjectFile } from 'your-map-your-rules/tools/object-check';
import { ANONYMOUS } from '../src/object-list.ts';

/** A line that names a holder, with a sign or a year, or with a name after the word: not the words of a licence about copyright. The end is only for a line of the usual length. */
const NOTICE = /^(\W{0,20}(?:copyright\b|©|\(c\))(?:\s|copyright\b|©|\(c\)|\d|[,:–-]|by\b)*)(?=\S)(.{1,300}?)(\.?\s*|\.\s+(?:all rights|licen[cs]ed|released|this|permission)\b.*)$/i;
const names = (start: string, holder: string): boolean => /\d|©|\(c\)/i.test(start) || (/copyright/i.test(start) && !/COPYRIGHT/.test(start) && /^\p{Lu}/u.test(holder));

/**
 * The text of the licence with "Anonymous contributor" in place of the name in `author`. In a model that is all the
 * author's own work, every holder is the author, also under another name. In a changed model of somebody else the
 * other lines stay: the licence of that model asks for them.
 */
export function licenceWithoutName(licence: Uint8Array, { author, sources }: Pick<ObjectFile, 'author' | 'sources'>): Uint8Array {
  const text = new TextDecoder().decode(licence);
  const name = author.trim();
  const own = sources.every(({ use }) => use === 'measure');
  // a whole word, so that a short name changes no other one
  const named = new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[^\p{L}\p{N}\s]/gu, (sign) => `\\u{${sign.codePointAt(0)!.toString(16)}}`)}(?![\\p{L}\\p{N}])`, 'gu');
  const changed = text
    .split('\n')
    .map((line) => {
      const [, start, holder, end] = NOTICE.exec(line.replace(/\r$/, '')) ?? [];
      const notice = start !== undefined && names(start, holder!);
      // a name of a few letters can be a word of the licence
      const without = name && (notice || name.length > 3) ? line.replace(named, ANONYMOUS) : line;
      return without === line && notice && own ? `${start}${ANONYMOUS}${end}${line.endsWith('\r') ? '\r' : ''}` : without;
    })
    .join('\n');
  return changed === text ? licence : new TextEncoder().encode(changed);
}
