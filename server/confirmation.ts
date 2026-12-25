/**
 * What a person confirms for each upload. The number of the wording is kept with the version, so a wording that was
 * used never changes: write a new number, and leave the old one here.
 */
export const CONFIRMATIONS: Readonly<Record<number, readonly string[]>> = {
  1: [
    'It is my own work, or open work that I named as a source.',
    'It is a real thing that stands at a public place.',
    'It shows no private house.',
    'It shows no face, no number plate and no brand that one can read.',
    'Nothing comes from Google Street View or other Google imagery.',
  ],
};
/** The one that the page shows and the server takes. */
export const CONFIRMATION = 1;
