/** The page "Make an object": writes the prompts, copies them, and shows what the check says about a zip. */
import { GUIDE, UPLOADS_PAGE } from './addresses.ts';
import { byId, element, onZip } from './dom.ts';
import { t } from './i18n.ts';
import { keepZip } from './kept-zip.ts';
import { isKindName } from './kinds.ts';
import { agentPrompt, chatPrompt, chatPromptWithGuide, reportText, type Wish } from './prompt.ts';
import { checkZipFile, resultParts } from './zip-check.ts';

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

const checkStatus = byId('check-status', HTMLElement);
const details = byId('check-details', HTMLElement);
const report = byId('report-box', HTMLElement);
/** Only there when the uploads are switched on. */
const goOn = document.getElementById('go-on');
let good: File | undefined;
document.getElementById('send-on')?.addEventListener('click', () => {
  // without room in the browser, the person chooses the file again there
  void (good ? keepZip(good).catch(() => undefined) : Promise.resolve()).then(() => location.assign(UPLOADS_PAGE));
});

function say(message: string, state: 'good' | 'bad' | '' = ''): void {
  checkStatus.textContent = message;
  checkStatus.dataset.state = state;
}

onZip((files) => {
  details.replaceChildren();
  report.hidden = true;
  if (goOn) goOn.hidden = true;
  byId('report-status', HTMLElement).textContent = '';
  say(t('checking'));
  checkZipFile(files, (result) => {
    if (typeof result === 'string') return say(result, 'bad');
    const { problems, notes } = result;
    details.append(...(problems.length ? [] : [element('p', t('checkLook'))]), ...resultParts(result));
    report.hidden = !problems.length && !notes.length;
    reportBox.value = report.hidden ? '' : reportText(problems, notes);
    if (problems.length) return say(t('checkBad', { count: problems.length }), 'bad');
    say(t('checkGood'), 'good');
    good = files[0];
    if (goOn) goOn.hidden = false;
  });
});
