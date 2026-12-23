import { defineConfig } from 'vite';
import { PAGE_SLOT, TITLE_SLOT, renderPage } from './src/page.ts';
import { t } from './src/i18n.ts';

export default defineConfig({
  plugins: [
    {
      // the page is written at build time: it needs no script in the browser
      name: 'ymyr-page',
      transformIndexHtml: (html) => html.replace(TITLE_SLOT, t('title')).replace(PAGE_SLOT, renderPage()),
    },
  ],
  build: {
    target: 'es2022',
    // the security policy allows own files only, no data: addresses
    assetsInlineLimit: 0,
  },
});
