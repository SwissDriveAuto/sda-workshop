import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkZip } from 'your-map-your-rules/tools/object-check';
import { readCoordinates, readPosition, zipWithPlace } from './position.ts';

const BENCH = path.join(import.meta.dirname, '..', 'objects', 'park-bench');
const files = (): Map<string, Uint8Array> => new Map(['object.json', 'model.glb'].map((name) => [name, new Uint8Array(readFileSync(path.join(BENCH, name)))]));

test('the text that the game copies, and its link alone', () => {
  const position = { at: [2600000, 1200000], heading: 85 };
  for (const text of [
    'E 2600000 N 1200000 · 540 m · heading 85° · https://game.example.test/?at=2600000,1200000,2,85',
    'https://game.example.test/?at=2600000,1200000,2,85',
    ' https://game.example.test/play?map=x&at=2600000%2C1200000%2C2%2C85&more=1#here ',
  ]) assert.deepEqual(readPosition(text), position, text);
  assert.deepEqual(readPosition('?at=2600000.126,1200000'), { at: [2600000.13, 1200000], heading: 0 });
  assert.equal((readPosition('?at=2600000,1200000,2,-90') as { heading: number }).heading, 270);
  assert.equal((readPosition('?at=2600000,1200000,2,360') as { heading: number }).heading, 0);
});

test('anything else is refused, and a place outside of the map with its own answer', () => {
  for (const text of ['', 'a bench in the park', '?at=', '?at=2600000', '?at=a,b', '?at=1e999,1200000', '?at=2600000,1200000,2,85,1', '?at=%E0%A4%A,1', '?at=2600000,1200000<script>']) assert.equal(readPosition(text), 'unreadable', text);
  for (const text of ['?at=0,0', '?at=1200000,2600000', '?at=2600000,1500000', '?at=600000,200000']) assert.equal(readPosition(text), 'outside', text);
});

test('the coordinates of the map, however they are written', () => {
  for (const text of ['2600000, 1200000', "2'600'000.00, 1'200'000.00", ' 2’600’000 1’200’000 ', '2 600 000 1 200 000', '2 600 000, 1 200 000', '2600000/1200000', "E 2'600'000 N 1'200'000", 'CH1903+ / LV95: 2600000.001, 1200000']) assert.deepEqual(readCoordinates(text), [2600000, 1200000], text);
  assert.deepEqual(readCoordinates("2'600'000.126, 1'200'000.5"), [2600000.13, 1200000.5]);
});

test('coordinates of another system, in the other order or outside, and no coordinates', () => {
  for (const text of ['46.95108, 7.43864', '600000, 200000', '1200000, 2600000', "600'000.00, 200'000.00", '-2600000, 1200000']) assert.equal(readCoordinates(text), 'system', text);
  for (const text of ['2000000, 1200000', '2600000, 1500000']) assert.equal(readCoordinates(text), 'outside', text);
  for (const text of ['', '2600000', 'the park', '2600000, 1200000, 540', '26000001200000', "46° 57' 3.9\" N, 7° 26' 19.1\" E", '?at=2600000,1200000,2,85', '2600000, 1200000<script>']) assert.equal(readCoordinates(text), 'unreadable', text);
});

test('the zip with the place passes the check, and only the place is different', () => {
  const before = files();
  before.set('source/note.txt', new TextEncoder().encode('a note'));
  const { problems, object, files: after } = checkZip(zipWithPlace(before, { at: [2600000, 1200000], heading: 85 }));
  assert.deepEqual(problems, []);
  assert.deepEqual([object!.real, object!.place], [true, { map: 'lv95', at: [2600000, 1200000], heading: 85 }]);
  const { real, place, ...rest } = object!;
  const { real: _, ...old } = JSON.parse(new TextDecoder().decode(files().get('object.json'))) as Record<string, unknown>;
  assert.deepEqual(rest, old);
  for (const name of ['model.glb', 'source/note.txt']) assert.deepEqual(after!.get(name), before.get(name));

  // a second time: the place moves, and the rest of it stays
  const more = new Map(after!);
  more.set('object.json', new TextEncoder().encode(JSON.stringify({ ...rest, real, place: { ...place, height: 500 } })));
  assert.deepEqual(checkZip(zipWithPlace(more, { at: [2600010, 1200000], heading: 0 })).object!.place, { map: 'lv95', at: [2600010, 1200000], heading: 0, height: 500 });
});
