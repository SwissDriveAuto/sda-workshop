/** The page of an object: starts the 3D view when the page itself is there. three.js and the model load only then, and only when the browser can draw them. Without them the picture stays. */
import type { Preview } from './preview.ts';

const view = document.querySelector<HTMLElement>('#view');
const box = document.querySelector<HTMLElement>('#preview');
let preview: Preview | undefined;
let starting = false;
const figures = document.querySelector<HTMLInputElement>('#figures');

function canDraw(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** `picture`, `loading`, `ready` or `failed`: style.css shows what belongs to it. */
function state(name: string): void {
  if (view) view.dataset.state = name;
  const failed = document.querySelector<HTMLElement>('#preview-failed');
  if (failed) failed.textContent = name === 'failed' ? (failed.dataset.text ?? '') : '';
}

async function start(): Promise<void> {
  if (!box || preview || starting) return;
  if (!canDraw()) return state('failed');
  starting = true;
  state('loading');
  try {
    const { startPreview } = await import('./preview.ts');
    preview = await startPreview(box, state);
    if (figures) preview.showFigures(figures.checked);
  } catch (err) {
    console.error(err);
    state('failed');
  }
  starting = false;
}

const button = (id: string, action: () => void): void => document.getElementById(id)?.addEventListener('click', action);
button('closer', () => preview?.zoom(0.8));
button('farther', () => preview?.zoom(1.25));
figures?.addEventListener('change', () => preview?.showFigures(figures.checked));

// the browser may keep the page for the way back; the memory of the graphics card is given back all the same
addEventListener('pagehide', () => {
  preview?.dispose();
  preview = undefined;
});
addEventListener('pageshow', ({ persisted }) => {
  if (persisted) void start();
});
const soon = (): void => void setTimeout(() => void start());
if (document.readyState === 'complete') soon();
else addEventListener('load', soon);
