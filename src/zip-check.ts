/** The check of a chosen zip in the browser, and its result as a part of a page. */
import type { Finding, ObjectPlace } from 'your-map-your-rules/tools/object-check';
import { bytesText } from './bytes.ts';
import type { CheckAnswer, CheckResult } from './check.ts';
import { element } from './dom.ts';
import { foreign } from './html.ts';
import { t } from './i18n.ts';
import { KIND_TEXT } from './kinds.ts';
import { MAX_FINDINGS } from './prompt.ts';

/** Longer than the check needs for the largest zip on a slow phone. */
const CHECK_TIME_MS = 30_000;

let stopLast = (): void => {};
/** Ends a check that still runs: its answer never comes. */
export const stopCheck = (): void => stopLast();

/** Checks one file beside the page; a text when it cannot be checked. A new check ends the one before. `place`: for an object that has none. */
export function checkZipFile(files: readonly File[], answer: (result: CheckResult | string) => void, place?: ObjectPlace): void {
  stopLast();
  const file = files[0];
  if (!file || files.length !== 1) return answer(t('checkOneFile'));
  const worker = new Worker(new URL('./check-worker.ts', import.meta.url), { type: 'module' });
  const stop = (): void => {
    clearTimeout(timer);
    worker.terminate();
  };
  const end = (result: CheckResult | string): void => {
    stop();
    answer(result);
  };
  const timer = setTimeout(() => end(t('checkTimeout')), CHECK_TIME_MS);
  stopLast = stop;
  worker.addEventListener('message', ({ data }: MessageEvent<CheckAnswer>) => {
    if ('error' in data) end(t(data.error === 'unreadable' ? 'checkUnreadable' : 'checkFailed'));
    else if ('largest' in data) end(t('checkTooLarge', { max: bytesText(data.largest) }));
    else end(data);
  });
  worker.addEventListener('error', () => end(t('checkFailed')));
  worker.postMessage([file, place]);
}

const list = (facts: readonly (readonly [string, string])[]): HTMLElement => element('dl', '', ...facts.flatMap(([name, value]) => [element('dt', name), element('dd', value)]));

export function objectFacts({ name, kind, author, licence, real, size: { width, length, height } }: NonNullable<CheckResult['object']>): [string, string][] {
  return [
    [t('factName'), foreign(name)],
    [t('factKind'), t(KIND_TEXT[kind])],
    [t('factAuthor'), foreign(author)],
    [t('factLicence'), licence],
    [t('factSize'), t('factSizeValue', { width, length, height })],
    [t('factReal'), t(real ? 'realYes' : 'realNo')],
  ];
}

/** What the check found: problems first, then what is worth a look, then the facts. */
export function resultParts({ problems, notes, object, model }: Partial<CheckResult> & Pick<CheckResult, 'problems' | 'notes'>): HTMLElement[] {
  const facts = object ? objectFacts(object) : [];
  if (model) {
    const { triangles, materials, images } = model;
    facts.push([t('factModel'), t('factModelValue', { triangles, materials, images, size: bytesText(model.bytes) })]);
  }
  return [
    ...(problems.length ? [element('h3', t('problems')), findings(problems)] : []),
    ...(notes.length ? [element('h3', t('notes')), findings(notes)] : []),
    ...(facts.length ? [list(facts)] : []),
  ];
}

export function findings(all: readonly Finding[]): HTMLElement {
  const items = all
    .slice(0, MAX_FINDINGS)
    .map(({ where, problem, fix }) => element('li', '', element('strong', where), element('p', problem), element('p', t('howToCorrect', { fix }))));
  if (all.length > MAX_FINDINGS) items.push(element('li', t('more', { count: all.length - MAX_FINDINGS })));
  const made = element('ul', '', ...items);
  made.className = 'findings';
  return made;
}
