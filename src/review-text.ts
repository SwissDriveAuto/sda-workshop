/** The states of a version in words. `draft`: no review yet. */
import type { ReviewState } from '../server/reviews.ts';
import type { MessageKey } from './i18n.ts';

export type { ReviewState };
type Texts = Readonly<Record<ReviewState | 'draft', MessageKey>>;
export const STATE_TEXT: Texts = { draft: 'stateDraft', 'in-review': 'stateInReview', 'needs-changes': 'stateNeedsChanges', approved: 'stateApproved', refused: 'stateRefused' };
/** For the author. */
export const REVIEW_TEXT: Texts = { draft: 'reviewDraft', 'in-review': 'reviewWaits', 'needs-changes': 'reviewNeedsChanges', approved: 'reviewApproved', refused: 'reviewRefused' };
