import { GALLERY } from './addresses.ts';
import { reportForm } from './gallery-page.ts';
import { text } from './html.ts';
import { viewHtml } from './view-html.ts';

/** The body of the page for an approved object of an account. Its script fills it (`#<id of the object>`). */
export function renderSharedPage(): string {
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" class="wide" tabindex="-1">
<nav class="places"><a href="/">${text('home')}</a> <a href="${GALLERY}">${text('backToGallery')}</a></nav>
<h1 id="name">${text('sharedTitle')}</h1>
<p id="message" class="status" role="status">${text('accountLoading')}</p>
<noscript><p>${text('accountNoScript')}</p></noscript>
<div id="one" class="object" hidden>
<div id="view" data-state="picture">
${viewHtml()}
</div>
<div>
<section aria-labelledby="facts-title"><h2 id="facts-title">${text('factsTitle')}</h2><div id="facts"></div></section>
<section aria-labelledby="download"><h2 id="download">${text('downloadTitle')}</h2><ul id="files" class="links"></ul></section>
<section aria-labelledby="sources-title"><h2 id="sources-title">${text('sourcesUsedTitle')}</h2><div id="sources"></div></section>
${reportForm('')}
</div></div>
</main>`;
}
