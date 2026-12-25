/** "See it in the game" on the pages of a draft and of a review: the link to one version, on, off and to copy. */
import type { ObjectFile } from 'your-map-your-rules/tools/object-check';
import { problemText, type Answer } from './account-text.ts';
import { byId } from './dom.ts';
import { t } from './i18n.ts';
import { once, send } from './request.ts';

/** What the server knows the version by: an own object, or a review. */
export type Subject = { object: string; version: number } | { review: string };
const ADDRESS = '/api/preview-link';

const box = byId('game', HTMLElement);
const about = byId('game-about', HTMLElement);
const on = byId('game-on', HTMLElement);
const field = byId('game-link', HTMLInputElement);
const until = byId('game-until', HTMLElement);
const status = byId('game-status', HTMLElement);
const openLink = byId('game-open', HTMLAnchorElement);
const copyButton = byId('game-copy', HTMLButtonElement);
const switchButton = byId('game-switch', HTMLButtonElement);
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** The version that is shown now: a late answer for another one is dropped. */
let shown: Subject | undefined;

function say(words: string, state: 'good' | 'bad' | '' = ''): void {
  status.textContent = words;
  status.dataset.state = state;
}

/** Shows what the server said. */
function fill({ body }: Answer): void {
  const isOn = body.on === true;
  on.hidden = !isOn;
  copyButton.hidden = !isOn;
  field.value = isOn ? String(body.link) : '';
  until.textContent = isOn ? t('gameUntil', { day: day.format(new Date(String(body.endsAt))) }) : '';
  openLink.hidden = typeof body.game !== 'string';
  if (typeof body.game === 'string') openLink.href = body.game;
  else openLink.removeAttribute('href');
  switchButton.hidden = false;
  switchButton.textContent = t(isOn ? 'gameSwitchOff' : 'gameSwitchOn');
  switchButton.dataset.on = String(isOn);
}

export function hideGameLink(): void {
  shown = undefined;
  box.hidden = true;
  for (const each of [on, openLink, copyButton, switchButton]) each.hidden = true;
  field.value = '';
  openLink.removeAttribute('href');
  say('');
}

/** `object`: the object.json of the version. A vehicle can have no place, so it gets nothing here. */
export async function showGameLink(subject: Subject, object: ObjectFile): Promise<void> {
  hideGameLink();
  if (object.kind === 'vehicle') return;
  shown = subject;
  box.hidden = false;
  about.textContent = t(object.place ? 'gameIntro' : 'gameNoPlace');
  if (!object.place) return;
  const answer = await send('GET', `${ADDRESS}?${new URLSearchParams(Object.entries(subject).map(([name, value]) => [name, String(value)]))}`);
  if (shown !== subject) return;
  if (answer.ok) fill(answer);
  else say(problemText(answer), 'bad');
}

switchButton.addEventListener('click', () => {
  const subject = shown;
  if (!subject) return;
  void once(async () => {
    const isOn = switchButton.dataset.on === 'true';
    const answer = await send(isOn ? 'DELETE' : 'POST', ADDRESS, subject);
    if (shown !== subject) return;
    if (!answer.ok) return say(problemText(answer), 'bad');
    fill(answer);
    say(t(isOn ? 'gameIsOff' : 'gameIsOn'), 'good');
  });
});

copyButton.addEventListener('click', () => {
  navigator.clipboard.writeText(field.value).then(
    () => say(t('gameCopied'), 'good'),
    () => {
      field.focus();
      field.select();
      say(t('copyFailed'));
    },
  );
});
