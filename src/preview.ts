/**
 * The 3D view of an object. It draws only when something changed, so it costs nothing while nobody turns it, and
 * nothing moves by itself.
 *
 * The page stays easy to scroll: the wheel zooms only with Ctrl (which is also what two fingers on a touchpad send),
 * and one finger turns the object to the sides, while up and down it scrolls the page (`touch-action` in style.css).
 * Two fingers zoom and tilt.
 */
import { type Box3, Mesh, PerspectiveCamera, Plane, Texture, Vector3, WebGLRenderer } from 'three';
import { loadModel } from './model.ts';
import { aim, ASPECT, boxOf, distanceAround, FIELD_OF_VIEW, figuresFor, FIRST_VIEW, GROUND, litScene } from './scene.ts';

export interface Preview {
  /** Less than 1 is closer. */
  zoom(factor: number): void;
  showFigures(on: boolean): void;
  dispose(): void;
}

const KEY_TURN = 15;
const KEY_TILT = 10;
/** Degrees for each pixel. */
const DRAG = 0.4;
const limit = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** createImageBitmap reads the bytes themselves: no `blob:` address, which the security policy blocks. */
async function decodeImage(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Texture> {
  return new Texture(await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
}

/** Starts the view in the box, over its picture. `state` is told when it is there, and when the graphics card is lost and comes back. */
export async function startPreview(box: HTMLElement, state: (name: 'ready' | 'failed') => void): Promise<Preview> {
  const answer = await fetch(box.dataset.model ?? '');
  if (!answer.ok) throw new Error(`the model did not load: ${answer.status}`);
  const model = await loadModel(await answer.arrayBuffer(), decodeImage);
  const alone = boxOf(model);
  const { figures, ground } = figuresFor(alone);
  const beside = boxOf(figures).union(alone);
  const scene = litScene(model, figures, ground);

  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.clippingPlanes = [new Plane(new Vector3(0, 1, 0), -GROUND)];
  const canvas = renderer.domElement;
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, ASPECT);

  let shown: Box3 = beside;
  let view = { ...FIRST_VIEW };
  let nearer = 1;
  let frame = 0;
  function draw(): void {
    frame = 0;
    // the closer one looks, the more the object itself is in the middle
    const middle = alone.getCenter(new Vector3()).lerp(shown.getCenter(new Vector3()), Math.min(1, nearer));
    aim(camera, middle, distanceAround(shown) * nearer, view);
    renderer.render(scene, camera);
  }
  const change = (): void => {
    frame ||= requestAnimationFrame(draw);
  };
  function turn(right: number, up: number): void {
    view = { turn: (view.turn + right) % 360, tilt: limit(view.tilt + up, 2, 88) };
    change();
  }
  function zoom(factor: number): void {
    nearer = limit(nearer * factor, 0.15, 2.5);
    change();
  }
  function reset(): void {
    view = { ...FIRST_VIEW };
    nearer = 1;
    change();
  }

  const listening = new AbortController();
  const { signal } = listening;
  box.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const action = {
        ArrowLeft: () => turn(-KEY_TURN, 0),
        ArrowRight: () => turn(KEY_TURN, 0),
        ArrowUp: () => turn(0, KEY_TILT),
        ArrowDown: () => turn(0, -KEY_TILT),
        '+': () => zoom(0.8),
        '=': () => zoom(0.8),
        '-': () => zoom(1.25),
        Home: reset,
      }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    },
    { signal },
  );
  box.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoom(Math.exp(limit(event.deltaY, -50, 50) * 0.008));
    },
    { signal, passive: false },
  );

  const fingers = new Map<number, { x: number; y: number }>();
  /** Of two fingers: their distance and their middle height. */
  const pair = (): { apart: number; y: number } => {
    const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { apart: Math.hypot(a.x - b.x, a.y - b.y) || 1, y: (a.y + b.y) / 2 };
  };
  box.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || fingers.size === 2) return;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      box.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  box.addEventListener(
    'pointermove',
    (event) => {
      const last = fingers.get(event.pointerId);
      if (!last) return;
      const now = { x: event.clientX, y: event.clientY };
      if (fingers.size === 1) turn((last.x - now.x) * DRAG, event.pointerType === 'touch' ? 0 : (now.y - last.y) * DRAG);
      const before = fingers.size === 2 ? pair() : undefined;
      fingers.set(event.pointerId, now);
      if (!before) return;
      const after = pair();
      zoom(before.apart / after.apart);
      turn(0, (after.y - before.y) * DRAG);
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) box.addEventListener(type, ({ pointerId }) => fingers.delete(pointerId), { signal });
  // two fingers belong to the view, not to the page
  for (const type of ['touchstart', 'touchmove'] as const) {
    box.addEventListener(type, (event) => event.touches.length > 1 && event.preventDefault(), { signal, passive: false });
  }

  const size = new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(box.clientWidth, box.clientHeight, false);
    // at once: a new size empties the canvas
    draw();
  });
  function focusable(on: boolean): void {
    if (on) {
      box.tabIndex = 0;
      // the arrow keys go to the view, also with a screen reader
      box.setAttribute('role', 'application');
      box.setAttribute('aria-label', box.dataset.label ?? '');
      box.setAttribute('aria-describedby', 'preview-help');
    } else for (const name of ['tabindex', 'role', 'aria-label', 'aria-describedby']) box.removeAttribute(name);
    state(on ? 'ready' : 'failed');
  }
  canvas.addEventListener('webglcontextlost', () => focusable(false), { signal });
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      focusable(true);
      change();
    },
    { signal },
  );

  box.append(canvas);
  size.observe(box);
  draw();
  focusable(true);

  return {
    zoom,
    showFigures(on) {
      figures.visible = on;
      shown = on ? beside : alone;
      change();
    },
    dispose() {
      listening.abort();
      size.disconnect();
      cancelAnimationFrame(frame);
      focusable(false);
      scene.traverse((part) => {
        if (!(part instanceof Mesh)) return;
        part.geometry.dispose();
        for (const value of Object.values(part.material as object)) {
          if (!(value instanceof Texture)) continue;
          (value.image as ImageBitmap).close();
          value.dispose();
        }
        part.material.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
