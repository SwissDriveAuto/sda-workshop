/** The texts that a person copies into an AI. Pure functions, without the page. */
import type { Finding, ModelKind } from 'your-map-your-rules/tools/object-check';
import { t, type MessageKey } from './i18n.ts';

export interface Wish {
  kind?: ModelKind | undefined;
  text: string;
  /** Metres; only what the person knows. */
  width?: number | undefined;
  length?: number | undefined;
  height?: number | undefined;
}

export const MAX_WISH = 1000;
/** Problems, and as many notes, in the text for the AI and on the page. */
export const MAX_FINDINGS = 30;

const SIDES = ['width', 'length', 'height'] as const satisfies readonly (MessageKey & keyof Wish)[];
const bullets = (keys: readonly MessageKey[]): string[] => keys.map((key) => `- ${t(key)}`);

function wishLines(wish: Wish): string[] {
  const words = wish.text.trim().slice(0, MAX_WISH);
  const sides = SIDES.flatMap((side) => {
    const metres = wish[side];
    return metres !== undefined && Number.isFinite(metres) && metres > 0 ? [`${t(side)} ${metres} m`] : [];
  });
  return [
    words ? t('promptWish', { wish: words }) : t('promptNoWish'),
    wish.kind ? t('promptKind', { kind: wish.kind }) : t('promptNoKind'),
    sides.length ? t('promptSize', { size: sides.join(', ') }) : t('promptNoSize'),
  ];
}

const landmarkLines = (wish: Wish): string[] =>
  wish.kind === 'landmark' ? ['', t('promptLandmark'), ...bullets(['landmarkGround', 'landmarkDrone', 'landmarkMeasure'])] : [];

function chat(wish: Wish, guideLine: string): string {
  return [
    t('promptChat'),
    '',
    ...wishLines(wish),
    ...landmarkLines(wish),
    '',
    guideLine,
    '',
    ...bullets(['promptTools', 'promptQuestions', 'promptSources', 'promptNever', 'promptEnd']),
  ].join('\n');
}

/** For a chat AI that can open links. `address`: the full address of the guide. */
export const chatPrompt = (wish: Wish, address: string): string => chat(wish, t('promptGuideLink', { address }));

/** For a chat AI that cannot open links. */
export const chatPromptWithGuide = (wish: Wish, guide: string): string => `${chat(wish, t('promptGuideBelow'))}\n\n---\n\n${guide}`;

/** For a coding agent on the person's own computer. */
export function agentPrompt(wish: Wish): string {
  const steps: MessageKey[] = [
    'promptAgentProject',
    'promptAgentRules',
    'promptAgentGuide',
    'promptAgentFree',
    'promptAgentFolder',
    'promptAgentPhotos',
    'promptSources',
    'promptNever',
    'promptAgentCheck',
    'promptAgentSend',
    'promptAgentEnd',
  ];
  return [t('promptAgent'), '', ...wishLines(wish), ...landmarkLines(wish), '', ...bullets(steps)].join('\n');
}

/**
 * The problems as a text for the AI. `where` and `problem` can hold words from the file, so they stand in one line of
 * JSON: a file cannot end that line or its quotation marks and add an instruction. `fix` is always the check's own text.
 */
export function reportText(problems: readonly Finding[], notes: readonly Finding[]): string {
  const items = (findings: readonly Finding[]): string[] => [
    ...findings
      .slice(0, MAX_FINDINGS)
      .flatMap(({ rule, where, problem, fix }, i) => [
        t('reportItem', { number: i + 1, rule, fix }),
        `   ${t('reportFound', { data: JSON.stringify({ where, problem }) })}`,
      ]),
    ...(findings.length > MAX_FINDINGS ? [t('more', { count: findings.length - MAX_FINDINGS })] : []),
  ];
  return [
    problems.length ? t('reportBad', { count: problems.length }) : t('reportGood'),
    t('reportData'),
    ...(problems.length ? ['', ...items(problems)] : []),
    ...(notes.length ? ['', t('reportNotes'), ...items(notes)] : []),
  ].join('\n');
}
