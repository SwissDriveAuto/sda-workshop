/** The HTML of the page "Needs work", written at build time. All words of an issue are data of a stranger. */
import type { ModelKind } from 'your-map-your-rules/tools/object-check';
import { GALLERY, MAKE_PAGE, NEEDS_ON_GITHUB, needsWorkForm, WISH_FORM, WORKSHOP, type Need } from './addresses.ts';
import { countryName } from './country.ts';
import { select } from './gallery-page.ts';
import { escapeHtml, foreign, foreignHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { KIND_NAME } from './kinds.ts';

export const LEVEL_TEXT = { easy: 'levelEasy', medium: 'levelMedium', hard: 'levelHard' } as const satisfies Record<string, MessageKey>;
export type Level = keyof typeof LEVEL_TEXT;
const NEED_TEXT: Readonly<Record<Need, MessageKey>> = { wish: 'needWish', improve: 'needImprove' };

/** An issue, as tools/needs/issues.ts reads it: the texts are short and plain, but not yet HTML. */
export interface NeedEntry {
  number: number;
  need: Need;
  name: string;
  /** Somebody is assigned. Who is not said. */
  taken: boolean;
  place?: string | undefined;
  /** The code of a known country. */
  country?: string | undefined;
  kind?: ModelKind | undefined;
  level?: Level | undefined;
  size?: string | undefined;
  why?: string | undefined;
  sources: readonly { url: string; host: string }[];
}
export interface NeedList {
  /** Undefined: the list could not be read. */
  entries: readonly NeedEntry[] | undefined;
  /** For the person who builds. */
  warning?: string;
}

const attribute = (value: string): string => escapeHtml(foreign(value));

function card({ number, need, name, taken, place, country, kind, level, size, why, sources }: NeedEntry): string {
  const notGiven = text('notGiven');
  const facts: [MessageKey, string][] = [
    ['factCountry', country ? escapeHtml(countryName(country)) : notGiven],
    ['needPlace', place ? foreignHtml(place) : notGiven],
    ['factKind', kind ? text(KIND_NAME[kind]) : notGiven],
    ['filterLevel', level ? text(LEVEL_TEXT[level]) : notGiven],
    ['needSize', size ? foreignHtml(size) : notGiven],
    ...(why ? [['needWhy', foreignHtml(why)] as [MessageKey, string]] : []),
    ['needSources', sources.length ? sources.map(({ url, host }) => `<a href="${escapeHtml(url)}" rel="nofollow noopener noreferrer">${escapeHtml(host)}</a>`).join('<br />') : notGiven],
  ];
  return `<li data-name="${attribute(name)}" data-place="${attribute(place ?? '')}" data-need="${need}" data-kind="${kind ?? ''}" data-level="${level ?? ''}" data-country="${country ?? ''}">
<h2>${foreignHtml(name)}</h2><p>${text(NEED_TEXT[need])}</p>${taken ? `<p class="taken">${text('needTaken')}</p>` : ''}
<dl>${facts.map(([key, value]) => `<dt>${text(key)}</dt><dd>${value}</dd>`).join('')}</dl>
<p><a href="${MAKE_PAGE}">${text('needMake')}</a></p><p><a href="${WORKSHOP}/issues/${number}">${text('needIssue', { number })}</a></p></li>`;
}

/** The choices that the entries have, in the order of the list of all, and "not given" at the end. */
function choices<V extends string>(all: readonly V[], found: ReadonlySet<V | undefined>, label: (value: V) => MessageKey | { name: string }): (readonly [string, MessageKey | { name: string }])[] {
  return [...all.filter((value) => found.has(value)).map((value) => [value, label(value)] as const), ...(found.has(undefined) ? [['', 'notGiven'] as const] : [])];
}

function list(entries: readonly NeedEntry[]): string {
  const countries = [...new Set(entries.flatMap(({ country }) => country ?? []))].sort((a, b) => countryName(a).localeCompare(countryName(b), 'en'));
  const sorted = entries.toSorted((a, b) => a.name.localeCompare(b.name, 'en') || a.number - b.number);
  return `<search class="filters"><div class="field"><label for="search">${text('needsSearch')}</label><input id="search" type="search" /></div>
${[
    select('need', 'filterNeed', 'filterNeedAll', choices(Object.keys(NEED_TEXT) as Need[], new Set(entries.map((e) => e.need)), (need) => NEED_TEXT[need])),
    select('level', 'filterLevel', 'filterLevelAll', choices(Object.keys(LEVEL_TEXT) as Level[], new Set(entries.map((e) => e.level)), (level) => LEVEL_TEXT[level])),
    select('kind', 'filterKind', 'filterKindAll', choices(Object.keys(KIND_NAME) as ModelKind[], new Set(entries.map((e) => e.kind)), (kind) => KIND_NAME[kind])),
    select('country', 'filterCountry', 'filterCountryAll', choices(countries, new Set(entries.map((e) => e.country)), (code) => ({ name: countryName(code) }))),
  ].join('')}</search>
<p id="count" class="status" role="status" data-count="${text('needsCount', { count: '{count}' })}" data-none="${text('needsNone')}">${text('needsCount', { count: entries.length })}</p>
<ul id="objects" class="ways needs">${sorted.map(card).join('\n')}</ul>`;
}

export function renderNeedsPage({ entries }: NeedList): string {
  const body = !entries ? `<p class="state">${text('needsUnread')}</p>` : entries.length ? list(entries) : `<p>${text('needsEmpty')}</p>`;
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${GALLERY}">${text('galleryLink')}</a> <a href="${MAKE_PAGE}">${text('makeLink')}</a></nav>
<header><h1>${text('needsTitle')}</h1><p>${text('needsIntro')}</p></header>
${body}
<p><a href="${escapeHtml(NEEDS_ON_GITHUB)}">${text('needsOnGitHub')}</a></p><p class="hint">${text('needsFresh')}</p>
<section aria-labelledby="add"><h2 id="add">${text('needsAddTitle')}</h2>
<ul class="links"><li><a href="${WISH_FORM}">${text('needsAddWish')}</a></li><li><a href="${needsWorkForm()}">${text('needsAddImprove')}</a></li></ul>
<p class="hint">${text('needsAccount')}</p></section>
</main>`;
}
