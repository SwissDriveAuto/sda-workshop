/** The page of an object: starts the 3D view when the page itself is there. Without it the picture stays. */
import { closeView, openView } from './view.ts';

// the browser may keep the page for the way back; the memory of the graphics card is given back all the same
addEventListener('pagehide', closeView);
addEventListener('pageshow', ({ persisted }) => {
  if (persisted) void openView();
});
const soon = (): void => void setTimeout(() => void openView());
if (document.readyState === 'complete') soon();
else addEventListener('load', soon);
