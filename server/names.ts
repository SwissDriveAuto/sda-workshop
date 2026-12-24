/** The public name of a person: what is allowed, and which names count as the same. */

export const NAME_LENGTH = { min: 2, max: 40 } as const;

/** Names that sound like the workshop itself. Compared by `nameKey`. */
const RESERVED = ['admin', 'administrator', 'anonymous', 'anonymous contributor', 'contributor', 'maintainer', 'moderator', 'reviewer', 'sda workshop', 'support', 'swiss drive auto', 'workshop', 'your map your rules'];

/** Letters of other alphabets, and digits, that look like a Latin letter. */
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  // Cyrillic
  а: 'a', в: 'b', е: 'e', з: '3', і: 'i', ј: 'j', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', ѕ: 's', т: 't', у: 'y', х: 'x', ԁ: 'd', ԛ: 'q', ԝ: 'w',
  // Greek
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', μ: 'm', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'y', χ: 'x',
  // Latin and digits
  ı: 'i', ł: 'l', ø: 'o', '0': 'o', '1': 'i', l: 'i', '5': 's',
};

/**
 * Two names with the same key are the same name: capital letters, accents, spaces, signs and look-alike letters do not
 * count. The marks of other scripts stay, because there they are the vowels.
 */
export const nameKey = (name: string): string =>
  [...name.normalize('NFKD').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]|[^\p{L}\p{M}\p{N}]/gu, '')].map((c) => LOOKS_LIKE[c] ?? c).join('');

const RESERVED_KEYS = new Set(RESERVED.map(nameKey));

export type NameProblem = 'length' | 'characters' | 'address' | 'reserved';

/** The name as it is stored, or what is wrong with it. */
export function checkName(text: string): { name: string; key: string } | { problem: NameProblem } {
  const name = text.normalize('NFC').trim().replace(/ {2,}/g, ' ');
  const length = [...name].length;
  if (length < NAME_LENGTH.min || length > NAME_LENGTH.max) return { problem: 'length' };
  if (name.includes('@') || /:\/\/|www\.|\.\p{L}{2,}(?:$|[\s/])/iu.test(name)) return { problem: 'address' };
  // letters with their accents, digits, spaces and the signs that names have
  if (!/^[\p{L}\p{M}\p{N} .,'’_-]+$/u.test(name) || /\p{M}{3}/u.test(name)) return { problem: 'characters' };
  const key = nameKey(name);
  if (key.length < NAME_LENGTH.min) return { problem: 'characters' };
  if (RESERVED_KEYS.has(key)) return { problem: 'reserved' };
  return { name, key };
}
