import { renderAccountPage } from './account-page.ts';
import { ACCOUNT_PAGE, CONNECT_PAGE, GALLERY, MAKE_PAGE, REPORTS_PAGE, REVIEW_PAGE, SEND, SHARED_PAGE, START_PAGE, UPLOADS_PAGE } from './addresses.ts';
import { renderConnectPage } from './connect-page.ts';
import { brand, framed, NOTHING_ON, type Features, type Site } from './frame.ts';
import { escapeHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { renderMakePage } from './make-page.ts';
import { renderReportsPage } from './reports-page.ts';
import { renderReviewPage } from './review-page.ts';
import { renderSharedPage } from './shared-page.ts';
import { renderUploadsPage } from './uploads-page.ts';

/** The places in the HTML files that the build fills. */
export const TITLE_SLOT = '%title%';
export const PAGE_SLOT = '<!--page-->';
/** Puts a page into its HTML file. */
export const fillPage = (html: string, title: string, body: string): string => html.replace(TITLE_SLOT, () => escapeHtml(title)).replace(PAGE_SLOT, () => body);
/** The same with the header and the footer. `address`: of the page, so that the header can mark it. */
export const fillFramed = (html: string, title: string, main: string, address: string, site: Site): string => fillPage(html, title, framed(main, address, site));

const WAYS: readonly (readonly [MessageKey, MessageKey])[] = [
  ['chatTitle', 'chatText'],
  ['modelTitle', 'modelText'],
  ['toolsTitle', 'toolsText'],
];

/** The body of the start page: one large way to begin, and a second one. All others are in the header. */
export function renderPage(site: Site = NOTHING_ON): string {
  const ways = WAYS.map(([title, body]) => `<li><h3>${text(title)}</h3><p>${text(body)}</p></li>`).join('');
  const [stateTitle, stateText, sendLink, waysIntro] = site.uploads ? (['stateTitleOn', 'stateOn', 'sendLinkOn', 'waysIntroOn'] as const) : (['stateTitle', 'state', 'sendLink', 'waysIntro'] as const);
  return `<main id="content" class="start" tabindex="-1">
<h1>${brand(site, 'gameName')} <span class="workshop">${text('workshop')}</span></h1>
<p class="tagline">${text('intro')}</p>
<p class="actions"><a class="button play" href="${MAKE_PAGE}">${text('makeLink')}</a> <a class="button second" href="${GALLERY}">${text('galleryLink')}</a></p>
<section class="about" aria-labelledby="state"><h2 id="state">${text(stateTitle)}</h2><p>${text(stateText)}</p><p>${text('examples')}</p><p><a href="${SEND}">${text(sendLink)}</a></p></section>
<section class="about" aria-labelledby="ways"><h2 id="ways">${text('waysTitle')}</h2><p>${text(waysIntro)}</p><ul class="ways">${ways}</ul></section>
</main>`;
}

/** Every page that has no object in it, by the path of its HTML file. */
export const PAGES: Readonly<Record<string, { title: MessageKey; body: (site?: Site) => string }>> = {
  [START_PAGE]: { title: 'title', body: renderPage },
  [MAKE_PAGE]: { title: 'makeTitle', body: renderMakePage },
  [ACCOUNT_PAGE]: { title: 'accountTitle', body: (site = NOTHING_ON) => renderAccountPage(site.uploads, site.games) },
  [CONNECT_PAGE]: { title: 'connectTitle', body: renderConnectPage },
  [UPLOADS_PAGE]: { title: 'uploadsTitle', body: renderUploadsPage },
  [REVIEW_PAGE]: { title: 'reviewTitle', body: renderReviewPage },
  [SHARED_PAGE]: { title: 'sharedTitle', body: renderSharedPage },
  [REPORTS_PAGE]: { title: 'reportsTitle', body: renderReportsPage },
};
const WITH_UPLOADS: readonly string[] = [UPLOADS_PAGE, REVIEW_PAGE, REPORTS_PAGE, SHARED_PAGE];
/** The pages that the site has, without those of what is switched off. */
export const pagesOf = ({ accounts, uploads, games }: Features): string[] => Object.keys(PAGES).filter((address) => (accounts || address !== ACCOUNT_PAGE) && (games || address !== CONNECT_PAGE) && (uploads || !WITH_UPLOADS.includes(address)));
