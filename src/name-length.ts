/** The length of a public name, in letters. For the server, which decides (`server/names.ts`), and for the page. */
export const NAME_LENGTH = { min: 2, max: 40 } as const;
/** Of the text of a moderator for the author. */
export const REVIEW_LENGTH = 1000;
/** Of the text of a report. */
export const REPORT_LENGTH = 500;
