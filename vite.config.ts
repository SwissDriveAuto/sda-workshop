import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { GUIDE, LICENCES } from './src/addresses.ts';
import { renderGuide } from './src/guide.ts';
import { t } from './src/i18n.ts';
import { PAGES, PAGE_SLOT, TITLE_SLOT } from './src/page.ts';
import { folderBytes, OBJECTS_FOLDER, sizeNote } from './tools/objects/check.ts';
import { objectFiles } from './tools/objects/index.ts';

/** The pages are written at build time: the start page needs no script in the browser. */
const pages: Plugin = {
  name: 'ymyr-pages',
  transformIndexHtml(html, { path }) {
    const page = PAGES[path];
    if (!page) throw new Error(`no page for ${path}`);
    return html.replace(TITLE_SLOT, () => t(page.title)).replace(PAGE_SLOT, page.body);
  },
};

/** The guide for AIs, with the numbers of the engine's standard. */
const guide: Plugin = {
  name: 'ymyr-guide',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: GUIDE.slice(1), source: renderGuide() });
  },
  configureServer(server) {
    server.middlewares.use(GUIDE, (_, response) => {
      response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      response.end(renderGuide());
    });
  },
};

/** The objects and their index. A folder that fails the check stops the build. */
const objects: Plugin = {
  name: 'ymyr-objects',
  async generateBundle() {
    for (const [fileName, source] of await objectFiles(OBJECTS_FOLDER)) this.emitFile({ type: 'asset', fileName, source });
    const note = sizeNote(await folderBytes(OBJECTS_FOLDER));
    if (note) this.warn(note);
  },
};

/** The code of others in the check: their licence asks for its text. (`build.license` of Vite does not look into workers.) */
const licences: Plugin = {
  name: 'ymyr-licences',
  generateBundle() {
    const texts = ['your-map-your-rules', 'fflate'].map((name) => `${name}\n\n${readFileSync(new URL(`node_modules/${name}/LICENSE`, import.meta.url), 'utf8').trim()}\n`);
    this.emitFile({ type: 'asset', fileName: LICENCES.slice(1), source: texts.join('\n---\n\n') });
  },
};

export default defineConfig({
  plugins: [pages, guide, licences, objects],
  build: {
    target: 'es2022',
    // the security policy allows own files only, no data: addresses
    assetsInlineLimit: 0,
    rolldownOptions: { input: Object.keys(PAGES).map((path) => path.slice(1)) },
  },
});
