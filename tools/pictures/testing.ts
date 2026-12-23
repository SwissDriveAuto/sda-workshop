/** Small models for the tests, written by hand: no object of the repository is needed for them. */
export interface Part {
  /** Three numbers for each corner; three corners for each triangle. */
  corners: readonly number[];
  material?: object;
  uv?: readonly number[];
}

/** Two triangles that look to the front (+z), from the lower left to the upper right corner. */
export const wall = (x0: number, y0: number, x1: number, y1: number, z = 0): number[] => [x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z];
export const wallUv = [0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0];

/** A box on the ground around 0, 0, seen from outside. */
export function block(width: number, height: number, length: number): number[] {
  const [x, z] = [width / 2, length / 2];
  const side = (a: number[], b: number[], c: number[], d: number[]): number[] => [a, b, c, a, c, d].flat();
  const [a, b, c, d] = [[-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z]] as [number[], number[], number[], number[]];
  const up = ([px, , pz]: number[]): number[] => [px!, height, pz!];
  return [...side(a, b, up(b), up(a)), ...side(b, c, up(c), up(b)), ...side(c, d, up(d), up(c)), ...side(d, a, up(a), up(d)), ...side(up(a), up(b), up(c), up(d)), ...side(d, c, b, a)];
}

export function makeGlb(parts: readonly Part[], images: readonly { bytes: Uint8Array; mimeType: string }[] = [], extra: object = {}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const bufferViews: object[] = [];
  let length = 0;
  const add = (bytes: Uint8Array): number => {
    const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
    padded.set(bytes);
    chunks.push(padded);
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength });
    length += padded.byteLength;
    return bufferViews.length - 1;
  };
  const accessors: object[] = [];
  const numbers = (values: readonly number[], size: 2 | 3): number => {
    const bufferView = add(new Uint8Array(new Float32Array(values).buffer));
    const rows = Array.from({ length: values.length / size }, (_, i) => values.slice(i * size, i * size + size));
    const over = (pick: (...n: number[]) => number): number[] => Array.from({ length: size }, (_, k) => Math.fround(rows.reduce((best, row) => pick(best, row[k]!), rows[0]![k]!)));
    accessors.push({ bufferView, componentType: 5126, count: rows.length, type: `VEC${size}`, min: over(Math.min), max: over(Math.max) });
    return accessors.length - 1;
  };
  const primitives = parts.map(({ corners, uv }, material) => ({ attributes: { POSITION: numbers(corners, 3), ...(uv && { TEXCOORD_0: numbers(uv, 2) }) }, material }));
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives }],
    materials: parts.map(({ material }) => material ?? { pbrMetallicRoughness: { metallicFactor: 0 } }),
    ...(images.length && { images: images.map(({ bytes, mimeType }) => ({ bufferView: add(bytes), mimeType })), textures: images.map((_, source) => ({ source })) }),
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }],
    ...extra,
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.byteLength / 4) * 4;
  const out = new Uint8Array(28 + jsonLength + length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.byteLength, jsonLength, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  view.setUint32(20 + jsonLength, length, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  let at = 28 + jsonLength;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
