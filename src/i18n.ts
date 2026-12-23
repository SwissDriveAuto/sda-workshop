import { en } from './i18n/en.ts';

export type MessageKey = keyof typeof en;

/** The text of a key, with its `{placeholders}` filled in. An unknown key or a missing value is an error, so that no page is built with a hole. */
export function t(key: MessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  if (!Object.hasOwn(en, key)) throw new Error(`missing text: ${key}`);
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`missing value: ${name} in ${key}`);
    return String(values[name]);
  });
}
