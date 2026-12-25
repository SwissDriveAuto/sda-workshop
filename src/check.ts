/** The check of a zip as the page needs it. Runs in the worker, and in the tests without one. */
import { checkZip, PACKAGE_LIMITS, type Finding, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { withOwnRules } from './own-rules.ts';

/** Words and numbers for the page, no files. */
export interface CheckResult {
  problems: Finding[];
  notes: Finding[];
  object?: Pick<ObjectFile, 'name' | 'kind' | 'author' | 'licence' | 'size' | 'real'>;
  model?: { triangles: number; materials: number; images: number; bytes: number };
}
/** `largest`: the file has more bytes than this and was not read. */
export type CheckAnswer = CheckResult | { error: 'unreadable' | 'failed' } | { largest: number };

export async function checkFile(file: Blob): Promise<CheckAnswer> {
  // before it is read: a file of many gigabytes does not fit into the memory
  if (file.size > PACKAGE_LIMITS.bytes) return { largest: PACKAGE_LIMITS.bytes };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { error: 'unreadable' };
  }
  try {
    const { problems, notes, object, model } = withOwnRules(checkZip(bytes));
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
