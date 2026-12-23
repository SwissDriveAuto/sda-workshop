/** Checks one zip beside the page, so that a large or broken file cannot freeze it. */
import { checkFile } from './check.ts';

addEventListener('message', (event: MessageEvent<File>) => {
  void checkFile(event.data).then((answer) => postMessage(answer));
});
