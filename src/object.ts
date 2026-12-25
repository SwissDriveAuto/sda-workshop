/** The page of an object: starts the 3D view when the page itself is there. Without it the picture stays. A hidden object shows nothing. */
import { hiddenObjects } from './hidden.ts';
import { closeView, openView } from './view.ts';

const report = document.querySelector<HTMLFormElement>('#report-form');
let gone = false;
async function open(): Promise<void> {
  if (report && (await hiddenObjects()).has(report.dataset.object ?? '')) hide();
  if (!gone) await openView();
}
/** Its name can be the reason, so that goes too. */
function hide(): void {
  gone = true;
  closeView();
  for (const part of document.querySelectorAll('main header, main .object')) part.remove();
  const note = document.querySelector<HTMLElement>('#hidden');
  if (!note) return;
  note.hidden = false;
  document.title = note.textContent ?? '';
}
if (report) void import('./report.ts');

// the browser may keep the page for the way back; the memory of the graphics card is given back all the same
addEventListener('pagehide', closeView);
addEventListener('pageshow', ({ persisted }) => {
  if (persisted && !gone) void open();
});
const soon = (): void => void setTimeout(() => void open());
if (document.readyState === 'complete') soon();
else addEventListener('load', soon);
