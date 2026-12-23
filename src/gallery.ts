/** The gallery: search and filter. The list itself is in the page; this script only hides what does not fit. */
import { fits, type Entry } from './filter.ts';

const search = document.querySelector<HTMLInputElement>('#search');
const count = document.querySelector<HTMLElement>('#count');
// a filter with nothing to choose is not in the page
const kind = document.querySelector<HTMLSelectElement>('#kind');
const country = document.querySelector<HTMLSelectElement>('#country');
const cards = [...document.querySelectorAll<HTMLElement>('#objects > li')].map((card) => {
  const { name = '', author = '', kind = '', country = '' } = card.dataset;
  return { card, entry: { name, author, kind, country } satisfies Entry };
});
const chosen = (select: HTMLSelectElement | null): string | undefined => (!select || select.value === '*' ? undefined : select.value);

function show(): void {
  if (!search || !count) return;
  const wanted = { words: search.value, kind: chosen(kind), country: chosen(country) };
  let found = 0;
  for (const { card, entry } of cards) {
    card.hidden = !fits(entry, wanted);
    if (!card.hidden) found++;
  }
  const text = found ? (count.dataset.count ?? '').replace('{count}', String(found)) : (count.dataset.none ?? '');
  // written only when it changes, so that a screen reader does not repeat it
  if (count.textContent !== text) count.textContent = text;
}
for (const input of [search, kind, country]) input?.addEventListener('input', show);
// a browser that comes back to the page can fill the fields in again
addEventListener('pageshow', show);
show();
