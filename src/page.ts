import { renderAccountPage } from './account-page.ts';
import { ACCOUNT_PAGE, GALLERY, MAKE_PAGE, NEEDS_PAGE, SEND, WORKSHOP } from './addresses.ts';
import { escapeHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';
import { renderMakePage } from './make-page.ts';

/** The places in the HTML files that the build fills. */
export const TITLE_SLOT = '%title%';
export const PAGE_SLOT = '<!--page-->';
/** Puts a page into its HTML file. */
export const fillPage = (html: string, title: string, body: string): string => html.replace(TITLE_SLOT, () => escapeHtml(title)).replace(PAGE_SLOT, () => body);

const LINKS: readonly (readonly [MessageKey, string])[] = [
  ['board', 'https://github.com/users/firepol-ai/projects/3'],
  ['workflow', `${WORKSHOP}/blob/main/docs/WORKFLOW.md`],
  ['engine', 'https://github.com/SwissDriveAuto/swiss-drive-auto'],
];
const WAYS: readonly (readonly [MessageKey, MessageKey])[] = [
  ['chatTitle', 'chatText'],
  ['modelTitle', 'modelText'],
  ['toolsTitle', 'toolsText'],
];

/** The body of the start page. `accounts`: with the link to the sign-in. */
export function renderPage(accounts = false): string {
  const account = accounts ? `<p><a href="${ACCOUNT_PAGE}">${text('accountLink')}</a></p>` : '';
  const ways = WAYS.map(([title, body]) => `<li><h3>${text(title)}</h3><p>${text(body)}</p></li>`).join('');
  const links = LINKS.map(([label, href]) => `<li><a href="${href}">${text(label)}</a></li>`).join('');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" tabindex="-1">
<header><h1>${text('title')}</h1><p>${text('intro')}</p><p>${text('examples')}</p></header>
<section class="state" aria-labelledby="state"><h2 id="state">${text('stateTitle')}</h2><p>${text('state')}</p><p><a href="${GALLERY}">${text('galleryLink')}</a></p><p><a href="${MAKE_PAGE}">${text('makeLink')}</a></p><p><a href="${NEEDS_PAGE}">${text('needsLink')}</a></p><p><a href="${SEND}">${text('sendLink')}</a></p>${account}</section>
<section aria-labelledby="ways"><h2 id="ways">${text('waysTitle')}</h2><p>${text('waysIntro')}</p><ul class="ways">${ways}</ul></section>
<nav aria-labelledby="links"><h2 id="links">${text('linksTitle')}</h2><ul class="links">${links}</ul></nav>
</main>`;
}

/** Every page that has no object in it, by the path of its HTML file. */
export const PAGES: Readonly<Record<string, { title: MessageKey; body: (accounts?: boolean) => string }>> = {
  '/index.html': { title: 'title', body: renderPage },
  [MAKE_PAGE]: { title: 'makeTitle', body: renderMakePage },
  [ACCOUNT_PAGE]: { title: 'accountTitle', body: renderAccountPage },
};
/** The pages that the site has: that of the account only when the accounts are switched on. */
export const pagesOf = (accounts: boolean): string[] => Object.keys(PAGES).filter((address) => accounts || address !== ACCOUNT_PAGE);
