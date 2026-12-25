/** What the pages "Your account" and "My objects" say about an answer of the server. */
import { t, type MessageKey } from './i18n.ts';
import { NAME_LENGTH, REPORT_LENGTH, REVIEW_LENGTH } from './name-length.ts';

export interface Answer {
  ok: boolean;
  body: Readonly<Record<string, unknown>>;
  /** How many seconds to wait, when the server says so. */
  wait?: number | undefined;
}

/** Each `Problem` of the server that a person can meet (`server/http.ts`), and those that a page itself finds: `offline`, `storage`, `unreadable`. */
export const PROBLEMS: Readonly<Record<string, MessageKey>> = {
  email: 'problemEmail',
  code: 'problemCode',
  mails: 'problemMails',
  'signed-out': 'problemSignedOut',
  'name-length': 'problemNameLength',
  'name-characters': 'problemNameCharacters',
  'name-address': 'problemNameAddress',
  'name-reserved': 'problemNameTaken',
  'name-taken': 'problemNameTaken',
  uploads: 'problemUploads',
  drafts: 'problemDrafts',
  space: 'problemSpace',
  full: 'problemFull',
  'no-file': 'problemStorage',
  busy: 'problemBusy',
  newer: 'problemNewer',
  reviewed: 'problemReviewed',
  'in-review': 'problemInReview',
  'object-id': 'problemObjectId',
  'object-id-taken': 'problemObjectIdTaken',
  decided: 'problemDecided',
  own: 'problemOwn',
  'review-text': 'problemReviewText',
  approved: 'problemApproved',
  'no-place': 'problemNoPlace',
  connect: 'problemConnect',
  report: 'problemReport',
  reports: 'problemReports',
  maintainer: 'problemMaintainer',
  offline: 'problemOffline',
  storage: 'problemStorage',
  unreadable: 'checkUnreadable',
};

export function problemText({ body, wait = 60 }: Answer): string {
  const problem = String(body.problem);
  if (problem === 'wait') {
    if (wait <= 90) return t('problemWaitMinute');
    return wait < 5400 ? t('problemWaitMinutes', { minutes: Math.ceil(wait / 60) }) : t('problemWaitHours', { hours: Math.ceil(wait / 3600) });
  }
  return t(Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem]! : 'problemOther', { ...NAME_LENGTH, letters: problem === 'report' ? REPORT_LENGTH : REVIEW_LENGTH });
}
