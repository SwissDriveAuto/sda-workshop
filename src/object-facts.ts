/** What an object.json says, as HTML, for the page of an object and for the review. All words are data of a stranger: they go through `foreignHtml`, `foreign` or `escapeHtml`. */
import { LICENCES as OPEN_LICENCES, type ObjectFile, type ObjectSource } from 'your-map-your-rules/tools/object-check';
import { countryOf, type Country } from './country.ts';
import { escapeHtml, foreign, foreignHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { KIND_TEXT } from './kinds.ts';

export const COUNTRY_TEXT: Readonly<Record<Country, MessageKey>> = { ch: 'countrySwitzerland' };

export const licenceName = (id: string): string => (Object.hasOwn(OPEN_LICENCES, id) ? OPEN_LICENCES[id]!.name : id);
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
export function placeHtml({ real, place: at }: ObjectFile): string | undefined {
  if (!real || !at) return undefined;
  const [east, north] = at.at.map((v) => Math.round(v));
  if (at.map !== 'lv95') return text('placeOther', { east: east!, north: north!, map: at.map });
  return `<a href="https://map.geo.admin.ch/#/map?lang=en&amp;center=${east},${north}&amp;z=11&amp;crosshair=marker,${east},${north}" rel="noopener noreferrer">${text('placeLink')}</a>`;
}

/** Each with its value as HTML. */
export function objectFacts(object: ObjectFile): [MessageKey, string][] {
  const { kind, author, licence, real, size: { width, length, height } } = object;
  const country = countryOf(object);
  const where = placeHtml(object);
  return [
    ['factKind', text(KIND_TEXT[kind])],
    ['factSize', text('factSizeValue', { width, length, height })],
    ['factAuthor', foreignHtml(author)],
    ['factLicence', licenceLink(licence)],
    ['factReal', text(real ? 'realYes' : 'realNo')],
    ...(country ? [['factCountry', text(COUNTRY_TEXT[country])] as [MessageKey, string]] : []),
    ...(where ? [['factPlace', where] as [MessageKey, string]] : []),
  ];
}
export const factsHtml = (facts: readonly (readonly [MessageKey, string])[]): string => `<dl>${facts.map(([key, value]) => `<dt>${text(key)}</dt><dd>${value}</dd>`).join('')}</dl>`;
export const sourcesHtml = (sources: readonly ObjectSource[]): string => (sources.length ? `<ul class="links">${sources.map(source).join('')}</ul>` : `<p>${text('sourcesNone')}</p>`);
