/** Reads a model.glb that passed the check, in the browser for the 3D view and in Node for the pictures: both show the same. */
import type { Group, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type DecodeImage = (bytes: Uint8Array<ArrayBuffer>, mimeType: string) => Promise<Texture>;

/**
 * GLTFLoader reads an image in the file through a `blob:` address, which the security policy of the site blocks (and
 * Node has no images at all). So the images are decoded by the caller. When that fails, the surface has only its colour.
 */
export async function loadModel(glb: ArrayBuffer, decode: DecodeImage): Promise<Group> {
  const loader = new GLTFLoader().register((parser) => {
    const images = parser.json.images as { bufferView: number; mimeType: string }[] | undefined;
    parser.loadImageSource = async (index: number): Promise<Texture> => {
      const { bufferView, mimeType } = images![index]!;
      const texture = await decode(new Uint8Array((await parser.getDependency('bufferView', bufferView)) as ArrayBuffer), mimeType);
      texture.needsUpdate = true;
      return texture;
    };
    return { name: 'workshop-images' };
  });
  return (await loader.parseAsync(glb, '')).scene;
}
