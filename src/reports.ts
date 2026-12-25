/** The page "Reports": what people reported, and what a maintainer does about it. */
import type { Action, Reported } from '../server/reports.ts';
import { problemText, type Answer } from './account-text.ts';
import { GALLERY, objectPage, SHARED_PAGE, WORKSHOP } from './addresses.ts';
import { byId, element } from './dom.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { REASON_TEXT } from './report-text.ts';
import { REPORT_PARTS } from './reports-page.ts';
import { once, send } from './request.ts';

const message = byId('message', HTMLElement);
const lists = byId('lists', HTMLElement);
const signedOut = byId('signed-out', HTMLElement);
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function say(text: string, state: 'good' | 'bad' | '' = ''): void {
  message.textContent = text;
  message.dataset.state = state;
}

/** The objects that are in the site itself, by id with their names. The server does not know them. */
async function builtObjects(): Promise<Map<string, string>> {
  try {
    const { objects } = (await (await fetch(`${GALLERY}index.json`)).json()) as { objects: { id: string; name: string }[] };
    return new Map(objects.map(({ id, name }) => [id, name]));
  } catch {
    return new Map();
  }
}

function refused(answer: Answer): void {
  if (answer.body.problem === 'not-found') return say(t('reportsNotYou'));
  signedOut.hidden = answer.body.problem !== 'signed-out';
  say(problemText(answer), 'bad');
}

async function load(note = ''): Promise<void> {
  const [answer, built] = await Promise.all([send('GET', '/api/reports'), builtObjects()]);
  lists.hidden = !answer.ok;
  if (!answer.ok) return refused(answer);
  const objects = answer.body.objects as Reported[];
  const partOf = ({ open, hidden }: Reported): string => (open ? 'open' : hidden ? 'hidden' : 'done');
  for (const part of Object.keys(REPORT_PARTS)) {
    const section = byId(part, HTMLElement);
    const cards = objects.filter((one) => partOf(one) === part).map((one) => card(one, built.get(one.object)));
    section.querySelector('ul')!.replaceChildren(...cards);
    section.hidden = !cards.length;
  }
  byId('none', HTMLElement).hidden = objects.length > 0;
  say(note, note ? 'good' : '');
}

/** `built`: the name of an object of the site itself. */
function card(one: Reported, built: string | undefined): HTMLElement {
  const { object, hidden, author, open } = one;
  const name = foreign(built ?? one.name ?? object);
  const title = element(built === undefined && !author ? 'span' : 'a', name);
  title.dir = 'auto';
  // the own page of a hidden object says only that it is hidden; the one of an account shows it to a maintainer
  if (title instanceof HTMLAnchorElement) title.href = built === undefined ? `${SHARED_PAGE}#${object}` : hidden ? `${WORKSHOP}/tree/main/objects/${object}` : objectPage(object);
  const lines = [element('p', '', element('code', object)), element('p', t(hidden ? 'reportsStateHidden' : 'reportsStateShown'))];
  if (author) lines.push(element('p', author.name ? t('reportsAuthor', { person: author.name }) : t('reportsAuthorNoName')));
  if (author?.blocked) lines.push(element('p', t('reportsBlocked')));
  if (built !== undefined && hidden) lines.push(element('p', t('reportsInGit')));
  if (built === undefined && !author) lines.push(element('p', t('reportsUnknown')));

  const buttons = element('p');
  buttons.className = 'buttons';
  const action = (label: string, body: object, path: string, note: string): void => {
    const button = element('button', label) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => {
      void once(async () => {
        const answer = await send('POST', path, body);
        if (!answer.ok) return refused(answer);
        await load(note);
        message.focus();
      });
    });
    buttons.append(button);
  };
  const act = (what: Action, label: string, note: string): void => action(label, { object, action: what, newest: one.newest }, '/api/reports', note);
  if (hidden) act('show', t('reportsShow'), t('reportsShown', { name }));
  else act('hide', t('reportsHide'), t('reportsNowHidden', { name }));
  if (open) act('close', t('reportsClose'), t('reportsClosed'));
  if (author?.mayBlock) action(t(author.blocked ? 'reportsUnblock' : 'reportsBlock'), { account: author.id, blocked: !author.blocked }, '/api/block', t(author.blocked ? 'reportsNowUnblocked' : 'reportsNowBlocked'));

  const reports = element(
    'ul',
    '',
    ...one.reports.map((report) => {
      const words = element('p', foreign(report.words));
      words.className = 'words';
      words.dir = 'auto';
      const who = report.person ? t('reviewBy', { person: report.person }) : t(report.account ? 'reviewByNobody' : 'reportsVisitor');
      return element('li', '', element('strong', t(REASON_TEXT[report.reason])), element('p', `${who} ${day.format(new Date(report.createdAt))}${report.open ? '' : ` · ${t('reportsLooked')}`}`), ...(report.words ? [words] : []));
    }),
  );
  reports.className = 'findings';
  return element('li', '', element('h3', '', title), ...lines, reports, buttons);
}

addEventListener('pageshow', ({ persisted }) => persisted && void load());
void load();
