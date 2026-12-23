import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { DirectionalLight, PerspectiveCamera, Scene, Texture } from 'three';
import { checkModel } from '../../upstream/tools/object/model.ts';
import { loadModel } from '../../src/model.ts';
import { decodeImage, drawObject, PICTURE } from './object.ts';
import { decodePng, encodePng, type Pixels } from './png.ts';
import { render } from './render.ts';
import { block, makeGlb, wall, wallUv, type Part } from './testing.ts';

const plain = (r: number, g: number, b: number, a = 1, more: object = {}): object => ({ pbrMetallicRoughness: { baseColorFactor: [r, g, b, a], metallicFactor: 0 }, ...more });
const buffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

/** Looks at the model from the front, 4 x 4 m around 0, 0, with a light of full strength from the camera. */
async function look(parts: readonly Part[], images: Parameters<typeof makeGlb>[1] = [], options: Parameters<typeof render>[4] = {}): Promise<(x: number, y: number) => number[]> {
  const model = await loadModel(buffer(makeGlb(parts, images)), async (bytes, type) => new Texture(decodeImage(bytes, type)));
  const camera = new PerspectiveCamera((Math.atan(2 / 10) * 360) / Math.PI, 1, 1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const light = new DirectionalLight(0xffffff, Math.PI);
  light.position.set(0, 0, 1);
  const { data, width } = render(new Scene().add(light, model), camera, 40, 40, options);
  return (x, y) => {
    const at = (Math.floor((2 - y) * 10) * width + Math.floor((x + 2) * 10)) * 4;
    return [...data.subarray(at, at + 4)];
  };
}

test('a surface has its colour, size and place, and the rest is empty', async () => {
  const at = await look([{ corners: wall(-1, 0, 1, 1), material: plain(1, 0, 0) }]);
  assert.deepEqual(at(0, 0.5), [255, 0, 0, 255]);
  for (const [x, y] of [[-0.95, 0.05], [0.95, 0.95]] as const) assert.deepEqual(at(x, y), [255, 0, 0, 255]);
  for (const [x, y] of [[-1.05, 0.5], [1.05, 0.5], [0, 1.05], [0, -0.05]] as const) assert.deepEqual(at(x, y), [0, 0, 0, 0], `${x} ${y}`);
});

test('what is nearer hides what is behind it, in any order', async () => {
  const near = { corners: wall(-1, -1, 0, 1, 1), material: plain(0, 1, 0) };
  const far = { corners: wall(-1, -1, 1, 1, -1), material: plain(0, 0, 1) };
  for (const parts of [[near, far], [far, near]]) {
    const at = await look(parts);
    assert.deepEqual(at(-0.5, 0), [0, 255, 0, 255]);
    assert.deepEqual(at(0.5, 0), [0, 0, 255, 255]);
  }
});

test('a back is drawn only when the material has two sides', async () => {
  const back = wall(1, -1, -1, 1);
  assert.deepEqual((await look([{ corners: back, material: plain(1, 1, 1) }]))(0, 0), [0, 0, 0, 0]);
  assert.deepEqual((await look([{ corners: back, material: plain(1, 1, 1, 1, { doubleSided: true }) }]))(0, 0), [255, 255, 255, 255]);
});

test('a surface that looks away from the light is darker', async () => {
  const at = await look([{ corners: [-1, -1, 1, 1, -1, 1, 1, 1, -1, -1, -1, 1, 1, 1, -1, -1, 1, -1], material: plain(1, 1, 1) }]);
  // 45 degrees: 0.707 of the light, in the numbers of a screen
  assert.ok(Math.abs(at(0, 0)[0]! - 219) <= 1, String(at(0, 0)));
});

test('one looks through a transparent surface, whatever comes first in the file', async () => {
  const glass = { corners: wall(-1, -1, 1, 1, 1), material: plain(1, 0, 0, 0.5, { alphaMode: 'BLEND' }) };
  const wallBehind = { corners: wall(-1, -1, 0, 1), material: plain(0, 0, 1) };
  for (const parts of [[glass, wallBehind], [wallBehind, glass]]) {
    const at = await look(parts);
    assert.deepEqual(at(-0.5, 0), [188, 0, 188, 255]);
    assert.deepEqual(at(0.5, 0), [255, 0, 0, 128]);
  }
});

test('nothing below the ground is drawn', async () => {
  const at = await look([{ corners: wall(-1, -1, 1, 1), material: plain(1, 1, 1) }], [], { ground: 0 });
  assert.equal(at(0, 0.5)[3], 255);
  assert.equal(at(0, -0.5)[3], 0);
});

/** Four pixels: red and green, below them blue and white. */
const FOUR: Pixels = { width: 2, height: 2, data: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255) };
const textured = { pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } };

test('an image in the model lies the right way round', async () => {
  const at = await look([{ corners: wall(-1, -1, 1, 1), uv: wallUv, material: textured }], [{ bytes: encodePng(FOUR), mimeType: 'image/png' }]);
  assert.deepEqual([at(-0.5, 0.5), at(0.5, 0.5), at(-0.5, -0.5), at(0.5, -0.5)].map((c) => c.slice(0, 3)), [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]);
});

test('an image that cannot be read gives a grey, and no error', async () => {
  const broken = encodePng(FOUR).subarray(0, 40);
  for (const image of [{ bytes: broken, mimeType: 'image/png' }, { bytes: Uint8Array.of(255, 216, 1), mimeType: 'image/jpeg' }, { bytes: new Uint8Array(30), mimeType: 'image/webp' }]) {
    const at = await look([{ corners: wall(-1, -1, 1, 1), uv: wallUv, material: textured }], [image]);
    assert.deepEqual(at(0, 0), [190, 190, 190, 255], image.mimeType);
  }
  // more pixels than its header says do not fill the memory
  const bomb = Buffer.from(encodePng({ width: 1, height: 1, data: new Uint8Array(4) }));
  const data = deflateSync(new Uint8Array(1 << 24));
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write('IDAT', 4, 'latin1');
  chunk.set(data, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  assert.throws(() => decodePng(Buffer.concat([bomb.subarray(0, 33), chunk])));
});

test('a JPEG is read', () => {
  const data = Buffer.alloc(16 * 16 * 4, Buffer.from([200, 100, 50, 255]));
  const { width, height, data: read } = decodeImage(jpeg.encode({ width: 16, height: 16, data }, 95).data, 'image/jpeg');
  assert.deepEqual([width, height], [16, 16]);
  [200, 100, 50].forEach((v, k) => assert.ok(Math.abs(read[k]! - v) < 6));
});

test('a PNG is the same after writing and reading', () => {
  const data = Uint8Array.from({ length: 31 * 17 * 4 }, (_, i) => (i * i * 7 + (i >> 3)) & 255);
  assert.deepEqual(decodePng(encodePng({ width: 31, height: 17, data })), { width: 31, height: 17, data });
});

test('a landmark of the largest size is drawn in time, and always the same', async () => {
  // 30,000 triangles: 2500 blocks in a round tower
  const corners = Array.from({ length: 2500 }, (_, i) => {
    const [ring, turn] = [Math.floor(i / 50), ((i % 50) / 50) * 2 * Math.PI];
    return block(1, 1, 1).map((v, k) => v + [8 * Math.cos(turn), ring, 8 * Math.sin(turn)][k % 3]!);
  }).flat();
  const glb = makeGlb([{ corners, material: plain(0.6, 0.5, 0.4) }]);
  const started = performance.now();
  const first = await drawObject(glb);
  const took = performance.now() - started;
  assert.ok(took < 5000, `${took} ms`); // (a loose limit: the computer of the test can be busy)
  assert.deepEqual(await drawObject(glb), first);
  const { width, height, data } = decodePng(first.alone)!;
  assert.deepEqual({ width, height }, { ...PICTURE });
  // it fills the height of the picture, with some air around it
  const rows = Array.from({ length: height }, (_, y) => data.subarray(y * width * 4, (y + 1) * width * 4).some((v) => v > 0));
  assert.ok(!rows[0] && !rows.at(-1) && rows.filter(Boolean).length > height * 0.85);
});

test('the test models pass the check of the engine', () => {
  const problems: unknown[] = [];
  const out = { problem: (...p: unknown[]) => problems.push(p), note: () => {}, problems, notes: [] } as unknown as Parameters<typeof checkModel>[3];
  const limits = { triangles: 100, materials: 2, images: 1, imageSide: 8, bytes: 10_000 };
  checkModel(makeGlb([{ corners: block(1, 2, 1) }, { corners: wall(-0.5, 0, 0.5, 2, 0.5), uv: wallUv, material: textured }], [{ bytes: encodePng(FOUR), mimeType: 'image/png' }]), limits, { width: 1, length: 1, height: 2 }, out);
  assert.deepEqual(problems, []);
});
