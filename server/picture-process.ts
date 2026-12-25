/** Draws the model of a stranger, in a process of its own without the settings of the server (`pictures.ts`). */
import { drawAlone } from '../tools/pictures/object.ts';

process.once('message', (glb: Uint8Array) => {
  // the server stops this process in time; when the server itself was stopped, the closed channel ends it after the drawing
  void drawAlone(glb).then(
    (picture) => process.send!(picture),
    () => process.exit(1),
  );
});
process.once('disconnect', () => process.exit());
