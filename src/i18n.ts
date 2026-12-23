import { en } from './i18n/en.ts';

export type MessageKey = keyof typeof en;

/** The text of a key. An unknown key is an error, so that no page is built with a hole. */
export function t(key: MessageKey): string {
  if (!Object.hasOwn(en, key)) throw new Error(`missing text: ${key}`);
  return en[key];
}
