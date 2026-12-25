import { ACCOUNT_PAGE, REVIEW_PAGE } from './addresses.ts';
import { text } from './html.ts';
import type { MessageKey } from './i18n.ts';

/** The parts of the list: with open reports, hidden, and all others. */
export const REPORT_PARTS: Readonly<Record<'open' | 'hidden' | 'done', MessageKey>> = { open: 'reportsOpen', hidden: 'reportsHidden', done: 'reportsDone' };

/** The body of the page for the maintainers. Its script fills the lists. */
export function renderReportsPage(): string {
  const lists = Object.entries(REPORT_PARTS).map(([part, title]) => `<section id="${part}" aria-labelledby="${part}-title" hidden><h2 id="${part}-title">${text(title)}</h2><ul class="ways drafts"></ul></section>`).join('\n');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${REVIEW_PAGE}">${text('reviewTitle')}</a> <a href="${ACCOUNT_PAGE}">${text('accountLink')}</a></nav>
<h1>${text('reportsTitle')}</h1>
<p id="message" class="status" role="status" tabindex="-1">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<p id="signed-out" hidden><a href="${ACCOUNT_PAGE}">${text('uploadsSignIn')}</a></p>
<div id="lists" hidden><p>${text('reportsIntro')}</p><p id="none">${text('reportsNone')}</p>
${lists}</div>
</main>`;
}
