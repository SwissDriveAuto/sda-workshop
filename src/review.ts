/** The page "Review": what waits, and one version with everything that a moderator needs to decide. */
import type { BlockedAccount } from '../server/reports.ts';
import { problemText, type Answer } from './account-text.ts';
import { GALLERY } from './addresses.ts';
import { bytesText } from './bytes.ts';
import { byId, element } from './dom.ts';
import { hideGameLink, showGameLink } from './game-link.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { isKindName, KIND_NAME } from './kinds.ts';
import { factsHtml, objectFacts, sourcesHtml } from './object-facts.ts';
import { once, send } from './request.ts';
import { STATE_TEXT, type ReviewState } from './review-text.ts';
import { closeView } from './view.ts';
import { readObject, showModel, type VersionFile } from './version-view.ts';
import { resultParts } from './zip-check.ts';

interface Line {
  id: string;
  name: string;
  kind: string;
  number: number;
  submittedAt: string;
  person: string | null;
  own: boolean;
  update: boolean;
}
interface Review extends Line {
  slug: string;
  hash: string;
  report: Parameters<typeof resultParts>[0];
  before: { number: number; state: ReviewState; reason: string }[];
  mayDecide: boolean;
  /** The account of the author, when this person may block it. */
  block?: string;
  files: VersionFile[];
}

const message = byId('message', HTMLElement);
const parts = { 'signed-out': byId('signed-out', HTMLElement), list: byId('list', HTMLElement), one: byId('one', HTMLElement) };
const form = byId('decide', HTMLFormElement);
const reason = byId('reason', HTMLTextAreaElement);
const title = byId('one-title', HTMLElement);
const approve = form.querySelector<HTMLInputElement>('input[value=approved]')!;
const sameId = byId('same-id', HTMLElement);
const blockStart = byId('block-start', HTMLButtonElement);
const blockConfirm = byId('block-confirm', HTMLElement);
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

let open: Review | undefined;
/** Counts up with each place that is asked for: a late answer for another one is dropped. */
let place = 0;

function say(text: string, state: 'good' | 'bad' | '' = ''): void {
  message.textContent = text;
  message.dataset.state = state;
}
function show(part: keyof typeof parts | undefined): void {
  for (const [key, one] of Object.entries(parts)) one.hidden = key !== part;
  if (part === 'one') return;
  open = undefined;
  closeView();
}
function refused(answer: Answer): void {
  if (answer.body.problem === 'signed-out') show('signed-out');
  say(problemText(answer), 'bad');
}

const personText = ({ person, own }: Line): string => (own ? t('reviewOwn') : person ? t('reviewBy', { person }) : t('reviewByNobody'));

async function showList(mine: number): Promise<void> {
  const answer = await send('GET', '/api/reviews');
  if (mine !== place) return;
  if (!answer.ok) {
    if (answer.body.problem !== 'not-found') return refused(answer);
    show(undefined);
    return say(t('reviewNotYou'));
  }
  const waiting = answer.body.waiting as Line[];
  byId('none', HTMLElement).hidden = waiting.length > 0;
  byId('waiting', HTMLElement).replaceChildren(
    ...waiting.map((line) => {
      const link = element('a', foreign(line.name)) as HTMLAnchorElement;
      link.href = `#${line.id}`;
      link.dir = 'auto';
      const kind = isKindName(line.kind) ? t(KIND_NAME[line.kind]) : line.kind;
      return element('li', '', element('h3', '', link), element('p', kind), element('p', personText(line)), element('p', t(line.update ? 'reviewSinceUpdate' : 'reviewSince', { number: line.number, day: day.format(new Date(line.submittedAt)) })));
    }),
  );
  showBlocked(answer.body.blocked as Parameters<typeof showBlocked>[0]);
  show('list');
}

function askBlock(asked: boolean): void {
  blockConfirm.hidden = !asked;
  blockStart.setAttribute('aria-expanded', String(asked));
}
/** For a maintainer: who is blocked, to let somebody in again. All others get no list, and see nothing of it. */
function showBlocked(accounts: readonly (Omit<BlockedAccount, 'since'> & { since: string })[] = []): void {
  byId('blocked', HTMLElement).hidden = !accounts.length;
  byId('blocked-accounts', HTMLElement).replaceChildren(
    ...accounts.map(({ id, name, since, objects, waiting }) => {
      const title = element('h3', name ? foreign(name) : t('blockedNoName'));
      title.dir = 'auto';
      const lines = [element('p', t('blockedSince', { day: day.format(new Date(since)) }))];
      if (objects.length) lines.push(element('p', t('blockedObjects', { names: objects.map((one) => `"${foreign(one)}"`).join(', ') })));
      if (waiting) lines.push(element('p', t('blockedWaiting', { count: waiting })));
      const button = element('button', t('reportsUnblock')) as HTMLButtonElement;
      button.type = 'button';
      button.addEventListener('click', () => void once(() => setBlocked(id, false)));
      const buttons = element('p', '', button);
      buttons.className = 'buttons';
      return element('li', '', title, ...lines, buttons);
    }),
  );
}
/** Then the list, with what waits now. */
async function setBlocked(account: string, blocked: boolean): Promise<void> {
  const answer = await send('POST', '/api/block', { account, blocked });
  if (!answer.ok) return refused(answer);
  history.replaceState(null, '', location.pathname);
  await go(t(blocked ? 'reportsNowBlocked' : 'reportsNowUnblocked'));
  message.focus();
}

async function showOne(mine: number, id: string): Promise<void> {
  const answer = await send('GET', `/api/review?id=${encodeURIComponent(id)}`);
  if (mine !== place) return;
  if (!answer.ok) {
    if (answer.body.problem !== 'not-found') return refused(answer);
    history.replaceState(null, '', location.pathname);
    return go(t('reviewGone'), 'bad');
  }
  const review = answer.body as unknown as Review;
  closeView();
  show('one');
  open = review;
  title.textContent = foreign(review.name);
  title.dir = 'auto';
  byId('one-from', HTMLElement).textContent = `${personText(review)} ${t(review.update ? 'reviewSinceUpdate' : 'reviewSince', { number: review.number, day: day.format(new Date(review.submittedAt)) })}`;
  byId('report', HTMLElement).replaceChildren(...resultParts(review.report));
  byId('files', HTMLElement).replaceChildren(
    ...review.files.map(({ path, url, bytes }) => {
      const link = element('a', foreign(path)) as HTMLAnchorElement;
      link.href = url;
      link.rel = 'noreferrer';
      link.dir = 'auto';
      return element('li', '', link, element('span', ` ${bytesText(bytes)}`));
    }),
  );
  byId('earlier', HTMLElement).hidden = !review.before.length;
  byId('before', HTMLElement).replaceChildren(
    ...review.before.map(({ number, state, reason: words }) => {
      const text = element('p', words);
      text.className = 'words';
      text.dir = 'auto';
      return element('li', '', element('strong', t('reviewVersionState', { number, state: t(STATE_TEXT[state]) })), text);
    }),
  );
  form.reset();
  form.hidden = !review.mayDecide;
  byId('not-own', HTMLElement).hidden = review.mayDecide;
  byId('block', HTMLElement).hidden = !review.block;
  byId('block-question', HTMLElement).textContent = review.person ? t('blockQuestion', { person: foreign(review.person) }) : t('blockQuestionNoName');
  askBlock(false);
  const [facts, sources] = [byId('facts', HTMLElement), byId('sources', HTMLElement)];
  facts.replaceChildren();
  sources.replaceChildren();
  sameId.hidden = true;
  hideGameLink();
  approve.disabled = false;
  showModel(review.name, review.files);
  void checkId(review);
  const object = await readObject(review.files);
  if (open !== review) return;
  // without the facts nobody can decide
  if (!object) {
    form.hidden = true;
    return say(t('reviewUnread'), 'bad');
  }
  facts.innerHTML = factsHtml([['factId', '<code></code>'], ...objectFacts(object)]);
  facts.querySelector('code')!.textContent = object.id;
  sources.innerHTML = sourcesHtml(object.sources);
  void showGameLink({ review: review.id }, object);
}
/** The objects of the site come from Git, not from the database: the server does not know their ids. */
async function checkId(review: Review): Promise<void> {
  try {
    const answer = await fetch(`${GALLERY}index.json`);
    const { objects } = (await answer.json()) as { objects: { id: string }[] };
    if (open !== review || !objects.some(({ id }) => id === review.slug)) return;
    sameId.textContent = t('reviewSameId', { id: review.slug });
    sameId.hidden = false;
    approve.disabled = true;
    approve.checked = false;
  } catch {
    // the release looks again
  }
}

async function go(note = '', state: 'good' | 'bad' = 'good'): Promise<void> {
  const mine = ++place;
  say(note, note ? state : '');
  const id = location.hash.slice(1);
  await (id && id !== 'content' ? showOne(mine, id) : showList(mine));
}

const choice = (): string => new FormData(form).get('decision')?.toString() ?? '';
form.addEventListener('change', () => (reason.required = choice() !== 'approved'));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const review = open;
  if (!review) return;
  void once(async () => {
    const decision = choice();
    const answer = await send('POST', '/api/review', { id: review.id, hash: review.hash, decision, reason: reason.value });
    const problem = String(answer.body.problem);
    if (!answer.ok && problem !== 'decided' && problem !== 'not-found') return refused(answer);
    history.replaceState(null, '', location.pathname);
    await go(answer.ok ? t('decided', { name: foreign(review.name), state: t(STATE_TEXT[decision as ReviewState]) }) : t(problem === 'decided' ? 'problemDecided' : 'reviewGone'), answer.ok ? 'good' : 'bad');
    message.focus();
  });
});

blockStart.addEventListener('click', () => {
  const asked = blockStart.getAttribute('aria-expanded') !== 'true';
  askBlock(asked);
  if (asked) byId('block-no', HTMLButtonElement).focus();
});
byId('block-no', HTMLButtonElement).addEventListener('click', () => {
  askBlock(false);
  blockStart.focus();
});
byId('block-yes', HTMLButtonElement).addEventListener('click', () => {
  const account = open?.block;
  if (account) void once(() => setBlocked(account, true));
});

addEventListener('hashchange', () => {
  if (location.hash !== '#content') void go();
});
addEventListener('pageshow', ({ persisted }) => persisted && void go());
addEventListener('pagehide', closeView);
void go();
