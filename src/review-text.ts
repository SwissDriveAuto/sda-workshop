/** The states of a version in words. `draft`: no review yet. */
import type { ReviewState } from '../server/reviews.ts';
import { t, type MessageKey } from './i18n.ts';

export type { ReviewState };
type Texts = Readonly<Record<ReviewState | 'draft', MessageKey>>;
export const STATE_TEXT: Texts = { draft: 'stateDraft', 'in-review': 'stateInReview', 'needs-changes': 'stateNeedsChanges', approved: 'stateApproved', refused: 'stateRefused' };
/** For the author: see `ownVersionText`. */
const REVIEW_TEXT: Texts = { draft: 'reviewDraft', 'in-review': 'reviewWaits', 'needs-changes': 'reviewNeedsChanges', approved: 'reviewApproved', refused: 'reviewRefused' };

export interface OwnVersion {
  number: number;
  state: ReviewState | null;
  /** When it came into an object release for the first time; null when it is in none. */
  releasedAt: string | null;
}
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });
/** What the author reads about one version. `versions`: all of the object. */
export function ownVersionText({ number, state, releasedAt, hidden, versions }: OwnVersion & { hidden: boolean; versions: readonly OwnVersion[] }): string {
  if (state !== 'approved') return t(REVIEW_TEXT[state ?? 'draft']);
  if (hidden) return t('draftHidden');
  if (versions.some((other) => other.number > number && other.releasedAt)) return t('reviewReplaced');
  return releasedAt ? t('reviewReleased', { day: day.format(new Date(releasedAt)) }) : t('reviewApproved');
}
