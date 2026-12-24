/** Search and filter of the gallery, without the page. */
export interface Entry {
  name: string;
  author: string;
  kind: string;
  /** Empty: no country. */
  country: string;
  /** Only on the page "Needs work": the place (searched too), the level and wish or improve. */
  place?: string | undefined;
  level?: string | undefined;
  need?: string | undefined;
}
export interface Wanted {
  words: string;
  /** Undefined: all. */
  kind?: string | undefined;
  country?: string | undefined;
  level?: string | undefined;
  need?: string | undefined;
}

/** Without capital letters and accents: "Bänkli" is found with "bankli". */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether every word is in the name, the author or the place, and every chosen filter fits. */
export function fits(entry: Entry, { words, ...chosen }: Wanted): boolean {
  const text = fold(`${entry.name} ${entry.author} ${entry.place ?? ''}`);
  return (
    (Object.keys(chosen) as (keyof typeof chosen)[]).every((key) => chosen[key] === undefined || entry[key] === chosen[key]) &&
    fold(words).split(/\s+/).every((word) => text.includes(word))
  );
}
