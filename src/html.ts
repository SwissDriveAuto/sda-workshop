import { t, type MessageKey } from './i18n.ts';

export const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export const text = (key: MessageKey): string => escapeHtml(t(key));
