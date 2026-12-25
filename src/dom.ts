/** Small helps for the scripts of the pages. */
export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing element: ${id}`);
  return element;
}
/** An element with a text. Names from a file go through here: they are text, never HTML. */
export function element(tag: string, text = '', ...children: HTMLElement[]): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  made.append(...children);
  return made;
}

/** The field for one zip: chosen, or dropped on its box. The list is a copy: the browser empties its own one. */
export function onZip(use: (files: readonly File[]) => void): void {
  const zip = byId('zip', HTMLInputElement);
  const drop = byId('drop', HTMLElement);
  zip.addEventListener('change', () => {
    if (zip.files?.length) use([...zip.files]);
    // the same file can be chosen again after it was corrected
    zip.value = '';
  });
  // a file that lands beside the box must not replace the page
  for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault());
  drop.addEventListener('dragover', () => drop.classList.add('over'));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    drop.classList.remove('over');
    use([...(event.dataTransfer?.files ?? [])]);
  });
}
