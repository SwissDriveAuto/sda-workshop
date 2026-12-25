/** Writes the guide for AIs and llms.txt (guide/), the guide with the numbers of the engine's standard. Runs in the build and in the tests, not on the page. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  KINDS,
  LICENCES,
  LV95,
  MAX_FOOT,
  MAX_SHAPES,
  MAX_SIDE,
  MAX_TEXT,
  OBJECT_FORMAT,
  OBJECT_VERSION,
  OWN_WORK,
  PACKAGE_LIMITS,
  SOURCE_USES,
  type ModelKind,
  type ModelLimits,
} from 'your-map-your-rules/tools/object-check';
import { bytesText } from './bytes.ts';
import { t } from './i18n.ts';
import { KIND_TEXT, OFFERED_KINDS } from './kinds.ts';

export const GUIDE_FOLDER = path.join(import.meta.dirname, '..', 'guide');

const code = (id: string): string => `\`${id}\``;
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
const kinds = OFFERED_KINDS.map((kind): [ModelKind, ModelLimits] => [kind, KINDS[kind]]);

const SLOTS: Readonly<Record<string, () => string>> = {
  format: () => OBJECT_FORMAT,
  version: () => String(OBJECT_VERSION),
  packageBytes: () => bytesText(PACKAGE_LIMITS.bytes),
  packageFiles: () => String(PACKAGE_LIMITS.files),
  maxFoot: () => String(MAX_FOOT),
  maxSide: () => String(MAX_SIDE),
  maxShapes: () => String(MAX_SHAPES),
  maxName: () => String(MAX_TEXT.name),
  maxAuthor: () => String(MAX_TEXT.author),
  lv95East: () => LV95.e.join(' to '),
  lv95North: () => LV95.n.join(' to '),
  sourceUses: () => SOURCE_USES.map(code).join(', '),
  ownWork: () => OWN_WORK.map(code).join(' or '),
  kinds: () =>
    table(
      ['`kind`', 'For', 'Triangles', 'Materials', 'Images', 'Longest side of an image', '`model.glb`'],
      kinds.map(([kind, limits]) => [
        code(kind),
        t(KIND_TEXT[kind]),
        String(limits.triangles),
        String(limits.materials),
        String(limits.images),
        `${limits.imageSide} px`,
        bytesText(limits.bytes),
      ]),
    ),
  licences: () =>
    table(
      ['`licence`', 'Names the author', 'Keeps its licence', 'Needs its text'],
      Object.entries(LICENCES).map(([id, { credit, shareAlike, text, data }]) => [code(id) + (data ? ' (only for a source, never for your model)' : ''), ...[credit, shareAlike, text].map((yes) => (yes ? 'yes' : 'no'))]),
    ),
  pythonLimits: () => kinds.map(([kind, { triangles, materials, bytes }]) => `    "${kind}": (${triangles}, ${materials}, ${bytes}),`).join('\n'),
  script: () => fill(readFileSync(path.join(GUIDE_FOLDER, 'make.py'), 'utf8').trimEnd()),
};

const fill = (template: string): string =>
  template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const slot = Object.hasOwn(SLOTS, name) ? SLOTS[name] : undefined;
    if (!slot) throw new Error(`the guide has an unknown slot: ${name}`);
    return slot();
  });

/** The short list of links for AIs (llmstxt.org). `uploads`: people can send an object on the site. */
export const renderLlms = (uploads: boolean): string => readFileSync(path.join(GUIDE_FOLDER, 'llms.txt'), 'utf8').replace('{{sending}}', () => t(uploads ? 'llmsSendOn' : 'llmsSendOff'));
export const renderGuide = (): string => fill(readFileSync(path.join(GUIDE_FOLDER, 'object-guide.md'), 'utf8'));
