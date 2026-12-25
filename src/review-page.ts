import { ACCOUNT_PAGE, UPLOADS_PAGE } from './addresses.ts';
import { gameLinkHtml } from './game-link-html.ts';
import { text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { REVIEW_LENGTH } from './name-length.ts';
import { viewHtml } from './view-html.ts';

const CHOICES: readonly (readonly [string, MessageKey])[] = [['approved', 'decideApprove'], ['needs-changes', 'decideNeedsChanges'], ['refused', 'decideRefuse']];

/** The body of the page for the moderators. Its script shows what waits, or one version (`#<id of the review>`). */
export function renderReviewPage(): string {
  const choices = CHOICES.map(([value, key]) => `<label class="choice"><input type="radio" name="decision" value="${value}" required autocomplete="off" /> ${text(key)}</label>`).join('\n');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${UPLOADS_PAGE}">${text('uploadsTitle')}</a> <a href="${ACCOUNT_PAGE}">${text('accountLink')}</a></nav>
<h1>${text('reviewTitle')}</h1>
<p id="message" class="status" role="status" tabindex="-1">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<p id="signed-out" hidden><a href="${ACCOUNT_PAGE}">${text('uploadsSignIn')}</a></p>
<section id="list" aria-labelledby="list-title" hidden><h2 id="list-title">${text('reviewList')}</h2>
<p id="none">${text('reviewNone')}</p>
<ul id="waiting" class="ways drafts"></ul>
<div id="blocked" hidden><h2>${text('blockedTitle')}</h2><p>${text('blockedIntro')}</p><ul id="blocked-accounts" class="ways drafts"></ul></div></section>
<section id="one" aria-labelledby="one-title" hidden><p><a href="#">${text('reviewAll')}</a></p>
<h2 id="one-title" tabindex="-1"></h2>
<p id="one-from"></p>
<div class="object"><div id="view" data-state="picture">
${viewHtml()}
</div><div>
<p id="same-id" class="status" data-state="bad" hidden></p>
<div id="facts"></div>
<h3>${text('sourcesUsedTitle')}</h3><div id="sources"></div>
${gameLinkHtml()}
<div id="report"></div>
<h3>${text('reviewFiles')}</h3><p class="hint">${text('reviewFilesHint')}</p><ul id="files" class="links"></ul>
<div id="earlier" hidden><h3>${text('reviewEarlier')}</h3><ul id="before" class="findings"></ul></div>
</div></div>
<p id="not-own" class="state" hidden>${text('problemOwn')}</p>
<form id="decide" class="card"><h3>${text('decideTitle')}</h3>
<fieldset><legend>${text('decideQuestion')}</legend>${choices}</fieldset>
<div class="field"><label for="reason">${text('decideReason')}</label><textarea id="reason" rows="5" maxlength="${REVIEW_LENGTH}" autocomplete="off" aria-describedby="reason-hint"></textarea><p class="hint" id="reason-hint">${text('decideReasonHint', { max: REVIEW_LENGTH })}</p></div>
<p class="buttons"><button type="submit">${text('decideSave')}</button></p></form>
<div id="block" hidden><h3>${text('blockTitle')}</h3>
<p class="buttons"><button type="button" id="block-start" aria-expanded="false" aria-controls="block-confirm">${text('reportsBlock')}</button></p>
<div id="block-confirm" class="card" hidden><p id="block-question"></p><p>${text('blockText')}</p><p class="buttons"><button type="button" id="block-yes">${text('blockYes')}</button><button type="button" id="block-no">${text('blockNo')}</button></p></div></div></section>
</main>`;
}
