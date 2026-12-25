/** The two pictures of an object, drawn in the build. */
import jpeg from 'jpeg-js';
import { PerspectiveCamera, Texture, Vector3 } from 'three';
import { loadModel } from '../../src/model.ts';
import { aim, ASPECT, boxOf, distanceAround, distanceFor, FIELD_OF_VIEW, figuresFor, FIRST_VIEW, GROUND, litScene } from '../../src/scene.ts';
import { PICTURE } from '../../src/picture-size.ts';
import { decodePng, encodePng, type Pixels } from './png.ts';
import { render } from './render.ts';

export { PICTURE };

/** Stands in for an image that is not read here (WebP, rare sorts of PNG, a broken file): a middle grey, on which the colour of the material shows. */
const GUESS: Pixels = { width: 1, height: 1, data: Uint8Array.of(190, 190, 190, 255) };

/** The images are at most 1024 pixels wide and high: the check looked at that. */
export function decodeImage(bytes: Uint8Array, mimeType: string): Pixels {
  try {
    if (mimeType === 'image/png') return decodePng(bytes) ?? GUESS;
    if (mimeType === 'image/jpeg') return jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 2, maxMemoryUsageInMB: 128 });
  } catch {
    // the check looks only at the start of an image
  }
  return GUESS;
}

const picture = (scene: ReturnType<typeof litScene>, camera: PerspectiveCamera): Buffer => encodePng(render(scene, camera, PICTURE.width, PICTURE.height, { ground: GROUND }));

async function drawFirst(glb: Uint8Array) {
  const model = await loadModel(new Uint8Array(glb).buffer, async (bytes, mimeType) => new Texture<Pixels>(decodeImage(bytes, mimeType)));
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, ASPECT);
  const box = boxOf(model);
  aim(camera, box.getCenter(new Vector3()), distanceFor(box, [FIRST_VIEW]), FIRST_VIEW);
  return { model, camera, box, alone: picture(litScene(model), camera) };
}
/** The object for the list. */
export const drawAlone = async (glb: Uint8Array): Promise<Buffer> => (await drawFirst(glb)).alone;

/** `alone`: the object for the list. `beside`: with the car and the person, as the 3D view starts. */
export async function drawObject(glb: Uint8Array): Promise<{ alone: Buffer; beside: Buffer }> {
  const { model, camera, box, alone } = await drawFirst(glb);
  const { figures, ground } = figuresFor(box);
  const all = boxOf(figures).union(box);
  aim(camera, all.getCenter(new Vector3()), distanceAround(all), FIRST_VIEW);
  return { alone, beside: picture(litScene(model, figures, ground), camera) };
}
