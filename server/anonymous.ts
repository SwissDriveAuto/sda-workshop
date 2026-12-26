/** The text of the licence of an object whose author deleted the account and did not want the name to stay. */
import type { ObjectFile } from 'your-map-your-rules/tools/object-check';
import { ANONYMOUS } from '../src/object-list.ts';
import { OWN_LIMITS } from '../src/own-rules.ts';

type Credits = Pick<ObjectFile, 'author' | 'licence' | 'sources'>;

/** The short notices of Creative Commons, for the licences that the standard takes for own work (`OWN_WORK`). Who gives up all rights has no copyright line. */
const NOTICES: Readonly<Record<string, (year: number) => string>> = {
  'CC-BY-4.0': (year) => `Copyright (c) ${year} ${ANONYMOUS}\n\nThis work is licensed under the Creative Commons Attribution 4.0 International License.\nTo view a copy of this license, visit https://creativecommons.org/licenses/by/4.0/\n`,
  'CC0-1.0': () => `To the extent possible under law, ${ANONYMOUS} has waived all copyright and related or neighboring rights to this work.\nTo view a copy of this dedication, visit https://creativecommons.org/publicdomain/zero/1.0/\n`,
};

/** For a model that is all the author's own work: a new text, so nothing that the author wrote is in it. Undefined for a model made from others. `year`: of the version. */
export function ownLicence({ licence, sources }: Credits, year: number): Uint8Array | undefined {
  const notice = sources.every(({ use }) => use === 'measure') && Object.hasOwn(NOTICES, licence) ? NOTICES[licence] : undefined;
  return notice && new TextEncoder().encode(notice(year));
}

// The bytes are read one by one (latin1), so that every other line stays as it is: a sign of UTF-8 is two or three letters here
const HOLDER_BEFORE = /^(?:ï»¿)?\s*(?:copyright\b|Â?©|\(c\))(?:copyright\b|Â?©|\(c\)|by\b|\d|[\s,:Â-]|â\x80\x93)*$/i;
const HOLDER_AFTER = /^\.?(?:\s+all rights reserved\.?)?\s*$/i;

/**
 * For a model made from others, whose licence asks for the lines of their holders: only a copyright line whose whole
 * holder is the author changes. All other lines stay, also with the name in another form. The file stays as it is when
 * a source has an author with the same name, whose line it can be, and when the text would get too long for a release.
 */
export function licenceWithoutHolder(file: Uint8Array, { author, sources }: Credits): Uint8Array {
  const name = author.trim();
  if (!name || sources.some((source) => source.author?.trim() === name)) return file;
  const holder = Buffer.from(name).toString('latin1');
  const text = Buffer.from(file).toString('latin1');
  const changed = text
    .split('\n')
    .map((line) => {
      const at = line.lastIndexOf(holder);
      if (at < 0) return line;
      const [before, after] = [line.slice(0, at), line.slice(at + holder.length)];
      // "(c)" alone is also the third point of a list
      const notice = HOLDER_BEFORE.test(before) && /\s$|©$/.test(before) && /copyright|©|\d/i.test(before);
      return notice && HOLDER_AFTER.test(after) ? `${before}${ANONYMOUS}${after}` : line;
    })
    .join('\n');
  return changed === text || changed.length > OWN_LIMITS.licenceText ? file : Buffer.from(changed, 'latin1');
}
