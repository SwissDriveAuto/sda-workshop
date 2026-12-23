/** What stands around an object, and from where one looks at it. The 3D view and the pictures of the build share it, so that nothing jumps when the 3D view takes the place of the picture. */
import {
  Box3,
  BoxGeometry,
  type BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  type PerspectiveCamera,
  Scene,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';

/** Of every picture and of the 3D view, as in `.preview` of style.css. */
export const ASPECT = 4 / 3;
/** Vertical, in degrees. */
export const FIELD_OF_VIEW = 30;
/** Below this height nothing is drawn: a foot for slopes is in the ground. */
export const GROUND = -0.01;

/** Degrees: `turn` around the object, 0 is in front of it; `tilt` is up from the ground. */
export interface View {
  turn: number;
  tilt: number;
}
export const FIRST_VIEW: View = { turn: 32, tilt: 20 };

// plain greys, so that the object is what one looks at
const part = (geometry: BufferGeometry, colour: number, x = 0, y = 0, z = 0): Mesh => {
  const mesh = new Mesh(geometry, new MeshLambertMaterial({ color: colour }));
  mesh.position.set(x, y, z);
  return mesh;
};
const [BODY, GLASS, TYRE, CLOTHES, SKIN] = [0x9aa5aa, 0x4d575c, 0x3a4043, 0x7d898f, 0xb4bcbf];

/** Somebody of 1.75 m. */
function person(): Group {
  const sides = [-1, 1].flatMap((side) => [
    part(new CylinderGeometry(0.085, 0.065, 0.84, 12), GLASS, side * 0.1, 0.42),
    part(new CylinderGeometry(0.05, 0.04, 0.62, 10).rotateZ(side * 0.08), CLOTHES, side * 0.265, 1.12),
  ]);
  const body = part(new CylinderGeometry(0.21, 0.165, 0.62, 16).scale(1, 1, 0.6), CLOTHES, 0, 1.13);
  return new Group().add(...sides, body, part(new CylinderGeometry(0.05, 0.06, 0.1, 10), SKIN, 0, 1.48), part(new SphereGeometry(0.115, 16, 12).scale(1, 1.13, 1), SKIN, 0, 1.62));
}

/** A shape seen from the side ([to the front, up]), as wide as said. */
function across(outline: readonly (readonly [number, number])[], width: number): BufferGeometry {
  const shape = new Shape(outline.map(([z, y]) => new Vector2(z, y)));
  return new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false }).translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
}

/** A usual car: 4.3 m long, 1.8 m wide, 1.45 m high. It looks to the front, like the object. */
function car(): Group {
  const body = [[-2.15, 0.3], [2.05, 0.25], [2.15, 0.45], [2.08, 0.68], [1.05, 0.9], [-1.95, 0.95], [-2.15, 0.8]] as const;
  const cabin = [[-1.75, 0.93], [1.05, 0.88], [0.25, 1.4], [-1.2, 1.4]] as const;
  const wheels = [-1.32, 1.32].flatMap((z) => [-0.82, 0.82].map((x) => part(new CylinderGeometry(0.32, 0.32, 0.2, 20).rotateZ(Math.PI / 2), TYRE, x, 0.32, z)));
  return new Group().add(part(across(body, 1.8), BODY), part(across(cabin, 1.5), GLASS), part(new BoxGeometry(1.46, 0.05, 1.5), BODY, 0, 1.425, -0.475), ...wheels);
}

/** The box around an object above the ground. */
export function boxOf(object: Object3D): Box3 {
  const box = new Box3().setFromObject(object, true);
  box.min.y = Math.max(0, box.min.y);
  return box;
}

/** A car and a person beside an object with this box, on some ground. */
export function figuresFor(box: Box3): { figures: Group; ground: Mesh } {
  const [left, right] = [car(), person()];
  left.position.set(box.min.x - 1.7, 0, 0);
  right.position.set(box.max.x + 0.7, 0, Math.max(0, box.max.z - 0.3));
  const figures = new Group().add(left, right);
  const all = boxOf(figures).union(box);
  const size = all.getSize(new Vector3());
  const ground = new Mesh(
    new CircleGeometry(Math.hypot(size.x, size.z) / 2 + 1, 64).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: 0x7f8a84, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  const middle = all.getCenter(new Vector3());
  ground.position.set(middle.x, GROUND / 2, middle.z);
  return { figures, ground };
}

/** A scene with a high sun and a soft light from everywhere. */
export function litScene(...content: Object3D[]): Scene {
  const sun = new DirectionalLight(0xfff4e2, 2.3);
  sun.position.set(0.25, 1, 0.8);
  return new Scene().add(sun, new HemisphereLight(0xe8f0f8, 0x8b8f86, 1.9), ...content);
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;
/** From the object to the camera, 1 long. */
const direction = ({ turn, tilt }: View): Vector3 => new Vector3().setFromSphericalCoords(1, radians(90 - tilt), radians(turn));

/** How far the camera must be so that the box is whole in the picture, from each of these views. */
export function distanceFor(box: Box3, views: readonly View[]): number {
  const middle = box.getCenter(new Vector3());
  const high = Math.tan(radians(FIELD_OF_VIEW / 2)) * 0.94; // a little air around it
  let distance = 0;
  for (const view of views) {
    const back = direction(view);
    const right = new Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const corner = new Vector3(x, y, z).sub(middle);
          distance = Math.max(distance, corner.dot(back) + Math.max(Math.abs(corner.dot(right)) / (high * ASPECT), Math.abs(corner.dot(up)) / high));
        }
  }
  return distance;
}
/** One can turn the object without losing a part of it. */
export const distanceAround = (box: Box3): number => distanceFor(box, Array.from({ length: 12 }, (_, i) => ({ ...FIRST_VIEW, turn: i * 30 })));

export function aim(camera: PerspectiveCamera, target: Vector3, distance: number, view: View): void {
  camera.position.copy(direction(view)).multiplyScalar(distance).add(target);
  camera.lookAt(target);
  [camera.near, camera.far] = [distance / 50, distance * 10];
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
