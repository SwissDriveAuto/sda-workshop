/** The page "My objects": the own drafts, one of them with its 3D view, and the upload of a zip. */
import type { ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { problemText, type Answer } from './account-text.ts';
import { bytesText } from './bytes.ts';
import type { CheckResult } from './check.ts';
import { SHARED_PAGE } from './addresses.ts';
import { copyText } from './copy.ts';
import { byId, element, onZip } from './dom.ts';
import { hideGameLink, showGameLink } from './game-link.ts';
import { foreign, text } from './html.ts';
import { t, type MessageKey } from './i18n.ts';
import { forgetZip, keptZip } from './kept-zip.ts';
import { isKindName, KIND_NAME } from './kinds.ts';
import { placeHtml } from './object-facts.ts';
import { readCoordinates, readPosition, zipWithPlace, type Position } from './position.ts';
import { once, send } from './request.ts';
import { sendZip, type Sent } from './upload.ts';
import { ownVersionText, STATE_TEXT, type OwnVersion, type ReviewState } from './review-text.ts';
import { closeView } from './view.ts';
import { readFiles, readObject, showModel, type VersionFile } from './version-view.ts';
import { checkZipFile, resultParts, stopCheck } from './zip-check.ts';

interface DraftLine {
  id: string;
  name: string;
  kind: string;
  version: number;
  changedAt: string;
  state: ReviewState | null;
  approved: number | null;
  hidden: boolean;
}
interface Drafts {
  drafts: DraftLine[];
  used: { drafts: number; bytes: number };
  limits: { objects: number; bytes: number };
}
interface Draft {
  id: string;
  hidden: boolean;
  name: string;
  kind: string;
  number: number;
  report: Pick<CheckResult, 'problems' | 'notes'>;
  versions: (OwnVersion & { createdAt: string })[];
  files: VersionFile[];
  state: ReviewState | null;
  reason: string | null;
  releasedAt: string | null;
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
const placeForm = byId('place', HTMLFormElement);
const placeText = byId('place-text', HTMLInputElement);
const inGallery = byId('in-gallery', HTMLElement);
const front = byId('front', HTMLSelectElement);
const placeStatus = byId('place-status', HTMLElement);
const placeNow = byId('place-now', HTMLElement);
const submitButton = byId('submit', HTMLButtonElement);
const backButton = byId('take-back', HTMLButtonElement);
const title = byId('draft-title', HTMLElement);
const copyReason = byId('copy-reason', HTMLElement);
const copyStatus = byId('copy-reason-status', HTMLElement);

/** The draft that is open; undefined in the list. */
let open: Draft | undefined;
let chosen: File | undefined;
/** Counts up with each place that is asked for: a late answer for another one is dropped. */
let place = 0;
/** Counts up with each file that is chosen or forgotten: the same for a late check. */
let checks = 0;

function say(target: HTMLElement, words: string, state: 'good' | 'bad' | '' = ''): void {
  target.textContent = words;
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
  checks++;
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
    return say(message, t((await keptZip()) ? 'uploadsKept' : 'uploadsSignedOut'));
  }
  const { drafts, used, limits } = answer.body as unknown as Drafts;
  byId('none', HTMLElement).hidden = drafts.length > 0;
  byId('drafts', HTMLElement).replaceChildren(
    ...drafts.map(({ id, name, kind, version: number, changedAt, state, approved, hidden }) => {
      const link = element('a', foreign(name)) as HTMLAnchorElement;
      link.href = `#${id}`;
      link.dir = 'auto';
      return element('li', '', element('h3', '', link), element('p', isKindName(kind) ? t(KIND_NAME[kind]) : kind), element('p', t('draftChanged', { number, day: day.format(new Date(changedAt)) })), element('p', approved && state !== 'approved' ? t('draftStateApproved', { state: t(STATE_TEXT[state ?? 'draft']), number: approved }) : t(STATE_TEXT[state ?? 'draft'])), ...(hidden ? [element('p', t('draftHidden'))] : []));
    }),
  );
  byId('space', HTMLElement).textContent = t('draftsSpace', { drafts: used.drafts, most: limits.objects, used: bytesText(used.bytes), space: bytesText(limits.bytes) });
  show('list');
  // from "Make an object": chosen already, and sent only when the person confirms
  const kept = await keptZip();
  if (!kept || mine !== place) return;
  void forgetZip();
  void useZip([kept]);
  byId('sending-title', HTMLElement).scrollIntoView();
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
  const kept = draft.versions.some((v) => v.state === 'approved');
  byId('delete-question', HTMLElement).textContent = t(kept ? 'draftDeleteQuestionKept' : 'draftDeleteQuestion', { name });
  deleteButton.hidden = draft.versions.every((v) => v.state === 'approved');
  version.replaceChildren(
    ...draft.versions.map(({ number, createdAt, state: versionState }) => {
      const option = element('option', `${t('draftChanged', { number, day: day.format(new Date(createdAt)) })} · ${t(STATE_TEXT[versionState ?? 'draft'])}`) as HTMLOptionElement;
      option.value = String(number);
      option.selected = number === draft.number;
      return option;
    }),
  );
  const facts = byId('facts', HTMLElement);
  facts.replaceChildren(...resultParts(draft.report));
  showReview(draft);
  showModel(draft.name, draft.files);
  placeForm.hidden = true;
  inGallery.hidden = true;
  hideGameLink();
  placeForm.reset();
  askFront();
  placeNow.replaceChildren();
  // the facts are in the file of the object; without them the rest of the page works
  const object = await readObject(draft.files);
  if (!object || open !== draft) return;
  facts.replaceChildren(...resultParts({ ...draft.report, object }));
  inGallery.hidden = draft.state !== 'approved' || draft.hidden;
  inGallery.querySelector('a')!.href = `${SHARED_PAGE}#${object.id}`;
  placeNow.innerHTML = placeHtml(object) ?? text('placeNone');
  // the standard has no place for a vehicle, and only the newest version can become a new one
  placeForm.hidden = object.kind === 'vehicle' || draft.versions[0]?.number !== draft.number;
  if (draft.state !== 'refused' && !draft.hidden) void showGameLink({ object: draft.id, version: draft.number }, object);
}
/** Where the review of the shown version is, and what the author can do. */
function showReview(draft: Draft): void {
  const { state, reason, number, versions } = draft;
  byId('review-state', HTMLElement).textContent = ownVersionText(draft);
  const words = byId('reason', HTMLElement);
  words.textContent = reason ?? '';
  words.hidden = !reason;
  copyReason.hidden = state !== 'needs-changes';
  copyStatus.textContent = '';
  const newest = versions[0]?.number === number;
  submitButton.hidden = state !== null || !newest || versions.some((v) => v.state === 'in-review');
  backButton.hidden = state !== 'in-review';
}
byId('copy-reason-button', HTMLButtonElement).addEventListener('click', () => {
  const words = byId('reason', HTMLElement);
  void copyText(words.textContent ?? '', words, copyStatus);
});
function onReview(button: HTMLButtonElement, method: 'POST' | 'DELETE', done: MessageKey): void {
  button.addEventListener('click', () => {
    const draft = open;
    if (!draft) return;
    void once(async () => {
      const answer = await send(method, '/api/draft/review', { id: draft.id, version: draft.number });
      const problem = String(answer.body.problem);
      if (!answer.ok && !['decided', 'reviewed', 'in-review', 'newer'].includes(problem)) return refused(answer);
      // changed on another tab or by a moderator: what is true now shows with the reason
      await go(answer.ok ? t(done) : problemText(answer), answer.ok ? 'good' : 'bad', method === 'DELETE' ? draft.number : undefined);
      message.focus();
    });
  });
}
onReview(submitButton, 'POST', 'reviewSent');
onReview(backButton, 'DELETE', 'reviewBack');

/** Shows what the address names. */
async function go(note = '', state: 'good' | 'bad' = 'good', wanted?: number): Promise<void> {
  const mine = ++place;
  clearFile();
  say(message, note, note ? state : '');
  const id = location.hash.slice(1);
  await (id && id !== 'content' ? showDraft(mine, id, wanted) : showList(mine));
}

/** The place of the newest version, also while an older one is shown. */
async function lastPlace(id: string): Promise<ObjectPlace | undefined> {
  const answer = await send('GET', `/api/draft?id=${encodeURIComponent(id)}`);
  return answer.ok ? (await readObject((answer.body as unknown as Draft).files))?.place : undefined;
}
async function useZip(files: readonly File[]): Promise<void> {
  clearFile();
  const mine = checks;
  say(checkStatus, t('checking'));
  const before = open && (await lastPlace(open.id));
  if (mine !== checks) return;
  checkZipFile(files, (result) => {
    if (typeof result === 'string') return say(checkStatus, result, 'bad');
    details.replaceChildren(...resultParts(result));
    if (result.problems.length) return say(checkStatus, t('uploadBad', { count: result.problems.length }), 'bad');
    chosen = result.placed ? new File([result.placed], 'object.zip') : files[0];
    form.hidden = false;
    say(checkStatus, result.placed ? `${t('checkGood')} ${t('placeKept')}` : t('checkGood'), 'good');
  }, before);
}
onZip((files) => void useZip(files));

/** The game says where the front looks; the map does not, so then the page asks. */
function askFront(): void {
  front.disabled = !Array.isArray(readCoordinates(placeText.value));
  byId('front-field', HTMLElement).hidden = front.disabled;
  say(placeStatus, '');
}
placeText.addEventListener('input', askFront);
const WRONG_PLACE = { outside: 'placeOutside', system: 'placeSystem', unreadable: 'placeUnreadable' } as const;
function chosenPlace(): Position | keyof typeof WRONG_PLACE {
  const position = readPosition(placeText.value);
  if (position !== 'unreadable') return position;
  const at = readCoordinates(placeText.value);
  return typeof at === 'string' ? at : { at, heading: Number(front.value) };
}

// a new place is a new version like any other: the same check, the same confirmation, the same way
placeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const draft = open;
  if (!draft) return;
  const position = chosenPlace();
  if (typeof position === 'string') return say(placeStatus, t(WRONG_PLACE[position]), 'bad');
  void once(async () => {
    say(placeStatus, t('checking'));
    const files = await readFiles(draft.files);
    if (open !== draft) return;
    if (!files) return say(placeStatus, t('placeNoFiles'), 'bad');
    say(placeStatus, t('placeNext'), 'good');
    void useZip([new File([zipWithPlace(files, position)], 'object.zip')]);
    byId('sending-title', HTMLElement).scrollIntoView();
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
    await go(t(draft.versions.some((v) => v.state === 'approved') ? 'draftDeletedKept' : 'draftDeleted', { name: foreign(draft.name) }));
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
