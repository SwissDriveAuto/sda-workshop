/** The page "My objects": the own drafts, one of them with its 3D view, and the upload of a zip. */
import { problemText, type Answer } from './account-text.ts';
import { bytesText } from './bytes.ts';
import type { CheckResult } from './check.ts';
import { byId, element, onZip } from './dom.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { isKindName, KIND_NAME } from './kinds.ts';
import { once, send } from './request.ts';
import { sendZip, type Sent } from './upload.ts';
import { closeView, openView } from './view.ts';
import { checkZipFile, resultParts, stopCheck } from './zip-check.ts';

interface DraftLine {
  id: string;
  name: string;
  kind: string;
  version: number;
  changedAt: string;
}
interface Drafts {
  drafts: DraftLine[];
  used: { drafts: number; bytes: number };
  limits: { objects: number; bytes: number };
}
interface Draft {
  id: string;
  name: string;
  kind: string;
  number: number;
  report: Pick<CheckResult, 'problems' | 'notes'>;
  versions: { number: number; createdAt: string }[];
  files: { path: string; url: string }[];
}

const message = byId('message', HTMLElement);
const parts = { 'signed-out': byId('signed-out', HTMLElement), list: byId('list', HTMLElement), draft: byId('draft', HTMLElement) };
const sending = byId('sending', HTMLElement);
const checkStatus = byId('check-status', HTMLElement);
const details = byId('check-details', HTMLElement);
const form = byId('send', HTMLFormElement);
const agree = byId('agree', HTMLInputElement);
const version = byId('version', HTMLSelectElement);
const question = byId('confirm', HTMLElement);
const deleteButton = byId('delete', HTMLButtonElement);
const title = byId('draft-title', HTMLElement);

/** The draft that is open; undefined in the list. */
let open: Draft | undefined;
let chosen: File | undefined;
/** Counts up with each place that is asked for: a late answer for another one is dropped. */
let place = 0;

function say(target: HTMLElement, text: string, state: 'good' | 'bad' | '' = ''): void {
  target.textContent = text;
  target.dataset.state = state;
}
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function show(part: keyof typeof parts): void {
  for (const [key, one] of Object.entries(parts)) one.hidden = key !== part;
  sending.hidden = part === 'signed-out';
  if (part !== 'draft') {
    open = undefined;
    closeView();
  }
  byId('sending-title', HTMLElement).textContent = t(part === 'draft' ? 'uploadVersionTitle' : 'uploadTitle');
  byId('sending-intro', HTMLElement).textContent = t(part === 'draft' ? 'uploadVersionIntro' : 'uploadIntro');
  askDelete(false);
}
function askDelete(on: boolean): void {
  question.hidden = !on;
  deleteButton.setAttribute('aria-expanded', String(on));
}
function refused(answer: Answer, where = message): void {
  if (answer.body.problem === 'signed-out') {
    show('signed-out');
    where = message;
  }
  say(where, problemText(answer), 'bad');
}

/** Forgets the chosen file and what the check said about it. */
function clearFile(): void {
  stopCheck();
  chosen = undefined;
  form.hidden = true;
  agree.checked = false;
  details.replaceChildren();
  say(checkStatus, '');
}

async function showList(mine: number): Promise<void> {
  const answer = await send('GET', '/api/drafts');
  if (mine !== place) return;
  if (!answer.ok) {
    if (answer.body.problem !== 'signed-out') return refused(answer);
    show('signed-out');
    return say(message, t('uploadsSignedOut'));
  }
  const { drafts, used, limits } = answer.body as unknown as Drafts;
  byId('none', HTMLElement).hidden = drafts.length > 0;
  byId('drafts', HTMLElement).replaceChildren(
    ...drafts.map(({ id, name, kind, version: number, changedAt }) => {
      const link = element('a', foreign(name)) as HTMLAnchorElement;
      link.href = `#${id}`;
      link.dir = 'auto';
      return element('li', '', element('h3', '', link), element('p', isKindName(kind) ? t(KIND_NAME[kind]) : kind), element('p', t('draftChanged', { number, day: day.format(new Date(changedAt)) })));
    }),
  );
  byId('space', HTMLElement).textContent = t('draftsSpace', { drafts: used.drafts, most: limits.objects, used: bytesText(used.bytes), space: bytesText(limits.bytes) });
  show('list');
}

/** `wanted`: a version; undefined for the newest. */
async function showDraft(mine: number, id: string, wanted?: number): Promise<void> {
  const answer = await send('GET', `/api/draft?id=${encodeURIComponent(id)}${wanted ? `&version=${wanted}` : ''}`);
  if (mine !== place) return;
  if (!answer.ok) {
    if (answer.body.problem !== 'not-found') return refused(answer);
    history.replaceState(null, '', location.pathname);
    return go(t('draftGone'), 'bad');
  }
  const draft = answer.body as unknown as Draft;
  closeView();
  show('draft');
  open = draft;
  const name = foreign(draft.name);
  title.textContent = name;
  title.dir = 'auto';
  byId('delete-question', HTMLElement).textContent = t('draftDeleteQuestion', { name });
  version.replaceChildren(
    ...draft.versions.map(({ number, createdAt }) => {
      const option = element('option', t('draftChanged', { number, day: day.format(new Date(createdAt)) })) as HTMLOptionElement;
      option.value = String(number);
      option.selected = number === draft.number;
      return option;
    }),
  );
  const facts = byId('facts', HTMLElement);
  facts.replaceChildren(...resultParts(draft.report));
  const box = byId('preview', HTMLElement);
  box.dataset.model = draft.files.find((file) => file.path === 'model.glb')?.url ?? '';
  box.dataset.label = t('previewLabel', { name });
  void openView();
  // the facts are in the file of the object; without them the rest of the page works
  const object = await readObject(draft);
  if (object && open === draft) facts.replaceChildren(...resultParts({ ...draft.report, object }));
}
async function readObject(draft: Draft): Promise<CheckResult['object'] | undefined> {
  try {
    const answer = await fetch(draft.files.find((file) => file.path === 'object.json')?.url ?? '');
    // the server took it only after the check, so the fields are those of the standard
    return answer.ok ? ((await answer.json()) as CheckResult['object']) : undefined;
  } catch {
    return undefined;
  }
}

/** Shows what the address names. */
async function go(note = '', state: 'good' | 'bad' = 'good', wanted?: number): Promise<void> {
  const mine = ++place;
  clearFile();
  say(message, note, note ? state : '');
  const id = location.hash.slice(1);
  await (id && id !== 'content' ? showDraft(mine, id, wanted) : showList(mine));
}

onZip((files) => {
  clearFile();
  say(checkStatus, t('checking'));
  checkZipFile(files, (result) => {
    if (typeof result === 'string') return say(checkStatus, result, 'bad');
    details.replaceChildren(...resultParts(result));
    if (result.problems.length) return say(checkStatus, t('uploadBad', { count: result.problems.length }), 'bad');
    chosen = files[0];
    form.hidden = false;
    say(checkStatus, t('checkGood'), 'good');
  });
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const file = chosen;
  if (!file) return;
  void once(async () => {
    const from = place;
    const object = open?.id;
    say(checkStatus, t('uploadSending'));
    const sent: Sent = await sendZip(file, Number(form.dataset.confirmation), object);
    if ('answer' in sent) return refused(sent.answer, checkStatus);
    if ('problems' in sent) {
      form.hidden = true;
      details.replaceChildren(...resultParts(sent));
      return say(checkStatus, t('uploadBad', { count: sent.problems.length }), 'bad');
    }
    const done = t(object ? 'uploadVersionDone' : 'uploadDone');
    // somebody who went to another draft meanwhile stays there
    if (place !== from) return say(message, done, 'good');
    history.replaceState(null, '', `#${sent.object}`);
    await go(done);
    title.focus();
  });
});

version.addEventListener('change', () => void go('', undefined, Number(version.value)));
deleteButton.addEventListener('click', () => {
  askDelete(question.hidden === true);
  if (!question.hidden) byId('delete-no', HTMLButtonElement).focus();
});
byId('delete-no', HTMLButtonElement).addEventListener('click', () => {
  askDelete(false);
  deleteButton.focus();
});
byId('delete-yes', HTMLButtonElement).addEventListener('click', () => {
  const draft = open;
  if (!draft) return;
  void once(async () => {
    const answer = await send('DELETE', '/api/draft', { id: draft.id });
    if (!answer.ok && answer.body.problem !== 'not-found') return refused(answer);
    history.replaceState(null, '', location.pathname);
    await go(t('draftDeleted', { name: foreign(draft.name) }));
    message.focus();
  });
});

addEventListener('hashchange', () => {
  // the link to the content for the keyboard is no place
  if (location.hash !== '#content') void go();
});
// signed in on another tab, or back from the page of the account: look again; the addresses of the files are old too
addEventListener('pageshow', ({ persisted }) => persisted && void go());
addEventListener('pagehide', closeView);
void go();
