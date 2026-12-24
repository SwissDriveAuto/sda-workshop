/** The HTML of the gallery and of the page of an object, written at build time. All words from an object.json are data of a stranger: they go through `foreignHtml`, `foreign` or `escapeHtml`. */
import { LICENCES as OPEN_LICENCES, MODEL_GLB, type ModelFacts, type ObjectFile, type ObjectSource } from 'your-map-your-rules/tools/object-check';
import { BESIDE_FILE, GALLERY, IN_REVIEW, LICENCES, MAKE_PAGE, NEEDS_PAGE, needsWorkForm, objectPage, PICTURE_FILE, WORKSHOP, zipName } from './addresses.ts';
import { bytesText } from './bytes.ts';
import { countryOf, type Country } from './country.ts';
import { escapeHtml, foreign, foreignHtml, text } from './html.ts';
import { t, type MessageKey } from './i18n.ts';
import { KIND_NAME, KIND_TEXT } from './kinds.ts';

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

const COUNTRY_TEXT: Readonly<Record<Country, MessageKey>> = { ch: 'countrySwitzerland' };

/** What the script of the gallery compares (filter.ts). */
const attribute = (value: string): string => escapeHtml(foreign(value));

export function select(id: string, label: MessageKey, all: MessageKey, choices: readonly (readonly [value: string, key: MessageKey | { name: string }])[]): string {
  if (choices.length < 2) return '';
  const options = choices.map(([value, key]) => `<option value="${escapeHtml(value)}">${typeof key === 'string' ? text(key) : escapeHtml(key.name)}</option>`).join('');
  // "all" has a value that no object has, because an empty one stands for "no country"
  return `<div class="field"><label for="${id}">${text(label)}</label><select id="${id}"><option value="*">${text(all)}</option>${options}</select></div>`;
}

function card(object: ObjectFile, { width, height }: PictureSize): string {
  const { id, kind, name, author, licence } = object;
  const country = countryOf(object);
  const facts = [text(KIND_NAME[kind]), ...(country ? [text(COUNTRY_TEXT[country])] : []), escapeHtml(licenceName(licence))];
  return `<li data-name="${attribute(name)}" data-author="${attribute(author)}" data-kind="${kind}" data-country="${country ?? ''}">
<img src="${objectPage(id)}${PICTURE_FILE}" width="${width}" height="${height}" alt="" loading="lazy" decoding="async" />
<h2><a href="${objectPage(id)}">${foreignHtml(name)}</a></h2><p>${byAuthor(author)}</p><p>${facts.join(' · ')}</p></li>`;
}

/** The words around the author come from the catalog, the author from a file. */
const byAuthor = (author: string): string => {
  const [before = '', after = ''] = t('cardAuthor', { author: '\n' }).split('\n');
  return `${escapeHtml(before)}${foreignHtml(author)}${escapeHtml(after)}`;
};

export function renderGallery(objects: readonly ObjectFile[], size: PictureSize): string {
  const kinds = (Object.keys(KIND_NAME) as (keyof typeof KIND_NAME)[]).filter((kind) => objects.some((o) => o.kind === kind)).map((kind) => [kind, KIND_NAME[kind]] as const);
  const found = new Set(objects.map(countryOf));
  const countries = [
    ...(Object.keys(COUNTRY_TEXT) as Country[]).filter((c) => found.has(c)).map((c) => [c, COUNTRY_TEXT[c]] as const),
    ...(found.has(undefined) ? [['', 'countryNone'] as const] : []),
  ];
  const sorted = objects.toSorted((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
  const list = `<search class="filters"><div class="field"><label for="search">${text('search')}</label><input id="search" type="search" /></div>
${select('kind', 'filterKind', 'filterKindAll', kinds)}${select('country', 'filterCountry', 'filterCountryAll', countries)}</search>
<p id="count" class="status" role="status" data-count="${text('galleryCount', { count: '{count}' })}" data-none="${text('galleryNone')}">${text('galleryCount', { count: objects.length })}</p>
<ul id="objects" class="gallery">${sorted.map((object) => card(object, size)).join('\n')}</ul>`;
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${MAKE_PAGE}">${text('makeLink')}</a> <a href="${NEEDS_PAGE}">${text('needsLink')}</a></nav>
<header><h1>${text('galleryTitle')}</h1><p>${text('galleryIntro')}</p></header>
${objects.length ? list : `<p>${text('galleryEmpty')}</p>`}
<p>${text('inReviewIntro')} <a href="${IN_REVIEW}">${text('inReviewLink')}</a></p>
</main>`;
}

const licenceName = (id: string): string => (Object.hasOwn(OPEN_LICENCES, id) ? OPEN_LICENCES[id]!.name : id);
const licenceLink = (id: string): string => `<a href="https://spdx.org/licenses/${encodeURIComponent(id)}.html" rel="noopener noreferrer">${escapeHtml(licenceName(id))}</a>`;

/** An address from an object.json. It shows itself as it is, also when the letters only look like others, and without a name in front of the real server. */
export function foreignLink(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  [url.username, url.password] = ['', ''];
  const shown = escapeHtml(url.href);
  return `<a href="${shown}" rel="nofollow noopener noreferrer">${shown}</a>`;
}

const SOURCE_TEXT: Readonly<Record<ObjectSource['use'], MessageKey>> = { model: 'sourceModel', texture: 'sourceTexture', measure: 'sourceMeasure' };
function source({ use, title, author, url, licence }: ObjectSource): string {
  const lines = [
    text(SOURCE_TEXT[use], { title: foreign(title) }),
    // (the check asks for these fields only when a part of the source is in the model)
    ...(typeof author === 'string' ? [text('sourceAuthor', { author: foreign(author) })] : []),
    ...(typeof licence === 'string' ? [text('sourceLicence', { licence: foreign(licenceName(licence)) })] : []),
    ...(typeof url === 'string' ? [foreignLink(url)] : []),
  ];
  return `<li>${lines.filter(Boolean).join('<br />')}</li>`;
}

/** Only of a real object. */
function place({ real, place: at }: ObjectFile): string | undefined {
  if (!real || !at) return undefined;
  const [east, north] = at.at.map((v) => Math.round(v));
  if (at.map !== 'lv95') return text('placeOther', { east: east!, north: north!, map: at.map });
  return `<a href="https://map.geo.admin.ch/#/map?lang=en&amp;center=${east},${north}&amp;z=11&amp;crosshair=marker,${east},${north}" rel="noopener noreferrer">${text('placeLink')}</a>`;
}

export const objectTitle = ({ name }: ObjectFile): string => t('objectTitle', { name: foreign(name) });

export function renderObjectPage({ object, model, zipBytes }: ObjectPageData, picture: PictureSize): string {
  const { id, kind, name, author, licence, sources, real } = object;
  const { width, length, height } = object.size;
  const home = objectPage(id);
  const country = countryOf(object);
  const where = place(object);
  const facts: [MessageKey, string][] = [
    ['factKind', text(KIND_TEXT[kind])],
    ['factSize', text('factSizeValue', { width, length, height })],
    ['factAuthor', foreignHtml(author)],
    ['factLicence', licenceLink(licence)],
    ['factReal', text(real ? 'realYes' : 'realNo')],
    ...(country ? [['factCountry', text(COUNTRY_TEXT[country])] as [MessageKey, string]] : []),
    ...(where ? [['factPlace', where] as [MessageKey, string]] : []),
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
<div id="preview" class="preview" data-model="${home}${MODEL_GLB}" data-label="${text('previewLabel', { name: foreign(name) })}"><img src="${home}${BESIDE_FILE}" width="${picture.width}" height="${picture.height}" alt="${text('besideAlt', { name: foreign(name) })}" /></div>
<div class="tools"><p class="loading">${text('previewLoading')}</p><p class="failed" id="preview-failed" role="status" data-text="${text('previewFailed')}"></p>
<div class="controls"><p id="preview-help" class="hint">${text('previewHelp')}</p>
<div class="buttons"><button type="button" id="closer">${text('previewCloser')}</button><button type="button" id="farther">${text('previewFarther')}</button><label class="choice"><input type="checkbox" id="figures" checked autocomplete="off" /> ${text('previewFigures')}</label></div></div></div>
</div>
<div>
<section aria-labelledby="facts"><h2 id="facts">${text('factsTitle')}</h2><dl>${facts.map(([key, value]) => `<dt>${text(key)}</dt><dd>${value}</dd>`).join('')}</dl></section>
<section aria-labelledby="download"><h2 id="download">${text('downloadTitle')}</h2>
<ul class="links"><li><a href="${home}${zipName(id)}" download>${text('downloadZip', { size: bytesText(zipBytes) })}</a></li><li><a href="${home}${MODEL_GLB}" download="${id}.glb">${text('downloadModel', { size: bytesText(model.bytes) })}</a></li>
<li><a href="${WORKSHOP}/tree/main/objects/${id}">${text('sourceFolder')}</a></li></ul><p class="hint">${text('downloadNote')}</p><p><a href="${escapeHtml(needsWorkForm(id))}">${text('objectNeedsWork')}</a></p></section>
<section aria-labelledby="sources"><h2 id="sources">${text('sourcesUsedTitle')}</h2>${sources.length ? `<ul class="links">${sources.map(source).join('')}</ul>` : `<p>${text('sourcesNone')}</p>`}</section>
</div></div>
<p class="hint"><a href="${LICENCES}">${text('licences')}</a></p>
</main>`;
}
