/** The 3D view in a page (`viewHtml`). three.js and the model load only when it opens, and only when the browser can draw them. */
import type { Preview } from './preview.ts';

const view = document.querySelector<HTMLElement>('#view');
const box = document.querySelector<HTMLElement>('#preview');
const figures = document.querySelector<HTMLInputElement>('#figures');
let preview: Preview | undefined;
/** Counts up when something else is wanted, so that a model that arrives late is not shown. */
let wanted = 0;
let loading = false;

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

/** Shows the model that the box names (`data-model`), unless it is there already. */
export async function openView(): Promise<void> {
  if (!box || preview || loading) return;
  if (!canDraw()) return state('failed');
  const mine = ++wanted;
  loading = true;
  state('loading');
  try {
    const { startPreview } = await import('./preview.ts');
    const made = await startPreview(box, (name) => mine === wanted && state(name));
    if (mine !== wanted) return made.dispose();
    preview = made;
    if (figures) preview.showFigures(figures.checked);
  } catch (err) {
    if (mine !== wanted) return;
    console.error(err);
    state('failed');
  }
  loading = false;
}
/** Gives the memory of the graphics card back. */
export function closeView(): void {
  wanted++;
  loading = false;
  preview?.dispose();
  preview = undefined;
  state('picture');
}

const button = (id: string, action: () => void): void => document.getElementById(id)?.addEventListener('click', action);
button('closer', () => preview?.zoom(0.8));
button('farther', () => preview?.zoom(1.25));
figures?.addEventListener('change', () => preview?.showFigures(figures.checked));
