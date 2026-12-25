import { ACCOUNT_PAGE } from './addresses.ts';
import { text } from './html.ts';
import { t } from './i18n.ts';

/** The body of the page on which a person lets a game read the own objects. Its script asks the server which game it is. */
export function renderConnectPage(): string {
  return `<main id="content" class="narrow" tabindex="-1">
<h1>${text('connectTitle')}</h1>
<p id="message" class="status" role="status" tabindex="-1">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<section id="request" aria-labelledby="wants" hidden>
<h2 id="wants"></h2>
<p id="who"></p>
<p id="other"><a href="${ACCOUNT_PAGE}">${text('connectOther')}</a></p>
<h3>${text('connectReadsTitle')}</h3>
<ul><li>${text('connectReads')}</li><li>${text('connectNever')}</li><li>${text('connectEnds', { page: t('accountTitle') })}</li></ul>
<p class="buttons"><button type="button" id="yes" class="main">${text('connectYes')}</button><a id="sign-in" class="button" href="${ACCOUNT_PAGE}">${text('signInTitle')}</a><button type="button" id="cancel">${text('connectCancel')}</button></p>
</section>
</main>`;
}
