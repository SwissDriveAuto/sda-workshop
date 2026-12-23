/**
 * The result of a check run, as the workflow of a pull request hands it to the workflow that comments. The second one
 * treats it as data from a stranger, so this file has the limits and the strict reader. No imports: the privileged job
 * runs without installed packages and without the engine.
 */
export const RESULT_FORMAT = 'ymyr-object-check';
export const RESULT_VERSION = 1;
export const RESULT_FILE = 'result.json';

export const LIMITS = {
  /** Objects checked in one run; more are a failure. */
  objects: 50,
  /** Problems kept of one object. */
  problems: 10,
  folder: 100,
  text: 600,
  /** Of the result file, and of the artifact that carries it. */
  bytes: 4 * 1024 * 1024,
} as const;

export interface Problem {
  where: string;
  problem: string;
  fix: string;
}
export interface ObjectResult {
  folder: string;
  problems: Problem[];
  /** Problems left out. */
  more: number;
}
export interface CheckResult {
  format: typeof RESULT_FORMAT;
  version: typeof RESULT_VERSION;
  objects: ObjectResult[];
  /** Objects that were not checked, because there are too many. */
  more: number;
}

/** Text from a file as one short line: no control characters, and no command for the log of GitHub. */
export const oneLine = (text: string, max: number = LIMITS.text): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?').replaceAll('##[', '## [').slice(0, max);

export const passed = ({ objects, more }: CheckResult): boolean => more === 0 && objects.every((o) => o.problems.length === 0 && o.more === 0);

const invalid = (): never => {
  throw new Error('the result file is not valid');
};

/** An object with exactly these fields. */
function fields<K extends string>(value: unknown, keys: readonly K[]): Record<K, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid();
  if (Object.keys(value).sort().join() !== [...keys].sort().join()) return invalid();
  return value as Record<K, unknown>;
}
const list = <T>(value: unknown, max: number, item: (v: unknown) => T): T[] => (Array.isArray(value) && value.length <= max ? value.map(item) : invalid());
const string = (value: unknown, max: number): string => (typeof value === 'string' && value.length <= max ? value : invalid());
const count = (value: unknown): number => (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 1_000_000 ? (value as number) : invalid());

/** Reads a result file of a stranger; throws when anything is not as the check writes it. */
export function parseResult(text: string): CheckResult {
  if (Buffer.byteLength(text) > LIMITS.bytes) invalid();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    invalid();
  }
  const result = fields(json, ['format', 'version', 'objects', 'more']);
  if (result.format !== RESULT_FORMAT || result.version !== RESULT_VERSION) invalid();
  return {
    format: RESULT_FORMAT,
    version: RESULT_VERSION,
    more: count(result.more),
    objects: list(result.objects, LIMITS.objects, (value) => {
      const object = fields(value, ['folder', 'problems', 'more']);
      return {
        folder: string(object.folder, LIMITS.folder),
        more: count(object.more),
        problems: list(object.problems, LIMITS.problems, (v) => {
          const p = fields(v, ['where', 'problem', 'fix']);
          return { where: string(p.where, LIMITS.text), problem: string(p.problem, LIMITS.text), fix: string(p.fix, LIMITS.text) };
        }),
      };
    }),
  };
}
