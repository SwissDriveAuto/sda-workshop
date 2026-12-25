/** The HTML of the page "Make an object", written at build time. make.ts brings it to life. */
import { MAX_SIDE } from 'your-map-your-rules/tools/object-check';
import { GALLERY, GUIDE, LICENCES, NEEDS_PAGE, SEND, UPLOADS_PAGE } from './addresses.ts';
import { text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { KIND_TEXT, OFFERED_KINDS } from './kinds.ts';
import { MAX_WISH } from './prompt.ts';

const list = (keys: readonly MessageKey[]): string => `<ul class="links">${keys.map((key) => `<li>${text(key)}</li>`).join('')}</ul>`;
const side = (id: 'width' | 'length' | 'height'): string =>
  `<div class="field"><label for="${id}">${text(id)}</label><input id="${id}" type="number" inputmode="decimal" min="0.01" max="${MAX_SIDE}" step="any" /></div>`;
/** A text to copy, its buttons and the place where the page says that it is copied. */
const copyBox = (id: string, label: MessageKey, buttons: readonly (readonly [string, MessageKey])[]): string =>
  `<div class="field"><label for="${id}">${text(label)}</label><textarea id="${id}" class="copy" rows="12" readonly></textarea></div>
<div class="buttons">${buttons.map(([button, name]) => `<button type="button" id="${button}">${text(name)}</button>`).join('')}</div>
<p id="${id}-status" class="status" role="status"></p>`;

/** `uploads`: one sends the object on the site, and GitHub is the second way. */
export function renderMakePage({ uploads } = { uploads: false }): string {
  const kinds = OFFERED_KINDS.map((kind) => `<option value="${kind}">${text(KIND_TEXT[kind])}</option>`).join('');
  const state = uploads
    ? `<p><strong>${text('makeStateOn')}</strong></p><p><a href="${UPLOADS_PAGE}">${text('uploadsTitle')}</a></p><p><a href="${SEND}">${text('sendLinkOn')}</a></p>`
    : `<p><strong>${text('makeState')}</strong></p><p><a href="${SEND}">${text('sendLink')}</a></p>`;
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${GALLERY}">${text('galleryLink')}</a></nav>
<header><h1>${text('makeTitle')}</h1><p>${text('makeIntro')}</p>${state}</header>
<noscript><p class="state">${text('noScript')}</p></noscript>

<section aria-labelledby="wish-title"><h2 id="wish-title">${text('wishTitle')}</h2><p>${text('wishIntro')}</p><p><a href="${NEEDS_PAGE}">${text('needsIdeas')}</a></p>
<div class="field"><label for="kind">${text('kindLabel')}</label><select id="kind" autocomplete="off"><option value="">${text('kindOpen')}</option>${kinds}</select></div>
<p><a href="#landmark">${text('landmarkLink')}</a></p>
<div class="field"><label for="wish">${text('textLabel')}</label><textarea id="wish" rows="3" maxlength="${MAX_WISH}" aria-describedby="wish-hint" autocomplete="off"></textarea><p id="wish-hint" class="hint">${text('textHint')}</p></div>
<fieldset aria-describedby="size-hint"><legend>${text('sizeTitle')}</legend><div class="sizes">${side('width')}${side('length')}${side('height')}</div><p id="size-hint" class="hint">${text('sizeHint')}</p></fieldset>
</section>

<section aria-labelledby="prompt-title"><h2 id="prompt-title">${text('promptTitle')}</h2>
<div class="ways">
<div class="card"><h3>${text('chatPromptTitle')}</h3><p>${text('chatPromptIntro')}</p>
${copyBox('chat-prompt', 'chatPromptLabel', [['copy-prompt', 'copyPrompt'], ['copy-with-guide', 'copyWithGuide']])}
<p><a href="${GUIDE}">${text('guideLink')}</a></p></div>
<div class="card"><h3>${text('agentPromptTitle')}</h3><p>${text('agentPromptIntro')}</p>
${copyBox('agent-prompt', 'agentPromptLabel', [['copy-agent-prompt', 'copyAgentPrompt']])}</div>
</div></section>

<section aria-labelledby="check-title"><h2 id="check-title">${text('checkTitle')}</h2>
<div id="drop" class="drop"><p>${text('checkIntro')}</p><div class="field"><label for="zip">${text('checkLabel')}</label><input id="zip" type="file" accept=".zip,application/zip" /></div></div>
<p id="check-status" class="status" role="status"></p>
${uploads ? `<p id="go-on" class="buttons" hidden><button type="button" id="send-on">${text('makeSend')}</button></p>` : ''}
<div id="check-details"></div>
<div id="report-box" hidden>${copyBox('report', 'reportLabel', [['copy-report', 'copyReport']])}</div>
</section>

<section aria-labelledby="landmark"><h2 id="landmark" tabindex="-1">${text('landmarkTitle')}</h2><p>${text('landmarkIntro')}</p>
${list(['landmarkGround', 'landmarkDrone', 'landmarkMeasure'])}
<p>${text('landmarkLight')}</p><p>${text('landmarkPrivacy')}</p></section>

<section aria-labelledby="sources"><h2 id="sources">${text('sourcesTitle')}</h2>
<div class="ways"><div class="card"><h3>${text('allowedTitle')}</h3>${list(['allowedPhotos', 'allowedData', 'allowedModels'])}</div>
<div class="card"><h3>${text('forbiddenTitle')}</h3>${list(['forbiddenGoogle', 'forbiddenGames', 'forbiddenPhotos', 'forbiddenOther'])}</div></div></section>
<p class="hint"><a href="${LICENCES}">${text('licences')}</a></p>
</main>`;
}
