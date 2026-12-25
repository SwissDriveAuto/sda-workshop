/** The place of a real object, from the text that the game copies, as a new object.json in the zip. */
import { zipSync } from 'fflate';
import { LV95, MODEL_GLB, OBJECT_JSON, type ObjectFile, type ObjectPlace } from 'your-map-your-rules/tools/object-check';

export interface Position {
  at: readonly [east: number, north: number];
  /** Degrees from north, clockwise. */
  heading: number;
}
const between = (value: number, [min, max]: readonly [number, number]): boolean => value >= min && value <= max;

/** The link of the game (`?at=east,north,height,heading`), alone or in the text that its copy icon gives. `outside`: a place, but not in Switzerland. */
export function readPosition(text: string): Position | 'unreadable' | 'outside' {
  const link = /[?&]at=([^&#\s]*)/i.exec(text)?.[1];
  // (URLSearchParams never throws, also when the text is no good encoding)
  const parts = (new URLSearchParams(`at=${link ?? ''}`).get('at') ?? '').split(',');
  if (parts.length < 2 || parts.length > 4 || !parts.every((part) => /^-?\d{1,9}(\.\d{1,9})?$/.test(part))) return 'unreadable';
  const [east, north, , heading = 0] = parts.map(Number) as [number, number, number?, number?];
  if (!between(east, LV95.e) || !between(north, LV95.n)) return 'outside';
  return { at: [Math.round(east * 100) / 100, Math.round(north * 100) / 100], heading: ((heading % 360) + 360) % 360 };
}

/** A number as a map writes it: 2600000, 2'600'000.12 or 2 600 000. */
const NUMBER = String.raw`-?\d{1,3}(?:['’ \u00a0\u202f]\d{3})+(?:\.\d{1,9})?|-?\d{1,9}(?:\.\d{1,9})?`;
const PAIR = new RegExp(String.raw`^\s*(?:(?:CH1903\+\s*/\s*)?LV95:?\s*)?(?:E\s*)?(${NUMBER})\s*[\s,;/]\s*(?:N\s*)?(${NUMBER})\s*$`, 'i');
const swiss = (value: number, first: number): boolean => Math.trunc(value / 1_000_000) === first;

/** Two numbers alone, as map.geo.admin.ch shows them (LV95). They have no direction. `system`: numbers of another system, or in the other order. */
export function readCoordinates(text: string): Position['at'] | 'unreadable' | 'outside' | 'system' {
  const pair = PAIR.exec(text);
  if (!pair) return 'unreadable';
  const [east, north] = pair.slice(1).map((part) => Number(part.replace(/['’\s]/g, ''))) as [number, number];
  if (!swiss(east, 2) || !swiss(north, 1)) return 'system';
  if (!between(east, LV95.e) || !between(north, LV95.n)) return 'outside';
  return [Math.round(east * 100) / 100, Math.round(north * 100) / 100];
}

/** The same files with the place in object.json: a position, or the whole place of another version. Everything else in the file stays, also what a landmark says about buildings. */
export function zipWithPlace(files: ReadonlyMap<string, Uint8Array>, position: Position | ObjectPlace): Uint8Array<ArrayBuffer> {
  const object = JSON.parse(new TextDecoder().decode(files.get(OBJECT_JSON))) as ObjectFile;
  const placed: ObjectFile = { ...object, real: true, place: { ...object.place, map: 'lv95', ...position } };
  const all = new Map([...files, [OBJECT_JSON, new TextEncoder().encode(`${JSON.stringify(placed, null, 2)}\n`)]]);
  // a script can be packed well, a model hardly
  return zipSync(Object.fromEntries([...all].map(([path, bytes]) => [path, [bytes, { level: path === MODEL_GLB ? 1 : 6 }] as const])) as Parameters<typeof zipSync>[0]);
}
