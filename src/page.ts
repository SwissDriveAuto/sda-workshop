import { t, type MessageKey } from './i18n.ts';

/** The places in index.html that the build fills. */
export const TITLE_SLOT = '%title%';
export const PAGE_SLOT = '<!--page-->';

const WORKSHOP = 'https://github.com/firepol-ai/ymyr-workshop';
const LINKS: readonly (readonly [MessageKey, string])[] = [
  ['board', 'https://github.com/users/firepol-ai/projects/3'],
  ['workflow', `${WORKSHOP}/blob/main/docs/WORKFLOW.md`],
  ['engine', 'https://github.com/firepol-ai/your-map-your-rules'],
];
const WAYS: readonly (readonly [MessageKey, MessageKey])[] = [
  ['chatTitle', 'chatText'],
  ['modelTitle', 'modelText'],
  ['toolsTitle', 'toolsText'],
];

const escapeHtml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const text = (key: MessageKey): string => escapeHtml(t(key));

/** The body of the start page. */
export function renderPage(): string {
  const ways = WAYS.map(([title, body]) => `<li><h3>${text(title)}</h3><p>${text(body)}</p></li>`).join('');
  const links = LINKS.map(([label, href]) => `<li><a href="${href}">${text(label)}</a></li>`).join('');
  return `<a class="skip" href="#content">${text('skipToContent')}</a>
<main id="content" tabindex="-1">
<header><h1>${text('title')}</h1><p>${text('intro')}</p><p>${text('examples')}</p></header>
<section class="state" aria-labelledby="state"><h2 id="state">${text('stateTitle')}</h2><p>${text('state')}</p></section>
<section aria-labelledby="ways"><h2 id="ways">${text('waysTitle')}</h2><p>${text('waysIntro')}</p><ul class="ways">${ways}</ul></section>
<nav aria-labelledby="links"><h2 id="links">${text('linksTitle')}</h2><ul class="links">${links}</ul></nav>
</main>`;
}
