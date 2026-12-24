/** The page "Your account": sign in with a code, choose a public name, sign out, delete the account. */
import { problemText, type Answer } from './account-text.ts';
import { t, type MessageKey } from './i18n.ts';

interface Me {
  signedIn: true;
  email: string;
  name: string | null;
  role: 'contributor' | 'reviewer' | 'maintainer';
  /** Signed in a few minutes ago: only then the account can be deleted. */
  fresh: boolean;
}
const ROLES: Readonly<Record<Me['role'], MessageKey>> = { contributor: 'roleContributor', reviewer: 'roleReviewer', maintainer: 'roleMaintainer' };

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) throw new Error(`missing element: ${id}`);
  return element;
}
const message = byId('message', HTMLElement);
const parts = { ask: byId('ask', HTMLFormElement), enter: byId('enter', HTMLFormElement), account: byId('account', HTMLElement) };
const email = byId('email', HTMLInputElement);
const code = byId('code', HTMLInputElement);
const name = byId('name', HTMLInputElement);
const confirm = byId('confirm', HTMLElement);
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

async function send(method: string, path: string, body?: object): Promise<Answer> {
  try {
    const answer = await fetch(path, { method, ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }) });
    const data: unknown = await answer.json();
    return { ok: answer.ok, body: data && typeof data === 'object' ? (data as Record<string, unknown>) : {}, wait: Number(answer.headers.get('retry-after')) || undefined };
  } catch {
    return { ok: false, body: { problem: 'offline' } };
  }
}

let busy = false;
/** Runs one request at a time: a second click does nothing. */
async function once(work: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  try {
    await work();
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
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
  show('account', focus ? (me.name ? message : name) : undefined);
}

async function load(afterSignIn = false): Promise<void> {
  const answer = await send('GET', '/api/me');
  if (!answer.ok) return refused(answer);
  const me = answer.body as unknown as Me | { signedIn: false };
  if (!me.signedIn) {
    say('');
    return show('ask');
  }
  say(me.name ? (afterSignIn ? t('signedInAs', { name: me.name }) : '') : t('nameMissing'), me.name ? 'good' : undefined);
  showAccount(me, afterSignIn);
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
    const answer = await send('DELETE', '/api/me');
    if (answer.body.problem === 'fresh') {
      // signed in long ago: somebody else could sit at this computer
      email.value = byId('own-email', HTMLElement).textContent ?? '';
      show('ask', message);
      return say(t('deleteFresh'), 'bad');
    }
    if (!answer.ok) return refused(answer);
    email.value = '';
    show('ask', message);
    say(t('deleted'), 'good');
  });
});

void load();
