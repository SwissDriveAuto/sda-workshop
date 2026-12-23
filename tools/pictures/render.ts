/**
 * Draws a three.js scene into pixels, with the processor alone: the hosting that builds the site has no graphics card
 * and no browser. Triangles with a depth buffer, plain light at the corners, colour images, transparency. No shadows,
 * no shine. Everything that is drawn must be in front of the camera. Below the height `ground` nothing is drawn.
 */
import {
  type BufferAttribute,
  ClampToEdgeWrapping,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Matrix3,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  MirroredRepeatWrapping,
  type Object3D,
  type PerspectiveCamera,
  Vector2,
  Vector3,
} from 'three';
import type { Pixels } from './png.ts';

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const toByte = (v: number): number => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));

/** The numbers of a corner while it is drawn: 1/distance, then height, u, v, red, green, blue, alpha (each divided by the distance). */
const NUMBERS = 8;
/** A metal without a mirrored world around it is dark, as in the 3D view, but not black. */
const METAL = 0.8;

interface Surface {
  material: MeshStandardMaterial;
  /** Of each corner: x and y in the picture, 1/distance. */
  screen: Float64Array;
  height: Float64Array;
  normals: Float64Array | undefined;
  places: Float64Array;
  uv: Float64Array | undefined;
  colours: BufferAttribute | undefined;
  image: Pixels | undefined;
  /** +1, or -1 when it is mirrored. */
  sense: number;
}

export function render(scene: Object3D, camera: PerspectiveCamera, width: number, height: number, { ground = -Infinity, samples = 3 } = {}): Pixels {
  const [w, h] = [width * samples, height * samples];
  const depth = new Float32Array(w * h);
  /** Red, green, blue and alpha of each sample; the colours are multiplied by alpha. */
  const paint = new Float32Array(w * h * 4);
  const sample = new Float64Array(NUMBERS);
  scene.updateMatrixWorld(true);
  const lights = lightsOf(scene);
  const project = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

  const later: { surface: Surface; corners: [number, number, number]; near: number }[] = [];
  scene.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    const surface = surfaceOf(mesh, project, w, h);
    const { index, attributes } = mesh.geometry as Mesh['geometry'];
    const count = (index ?? attributes.position!).count;
    for (let i = 0; i + 2 < count; i += 3) {
      const corners: [number, number, number] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      if (surface.material.transparent) later.push({ surface, corners, near: corners.reduce((sum, c) => sum + surface.screen[c * 3 + 2]!, 0) });
      else draw(surface, corners);
    }
  });
  // what one can look through comes last, from the back to the front
  for (const { surface, corners } of later.sort((a, b) => a.near - b.near)) draw(surface, corners);
  return shrink(paint, width, height, samples);

  function draw(s: Surface, corners: readonly [number, number, number]): void {
    const [xa, ya, xb, yb, xc, yc] = corners.flatMap((c) => [s.screen[c * 3]!, s.screen[c * 3 + 1]!]) as [number, number, number, number, number, number];
    // y goes down in the picture: a front has its corners the other way round
    const area = (xb - xa) * (yc - ya) - (yb - ya) * (xc - xa);
    const front = area * s.sense < 0;
    if (!area || (!front && s.material.side !== DoubleSide)) return;
    const [x0, x1] = [Math.max(0, Math.ceil(Math.min(xa, xb, xc) - 0.5)), Math.min(w - 1, Math.floor(Math.max(xa, xb, xc) - 0.5))];
    const [y0, y1] = [Math.max(0, Math.ceil(Math.min(ya, yb, yc) - 0.5)), Math.min(h - 1, Math.floor(Math.max(ya, yb, yc) - 0.5))];
    if (x0 > x1 || y0 > y1) return;

    const v = corner(s, corners, front);
    const { image, material } = s;
    const [see, hides, least] = [material.transparent, material.depthWrite, material.alphaTest];
    // from one sample to the next, the weights of the corners change by the same step
    const [stepA, stepB] = [(yb - yc) / area, (yc - ya) / area];
    const [n0, n1, n2] = [v[0]!, v[NUMBERS]!, v[2 * NUMBERS]!];
    const [h0, h1, h2] = [v[1]!, v[NUMBERS + 1]!, v[2 * NUMBERS + 1]!];
    for (let y = y0; y <= y1; y++) {
      const [px, py] = [x0 + 0.5, y + 0.5];
      const startA = ((xb - px) * (yc - py) - (yb - py) * (xc - px)) / area;
      const startB = ((xc - px) * (ya - py) - (yc - py) * (xa - px)) / area;
      for (let x = x0; x <= x1; x++) {
        const a = startA + (x - x0) * stepA;
        const b = startB + (x - x0) * stepB;
        const c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const near = a * n0 + b * n1 + c * n2;
        const at = y * w + x;
        if (near <= depth[at]! || a * h0 + b * h1 + c * h2 < ground * near) continue;
        for (let k = 2; k < NUMBERS; k++) sample[k] = (a * v[k]! + b * v[NUMBERS + k]! + c * v[2 * NUMBERS + k]!) / near;
        if (image) {
          const from = pixelAt(image, material, sample[2]!, sample[3]!);
          for (let k = 0; k < 3; k++) sample[4 + k]! *= LINEAR[image.data[from + k]!]!;
          sample[7]! *= image.data[from + 3]! / 255;
        }
        if (sample[7]! < least) continue;
        const alpha = see ? sample[7]! : 1;
        if (hides) depth[at] = near;
        for (let k = 0; k < 3; k++) paint[at * 4 + k] = sample[4 + k]! * alpha + paint[at * 4 + k]! * (1 - alpha);
        paint[at * 4 + 3] = alpha + paint[at * 4 + 3]! * (1 - alpha);
      }
    }
  }

  /** The numbers of the three corners, with their light. */
  function corner(s: Surface, corners: readonly [number, number, number], front: boolean): Float64Array {
    const out = new Float64Array(3 * NUMBERS);
    const { material } = s;
    const plain = 'isMeshBasicMaterial' in material;
    const flat = s.normals ? undefined : faceNormal(s.places, corners, s.sense);
    corners.forEach((c, i) => {
      const at = i * NUMBERS;
      const near = s.screen[c * 3 + 2]!;
      const normal = flat ?? [s.normals![c * 3]!, s.normals![c * 3 + 1]!, s.normals![c * 3 + 2]!];
      const light = plain ? [1, 1, 1] : lights.on(normal, front ? 1 : -1);
      const dull = 1 - METAL * (material.metalness ?? 0);
      const own = [material.color.r, material.color.g, material.color.b];
      const glow = material.emissive ? [material.emissive.r, material.emissive.g, material.emissive.b] : [0, 0, 0];
      out[at] = near;
      out[at + 1] = s.height[c]! * near;
      if (s.uv) [out[at + 2], out[at + 3]] = [s.uv[c * 2]! * near, s.uv[c * 2 + 1]! * near];
      for (let k = 0; k < 3; k++) {
        const colour = own[k]! * (s.colours ? s.colours.getComponent(c, k) : 1) * dull * light[k]!;
        out[at + 4 + k] = (colour + (material.emissiveMap ? 0 : glow[k]! * material.emissiveIntensity || 0)) * near;
      }
      out[at + 7] = material.opacity * (s.colours?.itemSize === 4 ? s.colours.getW(c) : 1) * near;
    });
    return out;
  }
}

function surfaceOf(mesh: Mesh, project: Matrix4, w: number, h: number): Surface {
  const material = mesh.material as MeshStandardMaterial;
  const { position, normal, color, ...others } = mesh.geometry.attributes as Record<string, BufferAttribute>;
  const count = position!.count;
  const [screen, height, places] = [new Float64Array(count * 3), new Float64Array(count), new Float64Array(count * 3)];
  const p = new Vector3();
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(position!, i).applyMatrix4(mesh.matrixWorld);
    p.toArray(places, i * 3);
    height[i] = p.y;
    const e = project.elements;
    const near = 1 / (e[3]! * p.x + e[7]! * p.y + e[11]! * p.z + e[15]!);
    p.applyMatrix4(project);
    screen.set([((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h, near], i * 3);
  }
  let normals: Float64Array | undefined;
  if (normal && !material.flatShading) {
    normals = new Float64Array(count * 3);
    const turn = new Matrix3().getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < count; i++) p.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(normals, i * 3);
  }
  const map = material.map;
  const from = map ? others[map.channel ? `uv${map.channel}` : 'uv'] : undefined;
  let uv: Float64Array | undefined;
  if (map && from) {
    map.updateMatrix();
    uv = new Float64Array(count * 2);
    const q = new Vector2();
    for (let i = 0; i < count; i++) q.fromBufferAttribute(from, i).applyMatrix3(map.matrix).toArray(uv, i * 2);
  }
  return { material, screen, height, places, normals, uv, colours: material.vertexColors ? color : undefined, image: uv && (map!.image as Pixels), sense: Math.sign(mesh.matrixWorld.determinant()) || 1 };
}

function faceNormal(places: Float64Array, corners: readonly [number, number, number], sense: number): number[] {
  const [a, b, c] = corners.map((i) => new Vector3().fromArray(places, i * 3)) as [Vector3, Vector3, Vector3];
  return b.sub(a).cross(c.sub(a)).normalize().multiplyScalar(sense).toArray();
}

/** Where the pixel of an image starts. */
function pixelAt({ width, height }: Pixels, material: MeshStandardMaterial, u: number, v: number): number {
  const place = (t: number, wrap: number, size: number): number => {
    let part = t;
    if (wrap === ClampToEdgeWrapping) part = Math.min(1, Math.max(0, t));
    else if (wrap === MirroredRepeatWrapping) part = 1 - Math.abs((((t % 2) + 2) % 2) - 1);
    else part = t - Math.floor(t);
    return Math.min(size - 1, Math.floor(part * size)) || 0; // (a corner in the file can be no number)
  };
  return (place(v, material.map!.wrapT, height) * width + place(u, material.map!.wrapS, width)) * 4;
}

interface Lights {
  on(normal: readonly number[], side: number): number[];
}

/** The light as three.js computes it for a dull surface. */
function lightsOf(scene: Object3D): Lights {
  const suns: { to: Vector3; colour: number[] }[] = [];
  const skies: { sky: number[]; ground: number[] }[] = [];
  const strong = (colour: Color, intensity: number): number[] => [colour.r, colour.g, colour.b].map((v) => (v * intensity) / Math.PI);
  scene.traverse((light) => {
    if (light instanceof DirectionalLight) suns.push({ to: light.position.clone().normalize(), colour: strong(light.color, light.intensity) });
    if (light instanceof HemisphereLight) skies.push({ sky: strong(light.color, light.intensity), ground: strong(light.groundColor, light.intensity) });
  });
  return {
    on: ([x = 0, y = 0, z = 0], side) =>
      [0, 1, 2].map((k) => {
        let sum = 0;
        for (const { to, colour } of suns) sum += colour[k]! * Math.max(0, side * (x * to.x + y * to.y + z * to.z));
        for (const { sky, ground } of skies) sum += ground[k]! + (sky[k]! - ground[k]!) * (0.5 + 0.5 * side * y);
        return sum;
      }),
  };
}

/** One pixel from each square of samples. */
function shrink(paint: Float32Array, width: number, height: number, samples: number): Pixels {
  const data = new Uint8Array(width * height * 4);
  const row = width * samples * 4;
  const sum = new Float64Array(4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sum.fill(0);
      for (let j = 0; j < samples; j++) {
        const from = (y * samples + j) * row + x * samples * 4;
        for (let i = 0; i < samples * 4; i++) sum[i & 3]! += paint[from + i]!;
      }
      const alpha = sum[3]!;
      if (!alpha) continue;
      const to = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) data[to + k] = toByte(sum[k]! / alpha);
      data[to + 3] = Math.round((255 * alpha) / samples ** 2);
    }
  }
  return { width, height, data };
}
