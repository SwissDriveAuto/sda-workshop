/**
 * What the workshop looks at beside the standard of the engine, for an object that passes it: what a release cannot
 * take, and what the maker of a model may not want to publish. The same in the browser, on the server and for `objects/`.
 */
import { LICENCE_TXT, MODEL_GLB, OBJECT_JSON, type Finding, type ObjectReport } from 'your-map-your-rules/tools/object-check';
import { bytesText } from './bytes.ts';

export const OWN_LIMITS = {
  /** Of LICENSE.txt, bytes. */
  licenceText: 64 * 1024,
  /** Of the fields in the index of a release, signs. Lists in lists grow there: each line begins with as many spaces as it is deep. */
  fields: 128 * 1024,
} as const;

/** Whether the index of a release has room for these fields. */
export function fitsIndex(fields: object): boolean {
  try {
    return JSON.stringify(fields, null, 2).length <= OWN_LIMITS.fields;
  } catch {
    return false; // too deep, or too long for a text
  }
}

/** One sign before the @ is enough, and keeps the time in step with the length of the text. */
const MAIL = /[^\s@<>"]@[^\s@<>"]+\.\p{L}{2,}/u;
/** The folder of a person on a computer. */
const HOME = /(?:\b[a-z]:[\\/]+users|\/(?:home|users))[\\/]+[^\\/\s"]/i;
/** Where images keep what a camera or a program wrote about them: EXIF and XMP. */
const PHOTO_DATA = /Exif\0\0|eXIf|EXIF|XMP |http:\/\/ns\.adobe\.com\/xap|XML:com\.adobe\.xmp/;

/** The report of the engine, with the findings of the workshop. */
export function withOwnRules(report: ObjectReport): ObjectReport {
  const { object, files } = report;
  if (!object || !files) return report;
  const problems: Finding[] = [];
  const problem = (rule: Finding['rule'], where: string, text: string, fix: string): void => void problems.push({ rule, where, problem: text, fix });
  const licence = files.get(LICENCE_TXT)?.byteLength ?? 0;
  if (licence > OWN_LIMITS.licenceText) problem('licence', LICENCE_TXT, `it has ${bytesText(licence)}, more than ${bytesText(OWN_LIMITS.licenceText)}`, 'Put only the text of the licence and its copyright line into it.');
  if (!fitsIndex(object)) problem('json', OBJECT_JSON, 'its lists are too long or too deep', 'Keep only the fields of the standard.');
  for (const field of ['name', 'author'] as const) if (MAIL.test(object[field])) problem(field, `${OBJECT_JSON}: ${field}`, 'it has an e-mail address, and everybody could read it for ever', 'Write a name without an address. It can be an invented one.');
  if (problems.length) return { problems, notes: report.notes };
  return { ...report, notes: [...report.notes, ...privateData(files.get(MODEL_GLB)!)] };
}

/** What a program or a camera left in the model. Everybody who loads it can read this. Only notes: a person must look. */
function privateData(glb: Uint8Array): Finding[] {
  const notes: Finding[] = [];
  const note = (problem: string, fix: string): void => void notes.push({ rule: 'content', where: MODEL_GLB, problem, fix });
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonEnd = 20 + view.getUint32(12, true);
  // (the check has read it already)
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, jsonEnd))) as { asset: { copyright?: unknown }; images?: { bufferView: number }[]; bufferViews?: { byteOffset?: number; byteLength: number }[] };
  const texts = textsIn(json);
  if (texts.some((text) => MAIL.test(text))) note('it has an e-mail address in its hidden texts', 'Remove it in the program that made the model, and export again.');
  if (texts.some((text) => HOME.test(text))) note('it has the name of a folder of your computer in its hidden texts, often with your name', 'Remove it in the program that made the model (custom properties, names), and export again.');
  if (json.asset.copyright) note('it names its author in a hidden text ("copyright")', 'Nothing to do when this name may be public. It stays also when you take your name out of the credits.');
  const latin = new TextDecoder('latin1');
  const photo = json.images?.some(({ bufferView }) => {
    const { byteOffset = 0, byteLength } = json.bufferViews![bufferView]!;
    return PHOTO_DATA.test(latin.decode(glb.subarray(jsonEnd + 8 + byteOffset, jsonEnd + 8 + byteOffset + byteLength)));
  });
  if (photo) note('an image in it has the data of a photo, which can name the place and the camera', 'Save the image again without metadata (EXIF, XMP), and export again.');
  return notes;
}

/** All texts of a JSON value, with the names of its fields, however deep. */
function textsIn(value: unknown): string[] {
  const texts: string[] = [];
  const open: unknown[] = [value];
  while (open.length) {
    const one = open.pop();
    if (typeof one === 'string') texts.push(one);
    else if (typeof one === 'object' && one !== null) {
      for (const [name, inside] of Object.entries(one)) {
        if (!Array.isArray(one)) texts.push(name);
        open.push(inside);
      }
    }
  }
  return texts;
}
