/** The HTML of the gallery and of the page of an object, written at build time. All words from an object.json are data of a stranger: they go through `foreignHtml`, `foreign` or `escapeHtml`. */
import { MODEL_GLB, type ModelFacts, type ObjectFile } from 'your-map-your-rules/tools/object-check';
import { BESIDE_FILE, GALLERY, IN_REVIEW, LICENCES, MAKE_PAGE, NEEDS_PAGE, needsWorkForm, objectPage, PICTURE_FILE, SHARED_PAGE, WORKSHOP, zipName } from './addresses.ts';
import { bytesText } from './bytes.ts';
import { REASON_TEXT } from './report-text.ts';
import { REPORT_LENGTH } from './name-length.ts';
import { PICTURE } from './picture-size.ts';
import { countryOf, type Country } from './country.ts';
import { escapeHtml, foreign, foreignHtml, text } from './html.ts';
import { t, type MessageKey } from './i18n.ts';
import { KIND_NAME } from './kinds.ts';
import { COUNTRY_TEXT, factsHtml, licenceName, objectFacts, sourcesHtml } from './object-facts.ts';
import { viewHtml } from './view-html.ts';

/** Of both pictures, in pixels. */
export interface PictureSize {
  width: number;
  height: number;
}
export interface ObjectPageData {
  object: ObjectFile;
  model: ModelFacts;
  zipBytes: number;
}

/** What the script of the gallery compares (filter.ts). */
const attribute = (value: string): string => escapeHtml(foreign(value));

export function select(id: string, label: MessageKey, all: MessageKey, choices: readonly (readonly [value: string, key: MessageKey | { name: string }])[]): string {
  if (choices.length < 2) return '';
  const options = choices.map(([value, key]) => `<option value="${escapeHtml(value)}">${typeof key === 'string' ? text(key) : escapeHtml(key.name)}</option>`).join('');
  // "all" has a value that no object has, because an empty one stands for "no country"
  return `<div class="field"><label for="${id}">${text(label)}</label><select id="${id}"><option value="*">${text(all)}</option>${options}</select></div>`;
}

type CardObject = Pick<ObjectFile, 'id' | 'kind' | 'name' | 'author' | 'licence' | 'real' | 'place'>;
/** `picture`: its HTML. */
function card(object: CardObject, address: string, picture: string): string {
  const { id, kind, name, author, licence } = object;
  const country = countryOf(object);
  const facts = [text(KIND_NAME[kind]), ...(country ? [text(COUNTRY_TEXT[country])] : []), escapeHtml(licenceName(licence))];
  return `<li data-id="${id}" data-name="${attribute(name)}" data-author="${attribute(author)}" data-kind="${kind}" data-country="${country ?? ''}">
${picture}
<h2><a href="${address}">${foreignHtml(name)}</a></h2><p>${byAuthor(author)}</p><p>${facts.join(' · ')}</p></li>`;
}

const builtCard = (object: ObjectFile, { width, height }: PictureSize): string => {
  const address = objectPage(object.id);
  return card(object, address, `<img src="${address}${PICTURE_FILE}" width="${width}" height="${height}" alt="" loading="lazy" decoding="async" />`);
};
/** Of an account. `picture`: its address; null while there is none. */
export const sharedCard = ({ picture, ...object }: CardObject & { picture: string | null }): string =>
  card(object, `${SHARED_PAGE}#${object.id}`, picture ? `<img src="${escapeHtml(picture)}" width="${PICTURE.width}" height="${PICTURE.height}" alt="" loading="lazy" decoding="async" />` : NO_PICTURE);
export const NO_PICTURE = `<p class="no-picture">${text('cardNoPicture')}</p>`;

/** The words around the author come from the catalog, the author from a file. */
const byAuthor = (author: string): string => {
  const [before = '', after = ''] = t('cardAuthor', { author: '\n' }).split('\n');
  return `${escapeHtml(before)}${foreignHtml(author)}${escapeHtml(after)}`;
};

export function renderGallery(objects: readonly ObjectFile[], size: PictureSize, reports = false): string {
  // with the objects of accounts, which come later, every choice can fit
  const kinds = (Object.keys(KIND_NAME) as (keyof typeof KIND_NAME)[]).filter((kind) => (reports && kind !== 'vehicle') || objects.some((o) => o.kind === kind)).map((kind) => [kind, KIND_NAME[kind]] as const);
  const found = new Set<Country | undefined>(reports ? [...(Object.keys(COUNTRY_TEXT) as Country[]), undefined] : objects.map(countryOf));
  const countries = [
    ...(Object.keys(COUNTRY_TEXT) as Country[]).filter((c) => found.has(c)).map((c) => [c, COUNTRY_TEXT[c]] as const),
    ...(found.has(undefined) ? [['', 'countryNone'] as const] : []),
  ];
  const sorted = objects.toSorted((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
  const list = `<search class="filters"><div class="field"><label for="search">${text('search')}</label><input id="search" type="search" /></div>
${select('kind', 'filterKind', 'filterKindAll', kinds)}${select('country', 'filterCountry', 'filterCountryAll', countries)}</search>
<p id="count" class="status" role="status" data-count="${text('galleryCount', { count: '{count}' })}" data-none="${text('galleryNone')}">${text('galleryCount', { count: objects.length })}</p>
<ul id="objects" class="gallery"${reports ? ' data-reports=""' : ''}>${sorted.map((object) => builtCard(object, size)).join('\n')}</ul>`;
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${MAKE_PAGE}">${text('makeLink')}</a> <a href="${NEEDS_PAGE}">${text('needsLink')}</a></nav>
<header><h1>${text('galleryTitle')}</h1><p>${text('galleryIntro')}</p></header>
${objects.length || reports ? list : `<p>${text('galleryEmpty')}</p>`}
${reports ? '' : `<p>${text('inReviewIntro')} <a href="${IN_REVIEW}">${text('inReviewLink')}</a></p>`}
</main>`;
}

export const objectTitle = ({ name }: ObjectFile): string => t('objectTitle', { name: foreign(name) });

/** Closed at first. For everybody, also without an account. */
export function reportForm(id: string): string {
  const reasons = Object.entries(REASON_TEXT).map(([reason, key]) => `<option value="${reason}">${text(key)}</option>`).join('');
  return `<details id="report"><summary>${text('reportTitle')}</summary>
<form id="report-form" data-object="${id}"><p>${text('reportIntro')}</p>
<div class="field"><label for="report-reason">${text('reportReason')}</label><select id="report-reason" required><option value="">${text('reportChoose')}</option>${reasons}</select></div>
<div class="field"><label for="report-words">${text('reportWords')}</label><textarea id="report-words" rows="4" maxlength="${REPORT_LENGTH}" autocomplete="off" aria-describedby="report-hint"></textarea><p class="hint" id="report-hint">${text('reportWordsHint', { max: REPORT_LENGTH })}</p></div>
<p id="report-status" class="status" role="status"></p>
<p class="buttons"><button type="submit">${text('reportSend')}</button></p></form></details>`;
}

/** `reports`: people can report objects, and maintainers can hide them. */
export function renderObjectPage({ object, model, zipBytes }: ObjectPageData, picture: PictureSize, reports = false): string {
  const { id, name, sources } = object;
  const home = objectPage(id);
  const facts: [MessageKey, string][] = [
    ...objectFacts(object),
    ['factTriangles', String(model.triangles)],
    ['factMaterials', String(model.materials)],
    ['factImages', String(model.images.length)],
    ['factFile', bytesText(model.bytes)],
  ];
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${GALLERY}">${text('backToGallery')}</a></nav>
<header><h1>${foreignHtml(name)}</h1></header>
<div class="object">
<div id="view" data-state="picture">
${viewHtml(` data-model="${home}${MODEL_GLB}" data-label="${text('previewLabel', { name: foreign(name) })}"`, `<img src="${home}${BESIDE_FILE}" width="${picture.width}" height="${picture.height}" alt="${text('besideAlt', { name: foreign(name) })}" />`)}
</div>
<div>
<section aria-labelledby="facts"><h2 id="facts">${text('factsTitle')}</h2>${factsHtml(facts)}</section>
<section aria-labelledby="download"><h2 id="download">${text('downloadTitle')}</h2>
<ul class="links"><li><a href="${home}${zipName(id)}" download>${text('downloadZip', { size: bytesText(zipBytes) })}</a></li><li><a href="${home}${MODEL_GLB}" download="${id}.glb">${text('downloadModel', { size: bytesText(model.bytes) })}</a></li>
<li><a href="${WORKSHOP}/tree/main/objects/${id}">${text('sourceFolder')}</a></li></ul><p class="hint">${text('downloadNote')}</p><p><a href="${escapeHtml(needsWorkForm(id))}">${text('objectNeedsWork')}</a></p></section>
<section aria-labelledby="sources"><h2 id="sources">${text('sourcesUsedTitle')}</h2>${sourcesHtml(sources)}</section>
${reports ? reportForm(id) : ''}</div></div>
${reports ? `<p id="hidden" hidden>${text('objectHidden')}</p>` : ''}
<p class="hint"><a href="${LICENCES}">${text('licences')}</a></p>
</main>`;
}
