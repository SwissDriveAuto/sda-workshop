/** The cards of the approved objects of the accounts, for the gallery. */
import type { GalleryObject } from '../server/gallery.ts';
import { sharedCard } from './gallery-page.ts';
import { send } from './request.ts';

/** `built`: the ids that the page has already. The object of the site itself counts, as in a release. */
export async function sharedCards(built: ReadonlySet<string>): Promise<HTMLElement[]> {
  const answer = await send('GET', '/api/objects');
  if (!answer.ok) return [];
  const list = document.createElement('ul');
  list.innerHTML = (answer.body.objects as GalleryObject[]).filter(({ id }) => !built.has(id)).map(sharedCard).join('');
  return [...list.children] as HTMLElement[];
}
