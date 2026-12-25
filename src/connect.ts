/** The page on which a person lets a game read the own objects. The server says which game asks and where it goes back to: the page never takes an address from its own address. */
import { problemText, type Answer } from './account-text.ts';
import { ACCOUNT_PAGE } from './addresses.ts';
import { byId } from './dom.ts';
import { t } from './i18n.ts';
import { once, send } from './request.ts';

interface Asked {
  game: string;
  cancel: string;
  /** Null: nobody is signed in. */
  person: { id: string; name: string } | null;
}

const message = byId('message', HTMLElement);
const request = byId('request', HTMLElement);
const yes = byId('yes', HTMLButtonElement);
let asked: Asked | undefined;

function refused(answer: Answer): void {
  message.textContent = problemText(answer);
  message.dataset.state = 'bad';
  message.hidden = false;
}

async function load(): Promise<void> {
  const answer = await send('GET', `/api/connect${location.search}`);
  request.hidden = !answer.ok;
  if (!answer.ok) return refused(answer);
  asked = answer.body as unknown as Asked;
  const { game, person } = asked;
  message.hidden = true;
  byId('wants', HTMLElement).textContent = t('connectWants', { game });
  byId('who', HTMLElement).textContent = person ? t('connectAs', { name: person.name }) : t('connectSignedOut');
  // the page of the account comes back here with the same request
  for (const link of request.querySelectorAll('a')) link.href = `${ACCOUNT_PAGE}${location.search}`;
  byId('other', HTMLElement).hidden = yes.hidden = !person;
  byId('sign-in', HTMLElement).hidden = !!person;
}

yes.addEventListener('click', () => {
  void once(async () => {
    const answer = await send('POST', '/api/connect', { ...Object.fromEntries(new URLSearchParams(location.search)), person: asked?.person?.id });
    if (answer.ok) return location.replace(String(answer.body.address));
    // signed out, or somebody else is signed in now: the page shows who
    if (answer.body.problem === 'signed-out') await load();
    refused(answer);
    message.focus();
  });
});
byId('cancel', HTMLButtonElement).addEventListener('click', () => {
  if (asked) location.replace(asked.cancel);
});
// back from another page: somebody else can be signed in
addEventListener('pageshow', ({ persisted }) => persisted && void load());

void load();
