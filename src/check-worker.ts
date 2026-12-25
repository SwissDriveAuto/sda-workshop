/** Checks one zip beside the page, so that a large or broken file cannot freeze it. */
import { checkFile } from './check.ts';

addEventListener('message', ({ data: [file, place] }: MessageEvent<Parameters<typeof checkFile>>) => {
  void checkFile(file, place).then((answer) => postMessage(answer));
});
