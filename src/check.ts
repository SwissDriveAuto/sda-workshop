/** The check of a zip as the page needs it. Runs in the worker, and in the tests without one. */
import { checkZip, PACKAGE_LIMITS, type Finding, type ObjectFile, type ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { withOwnRules } from './own-rules.ts';
import { zipWithPlace } from './position.ts';

/** For the page. */
export interface CheckResult {
  problems: Finding[];
  notes: Finding[];
  object?: Pick<ObjectFile, 'name' | 'kind' | 'author' | 'licence' | 'size' | 'real'>;
  /** The same zip with the place that was given, when it had none. */
  placed?: Uint8Array<ArrayBuffer>;
  model?: { triangles: number; materials: number; images: number; bytes: number };
}
/** `largest`: the file has more bytes than this and was not read. */
export type CheckAnswer = CheckResult | { error: 'unreadable' | 'failed' } | { largest: number };

/** `place`: of the version before. A good object that has none takes it over. */
export async function checkFile(file: Blob, place?: ObjectPlace): Promise<CheckAnswer> {
  // before it is read: a file of many gigabytes does not fit into the memory
  if (file.size > PACKAGE_LIMITS.bytes) return { largest: PACKAGE_LIMITS.bytes };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { error: 'unreadable' };
  }
  try {
    const { problems, notes, object, model, files } = withOwnRules(checkZip(bytes));
    // (the standard has no place for a vehicle)
    if (place && object && files && !problems.length && !object.place && object.kind !== 'vehicle') {
      const placed = zipWithPlace(files, place);
      const answer = await checkFile(new Blob([placed]));
      // a place that does not fit to the new object is left out
      if ('problems' in answer && !answer.problems.length) return { ...answer, placed };
    }
    return {
      problems,
      notes,
      ...(object && { object: { name: object.name, kind: object.kind, author: object.author, licence: object.licence, size: object.size, real: object.real } }),
      ...(model && { model: { triangles: model.triangles, materials: model.materials, images: model.images.length, bytes: model.bytes } }),
    };
  } catch {
    return { error: 'failed' };
  }
}
