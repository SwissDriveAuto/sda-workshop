import { REPORTS_PAGE, REVIEW_PAGE, UPLOADS_PAGE } from './addresses.ts';
import { text } from './html.ts';
import { NAME_LENGTH } from './name-length.ts';

/** The body of the page "Your account". Its script shows the part that fits: sign in, type the code, or the account. */
export function renderAccountPage(uploads = false, games = false): string {
  return `<main id="content" class="narrow" tabindex="-1">
<h1>${text('accountTitle')}</h1>
<p id="message" class="status" role="status" tabindex="-1">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<form id="ask" class="account" hidden>
<h2>${text('signInTitle')}</h2>
<p>${text('signInIntro')}</p>
<div class="field"><label for="email">${text('signInEmail')}</label><input id="email" type="email" autocomplete="email" maxlength="254" required aria-describedby="email-hint" /><p class="hint" id="email-hint">${text('signInEmailHint')}</p></div>
<p class="buttons"><button type="submit">${text('signInSend')}</button></p>
</form>
<form id="enter" class="account" hidden>
<h2>${text('codeTitle')}</h2>
<p id="sent"></p>
<div class="field"><label for="code">${text('codeLabel')}</label><input id="code" class="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="\\s*(\\d\\s*){6}" maxlength="20" title="${text('codeHint')}" required aria-describedby="code-hint" /><p class="hint" id="code-hint">${text('codeHint')}</p></div>
<p class="buttons"><button type="submit">${text('codeSignIn')}</button><button type="button" id="again">${text('codeAgain')}</button><button type="button" id="other">${text('codeOther')}</button></p>
</form>
<div id="account" class="account" hidden>
<form id="naming">
<h2>${text('nameTitle')}</h2>
<p>${text('nameIntro')}</p>
<div class="field"><label for="name">${text('nameLabel')}</label><input id="name" type="text" autocomplete="nickname" minlength="${NAME_LENGTH.min}" maxlength="${NAME_LENGTH.max}" required aria-describedby="name-hint" /><p class="hint" id="name-hint">${text('nameHint', NAME_LENGTH)}</p></div>
<p class="buttons"><button type="submit">${text('nameSave')}</button></p>
</form>
${uploads ? `<p><a href="${UPLOADS_PAGE}">${text('uploadsTitle')}</a></p><p id="moderate" hidden><a href="${REVIEW_PAGE}">${text('reviewTitle')}</a></p><p id="mails" hidden><label class="choice"><input type="checkbox" id="review-mails" autocomplete="off" /> ${text('mailsLabel')}</label></p><p id="maintain" hidden><a href="${REPORTS_PAGE}">${text('reportsTitle')}</a></p>` : ''}
<h2>${text('dataTitle')}</h2>
<dl><dt>${text('dataEmail')}</dt><dd id="own-email"></dd><dt>${text('dataRole')}</dt><dd id="own-role"></dd></dl>
<p class="buttons"><button type="button" id="sign-out">${text('signOut')}</button></p>
${games ? `<section id="games" aria-labelledby="games-title"><h2 id="games-title">${text('gamesTitle')}</h2>
<p>${text('gamesIntro')}</p>
<p id="games-none">${text('gamesNone')}</p>
<ul id="games-list" class="ways"></ul></section>` : ''}
<h2>${text('deleteTitle')}</h2>
<p>${text('deleteText')}${uploads ? ` ${text('deleteDrafts')}` : ''}${games ? ` ${text('deleteGames')}` : ''}</p>
<p class="buttons"><button type="button" id="delete" aria-expanded="false" aria-controls="confirm">${text('deleteStart')}</button></p>
<div id="confirm" class="card" hidden><p>${text('deleteQuestion')}</p><div id="keep" hidden><p>${text('deleteApproved')}</p><p><label class="choice"><input type="checkbox" id="keep-name" autocomplete="off" /> ${text('deleteKeepName')}</label></p></div><p class="buttons"><button type="button" id="delete-yes">${text('deleteYes')}</button><button type="button" id="delete-no">${text('deleteNo')}</button></p></div>
</div>
</main>`;
}
