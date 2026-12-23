/** The page "Make an object": writes the prompts, copies them, and shows what the check says about a zip. */
import type { Finding } from 'your-map-your-rules/tools/object-check';
import { GUIDE } from './addresses.ts';
import { bytesText } from './bytes.ts';
import type { CheckAnswer, CheckResult } from './check.ts';
import { t } from './i18n.ts';
import { isKindName, KIND_TEXT } from './kinds.ts';
import { agentPrompt, chatPrompt, chatPromptWithGuide, MAX_FINDINGS, reportText, type Wish } from './prompt.ts';

/** Longer than the check needs for the largest zip on a slow phone. */
const CHECK_TIME_MS = 30_000;

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing element: ${id}`);
  return element;
}
/** An element with a text. Names from a file go through here: they are text, never HTML. */
function element(tag: string, text = '', ...children: HTMLElement[]): HTMLElement {
  const made = document.createElement(tag);
  made.textContent = text;
  made.append(...children);
  return made;
}

// ---- the prompts

const kind = byId('kind', HTMLSelectElement);
const wishText = byId('wish', HTMLTextAreaElement);
const sides = { width: byId('width', HTMLInputElement), length: byId('length', HTMLInputElement), height: byId('height', HTMLInputElement) };
const chatBox = byId('chat-prompt', HTMLTextAreaElement);
const agentBox = byId('agent-prompt', HTMLTextAreaElement);
const reportBox = byId('report', HTMLTextAreaElement);

function wish(): Wish {
  const metres = (input: HTMLInputElement): number | undefined => (input.value !== '' && input.validity.valid ? input.valueAsNumber : undefined);
  return {
    kind: isKindName(kind.value) ? kind.value : undefined,
    text: wishText.value,
    width: metres(sides.width),
    length: metres(sides.length),
    height: metres(sides.height),
  };
}

function writePrompts(): void {
  chatBox.value = chatPrompt(wish(), new URL(GUIDE, location.href).href);
  agentBox.value = agentPrompt(wish());
  // what was copied before is no longer what stands here
  for (const box of [chatBox, agentBox]) byId(`${box.id}-status`, HTMLElement).textContent = '';
}
for (const input of [kind, wishText, ...Object.values(sides)]) input.addEventListener('input', writePrompts);
writePrompts();

async function loadGuide(): Promise<string | undefined> {
  try {
    const answer = await fetch(GUIDE);
    return answer.ok ? await answer.text() : undefined;
  } catch {
    return undefined;
  }
}
// at once, so that it is there when the person clicks: a browser lets a page copy only right after a click
const guide = loadGuide();

/** Copies a text. When the browser does not allow it, the text is selected in its box, for the keyboard. */
async function copy(text: string, box: HTMLTextAreaElement): Promise<void> {
  const status = byId(`${box.id}-status`, HTMLElement);
  status.textContent = '';
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = t('copied');
  } catch {
    box.value = text;
    box.focus();
    box.select();
    status.textContent = t('copyFailed');
  }
}
const onClick = (id: string, action: () => Promise<void>): void => byId(id, HTMLButtonElement).addEventListener('click', () => void action());

onClick('copy-prompt', () => {
  writePrompts();
  return copy(chatBox.value, chatBox);
});
onClick('copy-with-guide', async () => {
  const text = await guide;
  if (text === undefined) byId('chat-prompt-status', HTMLElement).textContent = t('guideFailed');
  else await copy(chatPromptWithGuide(wish(), text), chatBox);
});
onClick('copy-agent-prompt', () => copy(agentBox.value, agentBox));
onClick('copy-report', () => copy(reportBox.value, reportBox));

// ---- the check

const zip = byId('zip', HTMLInputElement);
const drop = byId('drop', HTMLElement);
const checkStatus = byId('check-status', HTMLElement);
const details = byId('check-details', HTMLElement);
const report = byId('report-box', HTMLElement);
let stopCheck = (): void => {};

function say(message: string, state: 'good' | 'bad' | '' = ''): void {
  checkStatus.textContent = message;
  checkStatus.dataset.state = state;
}

function check(files: ArrayLike<File> | null | undefined): void {
  stopCheck();
  details.replaceChildren();
  report.hidden = true;
  byId('report-status', HTMLElement).textContent = '';
  const file = files?.[0];
  if (!file || files.length !== 1) return say(t('checkOneFile'), 'bad');
  say(t('checking'));

  const worker = new Worker(new URL('./check-worker.ts', import.meta.url), { type: 'module' });
  const stop = (): void => {
    clearTimeout(timer);
    worker.terminate();
  };
  const timer = setTimeout(() => {
    stop();
    say(t('checkTimeout'), 'bad');
  }, CHECK_TIME_MS);
  stopCheck = stop;
  worker.addEventListener('message', ({ data }: MessageEvent<CheckAnswer>) => {
    stop();
    if ('error' in data) say(t(data.error === 'unreadable' ? 'checkUnreadable' : 'checkFailed'), 'bad');
    else if ('largest' in data) say(t('checkTooLarge', { max: bytesText(data.largest) }), 'bad');
    else show(data);
  });
  worker.addEventListener('error', () => {
    stop();
    say(t('checkFailed'), 'bad');
  });
  worker.postMessage(file);
}

function show({ problems, notes, object, model }: CheckResult): void {
  const facts: [string, string][] = [];
  if (object) {
    const { width, length, height } = object.size;
    facts.push(
      [t('factName'), object.name],
      [t('factKind'), t(KIND_TEXT[object.kind])],
      [t('factAuthor'), object.author],
      [t('factLicence'), object.licence],
      [t('factSize'), t('factSizeValue', { width, length, height })],
    );
  }
  if (model) {
    const { triangles, materials, images } = model;
    facts.push([t('factModel'), t('factModelValue', { triangles, materials, images, size: bytesText(model.bytes) })]);
  }
  if (!problems.length) details.append(element('p', t('checkLook')));
  if (problems.length) details.append(element('h3', t('problems')), findings(problems));
  if (notes.length) details.append(element('h3', t('notes')), findings(notes));
  if (facts.length) details.append(element('dl', '', ...facts.flatMap(([name, value]) => [element('dt', name), element('dd', value)])));

  report.hidden = !problems.length && !notes.length;
  reportBox.value = report.hidden ? '' : reportText(problems, notes);
  if (problems.length) say(t('checkBad', { count: problems.length }), 'bad');
  else say(t('checkGood'), 'good');
}

function findings(all: readonly Finding[]): HTMLElement {
  const items = all
    .slice(0, MAX_FINDINGS)
    .map(({ where, problem, fix }) => element('li', '', element('strong', where), element('p', problem), element('p', t('howToCorrect', { fix }))));
  if (all.length > MAX_FINDINGS) items.push(element('li', t('more', { count: all.length - MAX_FINDINGS })));
  return element('ul', '', ...items);
}

zip.addEventListener('change', () => {
  if (zip.files?.length) check(zip.files);
  // the same file can be chosen again after it was corrected
  zip.value = '';
});
// a file that lands beside the box must not replace the page
for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault());
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (event) => {
  drop.classList.remove('over');
  check(event.dataTransfer?.files);
});
