/** The page "Your account": sign in with a code, choose a public name, sign out, delete the account. */
import { problemText, type Answer } from './account-text.ts';
import { CONNECT } from './addresses.ts';
import { byId, element } from './dom.ts';
import { t, type MessageKey } from './i18n.ts';
import { forgetZip } from './kept-zip.ts';
import { once, send } from './request.ts';

interface Me {
  signedIn: true;
  email: string;
  name: string | null;
  role: 'contributor' | 'reviewer' | 'maintainer';
  /** Something of the person is approved, and stays. */
  approved: boolean;
  /** Signed in a few minutes ago: only then the account can be deleted. */
  fresh: boolean;
}
const ROLES: Readonly<Record<Me['role'], MessageKey>> = { contributor: 'roleContributor', reviewer: 'roleReviewer', maintainer: 'roleMaintainer' };

const message = byId('message', HTMLElement);
const parts = { ask: byId('ask', HTMLFormElement), enter: byId('enter', HTMLFormElement), account: byId('account', HTMLElement) };
const email = byId('email', HTMLInputElement);
const code = byId('code', HTMLInputElement);
const name = byId('name', HTMLInputElement);
const confirm = byId('confirm', HTMLElement);
const keepName = byId('keep-name', HTMLInputElement);
const deleteButton = byId('delete', HTMLButtonElement);

/** The address that the last code went to. It stays in this page: never in its address or in the browser's storage. */
let asked = '';

function say(text: string, state?: 'good' | 'bad'): void {
  message.textContent = text;
  if (state) message.dataset.state = state;
  else delete message.dataset.state;
}
/** Shows one part of the page, with the focus where the person goes on. */
function show(part: keyof typeof parts, focus?: HTMLElement): void {
  for (const [key, element] of Object.entries(parts)) element.hidden = key !== part;
  askDelete(false);
  focus?.focus();
}
function askDelete(open: boolean): void {
  confirm.hidden = !open;
  deleteButton.setAttribute('aria-expanded', String(open));
}

/** Says what went wrong. Signed out meanwhile: back to the start. */
function refused(answer: Answer): void {
  if (answer.body.problem === 'signed-out') show('ask', email);
  say(problemText(answer), 'bad');
}

function showAccount(me: Me, focus = false): void {
  byId('own-email', HTMLElement).textContent = me.email;
  byId('own-role', HTMLElement).textContent = t(ROLES[me.role]);
  name.value = me.name ?? '';
  const moderate = document.getElementById('moderate');
  if (moderate) moderate.hidden = me.role === 'contributor';
  const maintain = document.getElementById('maintain');
  if (maintain) maintain.hidden = me.role !== 'maintainer';
  byId('keep', HTMLElement).hidden = !me.approved;
  keepName.checked = false;
  show('account', focus ? (me.name ? message : name) : undefined);
}

/** The switch for the mails to a moderator, where the site has reviews. */
async function showMails({ role }: Me): Promise<void> {
  const line = document.getElementById('mails');
  if (!line) return;
  line.hidden = true;
  if (role === 'contributor') return;
  const answer = await send('GET', '/api/reviews/mails');
  if (!answer.ok) return refused(answer);
  const box = byId('review-mails', HTMLInputElement);
  let saved = answer.body.on === true;
  box.checked = saved;
  box.onchange = () => {
    const on = box.checked;
    void once(async () => {
      const changed = await send('PUT', '/api/reviews/mails', { on });
      if (!changed.ok) return refused(changed);
      saved = on;
      say(t(on ? 'mailsOn' : 'mailsOff'), 'good');
    }).then(() => void (box.checked = saved));
  };
  line.hidden = false;
}

interface Connection {
  id: string;
  game: string;
  createdAt: string;
  usedAt: string;
}
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });
/** The connected games, where the site has this part. */
async function showGames(): Promise<void> {
  const list = document.getElementById('games-list');
  if (!list) return;
  const answer = await send('GET', '/api/connections');
  if (!answer.ok) return refused(answer);
  const connections = answer.body.connections as Connection[];
  byId('games-none', HTMLElement).hidden = connections.length > 0;
  list.replaceChildren(
    ...connections.map(({ id, game, createdAt, usedAt }) => {
      const end = element('button', t('gamesEnd')) as HTMLButtonElement;
      end.type = 'button';
      end.setAttribute('aria-label', t('gamesEndOf', { game }));
      end.addEventListener('click', () => {
        void once(async () => {
          const ended = await send('DELETE', '/api/connections', { id });
          if (!ended.ok) return refused(ended);
          await showGames();
          say(t('gamesEnded', { game }), 'good');
          message.focus();
        });
      });
      return element('li', '', element('h3', game), element('p', t('gamesDays', { day: day.format(new Date(createdAt)), used: day.format(new Date(usedAt)) })), element('p', '', end));
    }),
  );
}

async function load(afterSignIn = false): Promise<void> {
  const answer = await send('GET', '/api/me');
  if (!answer.ok) return refused(answer);
  const me = answer.body as unknown as Me | { signedIn: false };
  if (!me.signedIn) {
    say('');
    return show('ask');
  }
  // a game asked to be connected (`connect.ts`): back to its question, on this site only
  if (afterSignIn && new URLSearchParams(location.search).has('client_id')) return location.replace(`${CONNECT}${location.search}`);
  say(me.name ? (afterSignIn ? t('signedInAs', { name: me.name }) : '') : t('nameMissing'), me.name ? 'good' : undefined);
  showAccount(me, afterSignIn);
  await showMails(me);
  await showGames();
}

async function askCode(address: string): Promise<void> {
  say(t('codeSending'));
  const answer = await send('POST', '/api/sign-in/code', { email: address });
  if (!answer.ok) return refused(answer);
  asked = address;
  byId('sent', HTMLElement).textContent = t('codeSent', { email: address, minutes: String(answer.body.minutes) });
  code.value = '';
  say('');
  show('enter', code);
}

parts.ask.addEventListener('submit', (event) => {
  event.preventDefault();
  void once(() => askCode(email.value.trim()));
});
byId('again', HTMLButtonElement).addEventListener('click', () => void once(() => askCode(asked)));
byId('other', HTMLButtonElement).addEventListener('click', () => {
  say('');
  show('ask', email);
});
parts.enter.addEventListener('submit', (event) => {
  event.preventDefault();
  void once(async () => {
    const answer = await send('POST', '/api/sign-in', { email: asked, code: code.value });
    if (answer.ok) return load(true);
    refused(answer);
    code.select();
  });
});
byId('naming', HTMLFormElement).addEventListener('submit', (event) => {
  event.preventDefault();
  void once(async () => {
    const answer = await send('PUT', '/api/me/name', { name: name.value });
    if (!answer.ok) return refused(answer);
    name.value = String(answer.body.name);
    say(t('nameSaved', { name: name.value }), 'good');
  });
});
byId('sign-out', HTMLButtonElement).addEventListener('click', () => {
  void once(async () => {
    const answer = await send('POST', '/api/sign-out');
    if (!answer.ok) return refused(answer);
    // the next person at this computer must not get it
    await forgetZip();
    show('ask', message);
    say(t('signedOut'), 'good');
  });
});
deleteButton.addEventListener('click', () => {
  const open = deleteButton.getAttribute('aria-expanded') !== 'true';
  askDelete(open);
  if (open) byId('delete-no', HTMLButtonElement).focus();
});
byId('delete-no', HTMLButtonElement).addEventListener('click', () => {
  askDelete(false);
  deleteButton.focus();
});
byId('delete-yes', HTMLButtonElement).addEventListener('click', () => {
  void once(async () => {
    const answer = await send('DELETE', '/api/me', { keepName: keepName.checked });
    if (answer.body.problem === 'fresh') {
      // signed in long ago: somebody else could sit at this computer
      email.value = byId('own-email', HTMLElement).textContent ?? '';
      show('ask', message);
      return say(t('deleteFresh'), 'bad');
    }
    if (!answer.ok) return refused(answer);
    await forgetZip();
    email.value = '';
    show('ask', message);
    say(t('deleted'), 'good');
  });
});

void load();
