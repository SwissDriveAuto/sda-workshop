/** The gallery and the page "Needs work": search and filter. The list itself is in the page; this script only hides what does not fit. With the uploads on, it adds the approved objects of accounts and takes out the hidden ones. */
import { fits, type Entry } from './filter.ts';
import { hiddenObjects } from './hidden.ts';

const search = document.querySelector<HTMLInputElement>('#search');
const count = document.querySelector<HTMLElement>('#count');
// a filter with nothing to choose is not in the page; the id of a filter is the name of its field in an entry
const selects = [...document.querySelectorAll<HTMLSelectElement>('.filters select')];
const cardsOf = (elements: Iterable<HTMLElement>) => [...elements].map((card) => {
  const { id = '', name = '', author = '', kind = '', country = '', place, level, need } = card.dataset;
  return { id, card, entry: { name, author, kind, country, place, level, need } satisfies Entry };
});
const list = document.querySelector<HTMLElement>('#objects');
let cards = cardsOf(list?.querySelectorAll<HTMLElement>(':scope > li') ?? []);

function show(): void {
  if (!search || !count) return;
  const wanted = { words: search.value, ...Object.fromEntries(selects.map((select) => [select.id, select.value === '*' ? undefined : select.value])) };
  let found = 0;
  for (const { card, entry } of cards) {
    card.hidden = !fits(entry, wanted);
    if (!card.hidden) found++;
  }
  const text = found ? (count.dataset.count ?? '').replace('{count}', String(found)) : (count.dataset.none ?? '');
  // written only when it changes, so that a screen reader does not repeat it
  if (count.textContent !== text) count.textContent = text;
}
for (const input of [search, ...selects]) input?.addEventListener('input', show);
// a browser that comes back to the page can fill the fields in again
addEventListener('pageshow', show);
show();

if (list?.dataset.reports !== undefined) {
  void hiddenObjects().then((hidden) => {
    for (const { id, card } of cards) if (hidden.has(id)) card.remove();
    cards = cards.filter(({ id }) => !hidden.has(id));
    show();
  });
  // approved objects of accounts, between the others by name
  const built = new Set(cards.map(({ id }) => id));
  void import('./shared-cards.ts').then(async ({ sharedCards }) => {
    const more = cardsOf(await sharedCards(built));
    cards = [...cards, ...more].sort((a, b) => a.entry.name.localeCompare(b.entry.name, 'en'));
    list.append(...cards.map(({ card }) => card));
    show();
  });
}
