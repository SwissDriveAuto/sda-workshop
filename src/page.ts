import { renderAccountPage } from './account-page.ts';
import { ACCOUNT_PAGE, CONNECT_PAGE, GALLERY, MAKE_PAGE, NEEDS_PAGE, REPORTS_PAGE, REVIEW_PAGE, SEND, SHARED_PAGE, UPLOADS_PAGE, WORKSHOP } from './addresses.ts';
import { renderConnectPage } from './connect-page.ts';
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

const LINKS: readonly (readonly [MessageKey, string])[] = [
  ['board', 'https://github.com/orgs/SwissDriveAuto/projects/2'],
  ['workflow', `${WORKSHOP}/blob/main/docs/WORKFLOW.md`],
  ['engine', 'https://github.com/SwissDriveAuto/swiss-drive-auto'],
];
const WAYS: readonly (readonly [MessageKey, MessageKey])[] = [
  ['chatTitle', 'chatText'],
  ['modelTitle', 'modelText'],
  ['toolsTitle', 'toolsText'],
];

/** What is switched on. The uploads need the accounts, and the games need the uploads. */
export interface Features {
  accounts: boolean;
  uploads: boolean;
  /** People can connect a game. */
  games: boolean;
}
const NONE: Features = { accounts: false, uploads: false, games: false };

/** The body of the start page, with links to what is switched on. */
export function renderPage({ accounts, uploads }: Features = NONE): string {
  const account = `${uploads ? `<p><a href="${UPLOADS_PAGE}">${text('uploadsTitle')}</a></p>` : ''}${accounts ? `<p><a href="${ACCOUNT_PAGE}">${text('accountLink')}</a></p>` : ''}`;
  const ways = WAYS.map(([title, body]) => `<li><h3>${text(title)}</h3><p>${text(body)}</p></li>`).join('');
  const [stateTitle, stateText, sendLink, waysIntro] = uploads ? (['stateTitleOn', 'stateOn', 'sendLinkOn', 'waysIntroOn'] as const) : (['stateTitle', 'state', 'sendLink', 'waysIntro'] as const);
  const links = LINKS.map(([label, href]) => `<li><a href="${href}">${text(label)}</a></li>`).join('');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" tabindex="-1">
<header><h1>${text('title')}</h1><p>${text('intro')}</p><p>${text('examples')}</p></header>
<section class="state" aria-labelledby="state"><h2 id="state">${text(stateTitle)}</h2><p>${text(stateText)}</p><p><a href="${GALLERY}">${text('galleryLink')}</a></p><p><a href="${MAKE_PAGE}">${text('makeLink')}</a></p><p><a href="${NEEDS_PAGE}">${text('needsLink')}</a></p>${uploads ? account : ''}<p><a href="${SEND}">${text(sendLink)}</a></p>${uploads ? '' : account}</section>
<section aria-labelledby="ways"><h2 id="ways">${text('waysTitle')}</h2><p>${text(waysIntro)}</p><ul class="ways">${ways}</ul></section>
<nav aria-labelledby="links"><h2 id="links">${text('linksTitle')}</h2><ul class="links">${links}</ul></nav>
</main>`;
}

/** Every page that has no object in it, by the path of its HTML file. */
export const PAGES: Readonly<Record<string, { title: MessageKey; body: (on?: Features) => string }>> = {
  '/index.html': { title: 'title', body: renderPage },
  [MAKE_PAGE]: { title: 'makeTitle', body: renderMakePage },
  [ACCOUNT_PAGE]: { title: 'accountTitle', body: (on = NONE) => renderAccountPage(on.uploads, on.games) },
  [CONNECT_PAGE]: { title: 'connectTitle', body: renderConnectPage },
  [UPLOADS_PAGE]: { title: 'uploadsTitle', body: renderUploadsPage },
  [REVIEW_PAGE]: { title: 'reviewTitle', body: renderReviewPage },
  [SHARED_PAGE]: { title: 'sharedTitle', body: renderSharedPage },
  [REPORTS_PAGE]: { title: 'reportsTitle', body: renderReportsPage },
};
const WITH_UPLOADS: readonly string[] = [UPLOADS_PAGE, REVIEW_PAGE, REPORTS_PAGE, SHARED_PAGE];
/** The pages that the site has, without those of what is switched off. */
export const pagesOf = ({ accounts, uploads, games }: Features): string[] => Object.keys(PAGES).filter((address) => (accounts || address !== ACCOUNT_PAGE) && (games || address !== CONNECT_PAGE) && (uploads || !WITH_UPLOADS.includes(address)));
