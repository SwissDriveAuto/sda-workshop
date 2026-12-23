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

/** Throws when this is not the text of one of the forms. */
export function readForm(body: string): IssueForm {
  const byLabel = new Map(Object.entries(FIELDS).map(([field, label]) => [`### ${label}`, field as Field]));
  const found = new Map<Field, string[]>();
  let lines: string[] | undefined;
  for (const line of body.split(/\r\n|\r|\n/)) {
    const field = byLabel.get(line.trimEnd());
    if (!field) lines?.push(line);
    else if (found.has(field)) throw new Error(`the issue has the heading "${FIELDS[field]}" twice. Keep each field of the form once.`);
    else found.set(field, (lines = []));
  }
  if (!found.has('zip')) throw new Error(`the issue has no field "${FIELDS.zip}". It must be made with the form "New object" or "Better version of an object".`);
  const value = (field: Field): string => {
    const text = (found.get(field) ?? []).join('\n').trim();
    return text === '_No response_' ? '' : text;
  };
  const ticked = new Set([...value('confirm').matchAll(/^- \[[xX]\] (.+)$/gm)].map((m) => m[1]!.trim()));
  return {
    kind: found.has('id') || found.has('better') ? 'better' : 'new',
    fields: Object.fromEntries(Object.keys(FIELDS).map((field) => [field, value(field as Field)])) as Record<Field, string>,
    unticked: CONFIRMATIONS.filter((text) => !ticked.has(text)),
  };
}
