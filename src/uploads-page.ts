import { CONFIRMATION, CONFIRMATIONS } from '../server/confirmation.ts';
import { ACCOUNT_PAGE } from './addresses.ts';
import { gameLinkHtml } from './game-link-html.ts';
import { escapeHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { viewHtml } from './view-html.ts';

/** Clockwise from north, 45 degrees each. */
const DIRECTIONS: readonly MessageKey[] = ['north', 'northEast', 'east', 'southEast', 'south', 'southWest', 'west', 'northWest'];

/** The body of the page "My objects". Its script shows the list of the drafts, or one draft (`#<id>`), and under it the upload. */
export function renderUploadsPage(): string {
  const confirmations = CONFIRMATIONS[CONFIRMATION]!.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
  const directions = DIRECTIONS.map((key, i) => `<option value="${i * 45}">${text(key)}</option>`).join('');
  return `<main id="content" class="wide" tabindex="-1">
<h1>${text('uploadsTitle')}</h1>
<p>${text('uploadsIntro')}</p>
<p id="message" class="status" role="status" tabindex="-1">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<p id="signed-out" hidden><a href="${ACCOUNT_PAGE}">${text('uploadsSignIn')}</a></p>
<section id="list" aria-labelledby="list-title" hidden><h2 id="list-title">${text('draftsTitle')}</h2>
<p id="none">${text('draftsNone')}</p>
<ul id="drafts" class="ways drafts"></ul>
<p id="space" class="hint"></p></section>
<section id="draft" aria-labelledby="draft-title" hidden><div class="title-row"><h2 id="draft-title" tabindex="-1"></h2><a href="#">${text('draftsBack')}</a></div>
<div class="object"><div id="view" data-state="picture">
${viewHtml()}
</div><div>
<div class="field"><label for="version">${text('versionLabel')}</label><select id="version" autocomplete="off"></select></div>
<div id="facts"></div>
<div class="state"><p id="review-state"></p><blockquote id="reason" class="words" dir="auto" hidden></blockquote>
<div id="copy-reason" hidden><p class="buttons"><button type="button" id="copy-reason-button">${text('copyReport')}</button></p><p id="copy-reason-status" class="status" role="status"></p></div>
<p id="in-gallery" hidden><a>${text('seeInGallery')}</a></p>
<p class="buttons"><button type="button" id="submit" class="main" hidden>${text('reviewSend')}</button><button type="button" id="take-back" hidden>${text('reviewTakeBack')}</button></p></div>
<form id="place" hidden><h3>${text('placeTitle')}</h3><p id="place-now"></p>
<div class="field"><label for="place-text">${text('placeLabel')}</label><input id="place-text" type="text" required maxlength="500" autocomplete="off" aria-describedby="place-hint" /><p class="hint" id="place-hint">${text('placeHint')} ${text('placeNoHouse')}</p><p class="hint"><a href="https://map.geo.admin.ch/#/map?lang=en" target="_blank" rel="noopener noreferrer">${text('placeMap')}</a></p></div>
<div id="front-field" class="field" hidden><label for="front">${text('placeFront')}</label><select id="front" required disabled autocomplete="off"><option value="">${text('reportChoose')}</option>${directions}</select></div>
<p id="place-status" class="status" role="status"></p>
<p class="buttons"><button type="submit">${text('placeSet')}</button></p></form>
${gameLinkHtml()}
<p class="buttons"><button type="button" id="delete" aria-expanded="false" aria-controls="confirm">${text('draftDelete')}</button></p>
<div id="confirm" class="card" hidden><p id="delete-question"></p><p class="buttons"><button type="button" id="delete-yes">${text('deleteYes')}</button><button type="button" id="delete-no">${text('deleteNo')}</button></p></div>
</div></div></section>
<section id="sending" aria-labelledby="sending-title" hidden><h2 id="sending-title"></h2>
<p id="sending-intro"></p>
<div id="drop" class="drop"><div class="field"><label for="zip">${text('checkLabel')}</label><input id="zip" type="file" accept=".zip,application/zip" /></div></div>
<p id="check-status" class="status" role="status"></p>
<div id="check-details"></div>
<form id="send" class="card" data-confirmation="${CONFIRMATION}" hidden>
<h3>${text('confirmTitle')}</h3><ul>${confirmations}</ul>
<p><label class="choice"><input type="checkbox" id="agree" required autocomplete="off" /> ${text('confirmAll')}</label></p>
<p class="buttons"><button type="submit">${text('uploadSend')}</button></p></form></section>
</main>`;
}
