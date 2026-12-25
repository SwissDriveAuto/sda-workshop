/** The page of an approved object of an account. Everything comes from the server, so a hidden object is not here. */
import type { ShownObject } from '../server/gallery.ts';
import { problemText } from './account-text.ts';
import { bytesText } from './bytes.ts';
import { byId, element } from './dom.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { factsHtml, objectFacts, sourcesHtml } from './object-facts.ts';
import './report.ts';
import { send } from './request.ts';
import { closeView } from './view.ts';
import { showModel } from './version-view.ts';

const title = byId('name', HTMLElement);
const message = byId('message', HTMLElement);
const one = byId('one', HTMLElement);
const report = byId('report-form', HTMLFormElement);
/** Counts up with each object that is asked for: a late answer for another one is dropped. */
let place = 0;

function say(text: string, state: 'bad' | '' = ''): void {
  message.textContent = text;
  message.dataset.state = state;
}

async function load(): Promise<void> {
  const mine = ++place;
  closeView();
  one.hidden = true;
  title.textContent = document.title = t('sharedTitle');
  say(t('accountLoading'));
  const id = location.hash.slice(1);
  const answer = await send('GET', `/api/object?id=${encodeURIComponent(id)}`);
  if (mine !== place) return;
  if (!answer.ok) return say(answer.body.problem === 'not-found' ? t('sharedGone') : problemText(answer), 'bad');
  const { object, files, hidden } = answer.body as unknown as ShownObject;
  const name = foreign(object.name);
  title.textContent = name;
  title.dir = 'auto';
  document.title = t('objectTitle', { name });
  say(hidden ? t('sharedHidden') : '');
  byId('facts', HTMLElement).innerHTML = factsHtml(objectFacts(object));
  byId('sources', HTMLElement).innerHTML = sourcesHtml(object.sources);
  byId('files', HTMLElement).replaceChildren(
    ...files.map(({ path, url, bytes }) => {
      const link = element('a', t(path === 'model.glb' ? 'downloadModel' : 'downloadLicence', { size: bytesText(bytes) })) as HTMLAnchorElement;
      link.href = url;
      link.download = path === 'model.glb' ? `${object.id}.glb` : path;
      link.rel = 'noreferrer';
      return element('li', '', link);
    }),
  );
  report.dataset.object = object.id;
  one.hidden = false;
  showModel(object.name, files);
}

addEventListener('hashchange', () => {
  // the link that jumps over the navigation is no object
  if (location.hash !== '#content') void load();
});
// the addresses of the files work for a few minutes only
addEventListener('pageshow', ({ persisted }) => persisted && void load());
addEventListener('pagehide', closeView);
void load();
