/** Search and filter of the gallery, without the page. */
export interface Entry {
  name: string;
  author: string;
  kind: string;
  /** Empty: no country. */
  country: string;
}
export interface Wanted {
  words: string;
  /** Undefined: all. */
  kind?: string | undefined;
  country?: string | undefined;
}

/** Without capital letters and accents: "Bänkli" is found with "bankli". */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether every word is in the name or the author, and the kind and the country are the right ones. */
export function fits(entry: Entry, { words, kind, country }: Wanted): boolean {
  const text = `${fold(entry.name)} ${fold(entry.author)}`;
  return (
    (kind === undefined || entry.kind === kind) &&
    (country === undefined || entry.country === country) &&
    fold(words).split(/\s+/).every((word) => text.includes(word))
  );
}
