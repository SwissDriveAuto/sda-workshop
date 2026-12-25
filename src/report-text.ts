/** The reasons of a report in words. */
import type { ReportReason } from '../server/reports.ts';
import type { MessageKey } from './i18n.ts';

export const REASON_TEXT: Readonly<Record<ReportReason, MessageKey>> = {
  rights: 'reportRights',
  private: 'reportPrivate',
  place: 'reportPlace',
  offensive: 'reportOffensive',
  broken: 'reportBroken',
  other: 'reportOther',
};
