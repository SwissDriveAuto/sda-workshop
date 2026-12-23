import { t, type MessageKey } from './i18n.ts';

export const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export const text = (key: MessageKey, values?: Readonly<Record<string, string | number>>): string => escapeHtml(t(key, values));

/** Words from a file of a stranger, still as text. Without the signs that turn the direction of writing: they could turn the words around them too. */
export const foreign = (words: string): string => words.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
/** The same as HTML, on its own: words that are written from right to left do not move what stands beside them. */
export const foreignHtml = (words: string): string => `<bdi>${escapeHtml(foreign(words))}</bdi>`;
