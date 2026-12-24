/**
 * Reads the text of an issue that was made with the forms in .github/ISSUE_TEMPLATE/. The writer can change that text
 * freely, so it is data of a stranger. The labels here are those of the forms; a test keeps them equal.
 */

export const FIELDS = {
  id: 'Id of the object',
  better: 'What is better',
  zip: 'Zip of the object',
  credit: 'Name for the credits',
  licence: 'Licence',
  sources: 'Own work or sources',
  real: 'Real thing at a public place',
  confirm: 'What you confirm',
} as const;
export type Field = keyof typeof FIELDS;

export const REAL_YES = 'Yes, it really stands at a public place';
export const REAL_NO = 'No, it is invented';

export const CONFIRMATIONS: readonly string[] = [
  'It is my own work, or open work that I named above.',
  'It shows no private house.',
  'It shows no face, no number plate and no brand that one can read.',
  'Nothing comes from Google Street View or other Google imagery.',
  'I know that my account name and this issue are public.',
];

export interface IssueForm {
  /** A better version of an object has the field with its id. */
  kind: 'new' | 'better';
  /** The text of each field; '' when it is not there or has no answer. */
  fields: Readonly<Record<Field, string>>;
  /** The confirmations that are not ticked. */
  unticked: readonly string[];
}

/**
 * The text below each heading of a form, by the field: '' when it has no answer, nothing when the heading is not there.
 * Throws when a heading is there twice.
 */
function sections<F extends string>(body: string, labels: Readonly<Record<F, string>>): Partial<Record<F, string>> {
  const byLabel = new Map((Object.keys(labels) as F[]).map((field) => [`### ${labels[field]}`, field]));
  const found = new Map<F, string[]>();
  let lines: string[] | undefined;
  for (const line of body.split(/\r\n|\r|\n/)) {
    const field = byLabel.get(line.trimEnd());
    if (!field) lines?.push(line);
    else if (found.has(field)) throw new Error(`the issue has the heading "${labels[field]}" twice. Keep each field of the form once.`);
    else found.set(field, (lines = []));
  }
  return Object.fromEntries(
    [...found].map(([field, text]) => {
      const value = text.join('\n').trim();
      return [field, value === '_No response_' ? '' : value];
    }),
  ) as Partial<Record<F, string>>;
}

/** Throws when this is not the text of one of the forms. */
export function readForm(body: string): IssueForm {
  const found = sections<Field>(body, FIELDS);
  if (found.zip === undefined) throw new Error(`the issue has no field "${FIELDS.zip}". It must be made with the form "New object" or "Better version of an object".`);
  const value = (field: Field): string => found[field] ?? '';
  const ticked = new Set([...value('confirm').matchAll(/^- \[[xX]\] (.+)$/gm)].map((m) => m[1]!.trim()));
  return {
    kind: found.id !== undefined || found.better !== undefined ? 'better' : 'new',
    fields: Object.fromEntries(Object.keys(FIELDS).map((field) => [field, value(field as Field)])) as Record<Field, string>,
    unticked: CONFIRMATIONS.filter((text) => !ticked.has(text)),
  };
}

/** The forms "Wish for a missing object" and "An object needs work" (tools/needs/). Both have the same fields. */
export const NEED_FIELDS = {
  what: 'What',
  place: 'Place',
  country: 'Country',
  kind: 'Kind',
  level: 'Level',
  size: 'Size in metres',
  why: 'Why',
  sources: 'Open sources',
  confirm: 'What you confirm',
} as const;
export type NeedField = keyof typeof NEED_FIELDS;

export const NEED_CONFIRMATIONS: readonly string[] = [
  'It is a public object that everybody can see.',
  'It is not a private house.',
  'Nothing here comes from Google Street View or other Google imagery.',
  'I know that my account name and this issue are public.',
];

/** Throws when this is not the text of one of these two forms. */
export function readNeedForm(body: string): Readonly<Record<NeedField, string>> {
  const found = sections<NeedField>(body, NEED_FIELDS);
  if (found.what === undefined) throw new Error(`the issue has no field "${NEED_FIELDS.what}"`);
  return Object.fromEntries(Object.keys(NEED_FIELDS).map((field) => [field, found[field as NeedField] ?? ''])) as Record<NeedField, string>;
}
