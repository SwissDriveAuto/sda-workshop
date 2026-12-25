/** What every page has around its own content: the header with the main ways, and the footer. It is written at build time, only here. */
import { ACCOUNT_PAGE, BOARD, ENGINE, GALLERY, LICENCES, MAKE_PAGE, NEEDS_PAGE, REPORTS_PAGE, REVIEW_PAGE, SHARED_PAGE, START_PAGE, UPLOADS_PAGE, WORKFLOW, WORKSHOP } from './addresses.ts';
import { escapeHtml, text } from './html.ts';
import type { MessageKey } from './i18n.ts';

/** What is switched on. The uploads need the accounts, and the games need the uploads. */
export interface Features {
  accounts: boolean;
  uploads: boolean;
  /** People can connect a game. */
  games?: boolean;
}
export interface Site extends Features {
  /** The address of the game, for the way back. */
  game?: string | undefined;
  /** Own files of the site. Without a logo the name stands there. */
  logo?: string | undefined;
  background?: string | undefined;
}
export const NOTHING_ON: Site = { accounts: false, uploads: false };

/** The logo of the game, or a name in its place. */
export const brand = ({ logo }: Site, name: MessageKey): string => (logo ? `<img class="logo" src="${escapeHtml(logo)}" alt="${text('gameName')}" />` : `<span class="name">${text(name)}</span>`);

/** The main ways, for the page at `address`. Those of the moderators are only on their own pages: nobody else needs them. */
function ways(address: string, { accounts, uploads }: Features): (readonly [MessageKey, string])[] {
  return [
    ['navGallery', GALLERY],
    ['navMake', MAKE_PAGE],
    ['needsTitle', NEEDS_PAGE],
    ...(uploads ? [['uploadsTitle', UPLOADS_PAGE] as const] : []),
    ...(accounts ? [['navAccount', ACCOUNT_PAGE] as const] : []),
    ...(address === REVIEW_PAGE || address === REPORTS_PAGE ? [['reviewTitle', REVIEW_PAGE] as const] : []),
    ...(address === REPORTS_PAGE ? [['reportsTitle', REPORTS_PAGE] as const] : []),
  ];
}
/** `page`: this is the page. `true`: the page is a part of it, as one object is of the gallery. */
function current(address: string, way: string): string {
  if (address === way) return ' aria-current="page"';
  return way === GALLERY && (address.startsWith(GALLERY) || address === SHARED_PAGE) ? ' aria-current="true"' : '';
}

const FOOTER: readonly (readonly [MessageKey, string])[] = [
  ['footerWorkflow', WORKFLOW],
  ['footerBoard', BOARD],
  ['footerCode', WORKSHOP],
  ['footerEngine', ENGINE],
  ['licences', LICENCES],
];

/** The whole page at `address`, around its `<main>`. */
export function framed(main: string, address: string, site: Site = NOTHING_ON): string {
  const start = address === START_PAGE;
  // the start page shows the logo itself, large
  const name = start || !site.logo ? `<span class="name">${text('title')}</span>` : `${brand(site, 'title')}<span class="workshop">${text('workshop')}</span>`;
  const nav = ways(address, site).map(([label, way]) => `<li><a href="${way}"${current(address, way)}>${text(label)}</a></li>`).join('');
  const links = FOOTER.map(([label, href]) => `<li><a href="${href}">${text(label)}</a></li>`).join('');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<div class="backdrop${start ? '' : ' dimmed'}">${site.background ? `<img src="${escapeHtml(site.background)}" alt="" />` : ''}</div>
<header class="bar"><a class="home" href="/"${start ? ' aria-current="page"' : ''}>${name}</a>
<nav aria-label="${text('navLabel')}"><ul>${nav}</ul></nav>
${site.game ? `<a class="button to-game" href="${escapeHtml(site.game)}">${text('backToGame')}</a>` : ''}</header>
${main}
<footer><ul>${links}</ul></footer>`;
}
