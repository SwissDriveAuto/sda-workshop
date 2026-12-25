/**
 * The logo and the background picture of the site: the build fetches them from the addresses in its settings and gives
 * them out as own files, so that the browser of a visitor asks no other site. They are not in this repository, because
 * the logo of a game is not under its licence. Without them the site shows its name as text.
 */
import { createHash } from 'node:crypto';
import { limitedBytes, timeLimit } from '../objects/download.ts';

const TIMEOUT_MS = 10_000;
const HERE = ['localhost', '127.0.0.1', '[::1]'];

interface Rule {
  setting: string;
  file: string;
  bytes: number;
  /** The ending of the file, by its content type. */
  types: Readonly<Record<string, string>>;
}
/** An SVG is fine because the pages show it in an `<img>` only: there no script in it runs. */
const RULES = {
  logo: { setting: 'SITE_LOGO_URL', file: 'site-logo', bytes: 100 * 1024, types: { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/webp': 'webp' } },
  background: { setting: 'SITE_BACKGROUND_URL', file: 'site-background', bytes: 1024 * 1024, types: { 'image/avif': 'avif', 'image/webp': 'webp', 'image/jpeg': 'jpg' } },
} as const satisfies Record<string, Rule>;
export type PictureName = keyof typeof RULES;

export interface Picture {
  /** In the site, with a hash of its content. */
  fileName: string;
  type: string;
  content: Uint8Array;
}

async function fetchPicture(address: string, { file, bytes, types }: Rule, timeoutMs: number): Promise<Picture> {
  const url = URL.parse(address);
  if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && HERE.includes(url.hostname)))) throw new Error('it is not an address with https://');
  const { signal, late } = timeLimit(timeoutMs);
  const response = await Promise.race([fetch(url, { redirect: 'manual', credentials: 'omit', headers: { 'user-agent': 'sda-workshop-build' }, signal }), late]).catch((err: unknown) => {
    throw new Error(signal.aborted ? 'the download took too long' : 'the address does not answer', { cause: err });
  });
  const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const refused = response.status !== 200 || !response.body ? `the answer was ${response.status}` : !Object.hasOwn(types, type) ? `its type is none of ${Object.keys(types).join(', ')}` : undefined;
  if (refused) {
    void response.body?.cancel().catch(() => {});
    throw new Error(refused);
  }
  const content = await limitedBytes(response.body!, bytes, late, 'the file');
  if (!content.length) throw new Error('the file is empty');
  return { fileName: `assets/${file}-${createHash('sha256').update(content).digest('hex').slice(0, 10)}.${types[type]}`, type, content };
}

/** What the settings name. A picture that cannot be used is left out with a warning: the build goes on without it. */
export async function readPictures(env: NodeJS.ProcessEnv, warn: (line: string) => void, timeoutMs = TIMEOUT_MS): Promise<Partial<Record<PictureName, Picture>>> {
  const found: Partial<Record<PictureName, Picture>> = {};
  await Promise.all(
    (Object.entries(RULES) as [PictureName, Rule][]).map(async ([name, rule]) => {
      const address = env[rule.setting]?.trim();
      if (!address) return;
      try {
        found[name] = await fetchPicture(address, rule, timeoutMs);
      } catch (err) {
        warn(`${rule.setting} is not used, and the site is built without this picture: ${(err as Error).message}`);
      }
    }),
  );
  return found;
}
