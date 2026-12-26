import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig, type Connect, type Plugin, type ViteDevServer } from 'vite';
import { GALLERY, GUIDE, LICENCES, LLMS, NEEDS_PAGE, objectPage } from './src/addresses.ts';
import type { Site } from './src/frame.ts';
import { objectTitle, renderGallery, renderObjectPage } from './src/gallery-page.ts';
import { renderGuide, renderLlms } from './src/guide.ts';
import { renderNeedsPage, type NeedList } from './src/needs-page.ts';
import { t } from './src/i18n.ts';
import { fillFramed, PAGES, pagesOf } from './src/page.ts';
import { nodeHandler } from './server/node.ts';
import { readSettings } from './server/settings.ts';
import { startApp } from './server/start.ts';
import { readPictures, type Picture, type PictureName } from './tools/look/pictures.ts';
import { readNeeds } from './tools/needs/issues.ts';
import { entries, folderBytes, OBJECTS_FOLDER, sizeNote } from './tools/objects/check.ts';
import { indexJson, objectFiles, readObjects, siteFiles } from './tools/objects/index.ts';
import { PICTURE } from './tools/pictures/object.ts';

try {
  process.loadEnvFile(path.join(import.meta.dirname, '.env'));
} catch {
  // no such file: only the environment counts
}
/** Whether people can sign in and upload: the pages, the links to them and the server part. Off by default (README, "Accounts"). */
const settings = readSettings(process.env);
const site: Site = { accounts: settings !== undefined, uploads: settings?.uploads !== undefined, games: settings?.games !== undefined, game: settings?.gameUrl };

/** The HTML files that become the gallery and the page of each object. */
const FRAMES = { gallery: 'gallery.html', object: 'object.html' } as const;

/** The logo and the background picture, as own files of the site (README, "Header, look and pictures"). */
const look: Plugin = {
  name: 'workshop-look',
  async buildStart() {
    const pictures = await readPictures(process.env, (line) => this.warn(line));
    for (const [name, picture] of Object.entries(pictures) as [PictureName, Picture][]) {
      site[name] = `/${picture.fileName}`;
      lookFiles.set(site[name], picture);
    }
  },
  generateBundle() {
    for (const { fileName, content } of lookFiles.values()) this.emitFile({ type: 'asset', fileName, source: content });
  },
  configureServer({ middlewares }) {
    middlewares.use((request, response, next) => {
      const picture = lookFiles.get(request.url ?? '');
      if (!picture) return next();
      response.setHeader('Content-Type', picture.type);
      response.end(picture.content);
    });
  },
};
/** By their address in the site. */
const lookFiles = new Map<string, Picture>();

/** The pages are written at build time: the start page needs no script in the browser. */
const pages: Plugin = {
  name: 'workshop-pages',
  transformIndexHtml(html, { path }) {
    const page = PAGES[path];
    // the pages with objects are filled by the plugin below
    return page && fillFramed(html, t(page.title), page.body(site), path, site);
  },
};

/** The guide for AIs, with the numbers of the engine's standard, and llms.txt, which says how an object is sent today. */
const guide: Plugin = {
  name: 'workshop-guide',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: GUIDE.slice(1), source: renderGuide() });
    this.emitFile({ type: 'asset', fileName: LLMS.slice(1), source: renderLlms(site.uploads) });
  },
  configureServer(server) {
    server.middlewares.use(GUIDE, (_, response) => {
      response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      response.end(renderGuide());
    });
    server.middlewares.use(LLMS, (_, response) => {
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.end(renderLlms(site.uploads));
    });
  },
};

/** The objects, their index, the gallery and a page for each. A folder that fails the check stops the build. */
const objects: Plugin = {
  name: 'workshop-objects',
  enforce: 'post', // after Vite has put its addresses into the frames
  async generateBundle(_, bundle) {
    const frame = (name: string): string => {
      const file = bundle[name];
      if (file?.type !== 'asset') throw new Error(`no ${name} in the build`);
      delete bundle[name];
      return String(file.source);
    };
    const [gallery, object] = [frame(FRAMES.gallery), frame(FRAMES.object)];
    const checked = await readObjects(OBJECTS_FOLDER);
    const { files, pages } = await siteFiles(checked);
    files.set(`${GALLERY.slice(1)}index.html`, galleryHtml(gallery, checked.map((o) => o.object)));
    for (const page of pages) files.set(`${objectPage(page.object.id).slice(1)}index.html`, objectHtml(object, page));
    for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    const note = sizeNote(await folderBytes(OBJECTS_FOLDER));
    if (note) this.warn(note);
  },
  configureServer(server) {
    server.middlewares.use(GALLERY.slice(0, -1), (request, response, next) => {
      const address = decodeURI((request.originalUrl ?? '').replace(/[?#].*/, ''));
      serveObject(server, address).then((answer) => {
        if (!answer) return next();
        response.setHeader('Content-Type', TYPES[path.extname(answer.name)] ?? 'application/octet-stream');
        response.end(answer.content);
      }, next);
    });
  },
};
const galleryHtml = (frame: string, all: Parameters<typeof renderGallery>[0]): string => fillFramed(frame, t('galleryTitle'), renderGallery(all, PICTURE, site.uploads), GALLERY, site);
const objectHtml = (frame: string, page: Parameters<typeof renderObjectPage>[0]): string => fillFramed(frame, objectTitle(page.object), renderObjectPage(page, PICTURE, site.uploads), objectPage(page.object.id), site);

const TYPES: Readonly<Record<string, string>> = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.zip': 'application/zip' };

/** For `npm run dev`: the same files, made anew for each request, so that a changed object shows after a reload. */
async function serveObject(server: ViteDevServer, address: string): Promise<{ name: string; content: string | Uint8Array } | undefined> {
  const html = async (name: string, fill: (frame: string) => string): Promise<{ name: string; content: string }> => {
    const frame = await readFile(path.join(server.config.root, name), 'utf8');
    // Vite must not look for its own places in words of an object: they come in last
    return { name, content: fill(await server.transformIndexHtml(`/${name}`, frame)) };
  };
  if (address === GALLERY || address === GALLERY.slice(0, -1)) {
    const all = await readObjects(OBJECTS_FOLDER);
    return html(FRAMES.gallery, (frame) => galleryHtml(frame, all.map((o) => o.object)));
  }
  if (address === `${GALLERY}index.json`) return { name: address, content: indexJson(await readObjects(OBJECTS_FOLDER)) };
  const id = address.slice(GALLERY.length).split('/')[0]!;
  if (!(await entries(OBJECTS_FOLDER)).includes(id)) return undefined;
  const [checked] = await readObjects(OBJECTS_FOLDER, [id]);
  const { files, page } = await objectFiles(checked!);
  if (address === objectPage(id) || address === objectPage(id).slice(0, -1)) return html(FRAMES.object, (frame) => objectHtml(frame, page));
  const content = files.get(address.slice(1));
  return content === undefined ? undefined : { name: address, content };
}

/**
 * The page "Needs work", with the open issues from GitHub. `WORKSHOP_ISSUES` names a file to read instead, or `none`.
 * It is filled at the end, like the gallery, so that Vite never reads words of a stranger.
 */
function needsWork(): Plugin {
  let root = '';
  const read = (): Promise<NeedList> =>
    readNeeds({ from: process.env.WORKSHOP_ISSUES, root, token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN, fetch });
  const fill = (frame: string, list: NeedList): string => fillFramed(frame, t('needsTitle'), renderNeedsPage(list), NEEDS_PAGE, site);
  /** `npm run dev` asks once: GitHub limits the requests. Start it again for a newer list. */
  let kept: Promise<NeedList> | undefined;
  return {
    name: 'workshop-needs-work',
    enforce: 'post',
    configResolved(config) {
      root = config.root;
    },
    async generateBundle(_, bundle) {
      const file = bundle[NEEDS_PAGE.slice(1)];
      if (file?.type !== 'asset') throw new Error(`no ${NEEDS_PAGE} in the build`);
      const list = await read();
      if (list.warning) this.warn(list.warning);
      file.source = fill(String(file.source), list);
    },
    configureServer(server) {
      server.middlewares.use(NEEDS_PAGE, (_, response, next) => {
        const page = async (): Promise<string> => {
          const list = await (kept ??= read());
          if (list.warning) server.config.logger.warn(list.warning);
          const frame = await readFile(path.join(root, NEEDS_PAGE), 'utf8');
          return fill(await server.transformIndexHtml(NEEDS_PAGE, frame), list);
        };
        page().then((html) => {
          response.setHeader('Content-Type', TYPES['.html']!);
          response.end(html);
        }, next);
      });
    },
  };
}

/** The code of others in the pages: their licence asks for its text. (`build.license` of Vite does not look into workers.) */
const licences: Plugin = {
  name: 'workshop-licences',
  generateBundle() {
    const texts = ['your-map-your-rules', 'fflate', 'three'].map((name) => `${name}\n\n${readFileSync(new URL(`node_modules/${name}/LICENSE`, import.meta.url), 'utf8').trim()}\n`);
    this.emitFile({ type: 'asset', fileName: LICENCES.slice(1), source: texts.join('\n---\n\n') });
  },
};

/** The server part, for `npm run dev` and `npm run preview`. */
const server: Plugin = {
  name: 'workshop-accounts',
  configureServer: async ({ middlewares }) => void middlewares.use(await serveAccounts()),
  configurePreviewServer: async ({ middlewares }) => void middlewares.use(await serveAccounts()),
};
async function serveAccounts(): Promise<Connect.NextHandleFunction> {
  const handler = nodeHandler(startApp(process.env, await entries(OBJECTS_FOLDER)));
  return (request, response, next) => (/^\/api(?:[/?]|$)/.test(request.url ?? '') ? void handler(request, response) : next());
}

export default defineConfig({
  plugins: [look, pages, guide, licences, objects, needsWork(), server],
  build: {
    target: 'es2022',
    // the security policy allows own files only, no data: addresses
    assetsInlineLimit: 0,
    // three.js, in a file that loads only on the page of an object
    chunkSizeWarningLimit: 700,
    rolldownOptions: { input: [...pagesOf(site).map((path) => path.slice(1)), NEEDS_PAGE.slice(1), ...Object.values(FRAMES)] },
  },
});
