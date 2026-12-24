/**
 * Gets the zip of an issue. The link is a word of a stranger: only an attachment of GitHub is taken, every address of
 * the way is checked, no token and no cookie goes along, and the bytes are counted while they come.
 */
import { bytesText } from '../../src/bytes.ts';

/** Where GitHub sends the download of an attachment of a public repository (seen in December 2026). */
export const FILE_HOSTS: readonly string[] = ['objects.githubusercontent.com'];
const MAX_REDIRECTS = 3;
export const TIMEOUT_MS = 60_000;

const ATTACHMENT = /^https:\/\/github\.com\/user-attachments\/files\/\d+\/[\w.%()+~-]+\.zip$/;

/** An address exactly as written: https, no user name, no port, nothing that the URL parser would change. */
function plainUrl(address: string): URL | undefined {
  const url = URL.parse(address);
  return url && url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : undefined;
}

export const isAttachment = (address: string): boolean => ATTACHMENT.test(address) && plainUrl(address)?.href === address;

/** The one link to a zip in the field of the form. */
export function zipLink(field: string): string {
  const links = new Set([...field.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]"'`]+(?:\([^\s<>()]*\)[^\s<>()[\]"'`]*)*/gi)].map((m) => m[0]).filter((link) => /\.zip([?#]|$)/i.test(link)));
  const [link] = links;
  if (!link) throw new Error('there is no zip in the field of the zip. The writer drags the zip file into that field.');
  if (links.size > 1) throw new Error(`there are ${links.size} different zip links in the field of the zip. Keep only one.`);
  if (!isAttachment(link)) throw new Error('the zip link is not a file attached on GitHub (https://github.com/user-attachments/files/…). The writer drags the zip file itself into the field.');
  return link;
}

const allowed = (url: URL): boolean => FILE_HOSTS.includes(url.hostname) || isAttachment(url.href);

/** A signal for the requests, and a promise that fails when the time is over. */
export function timeLimit(timeoutMs: number): { signal: AbortSignal; late: Promise<never> } {
  const signal = AbortSignal.timeout(timeoutMs);
  const late = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('the download took too long'))));
  late.catch(() => {});
  return { signal, late };
}

/** The bytes of an answer, counted while they come: the Content-Length header is not trusted. */
export async function limitedBytes(body: ReadableStream<Uint8Array>, limit: number, late: Promise<never>, what: string): Promise<Uint8Array> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), late]);
      if (done) return Buffer.concat(chunks);
      total += value.byteLength;
      if (total > limit) throw new Error(`${what} is larger than ${bytesText(limit)}`);
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export async function download(link: string, limit: number, fetcher: typeof fetch = fetch, timeoutMs = TIMEOUT_MS): Promise<Uint8Array> {
  if (!isAttachment(link)) throw new Error('not an attachment of GitHub');
  const { signal, late } = timeLimit(timeoutMs);
  let address = link;
  for (let redirects = 0; ; redirects++) {
    const response = await Promise.race([fetcher(address, { redirect: 'manual', credentials: 'omit', headers: { 'user-agent': 'ymyr-workshop' }, signal }), late]);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      void response.body?.cancel().catch(() => {});
      if (redirects === MAX_REDIRECTS) throw new Error('the download was redirected too often');
      const next = URL.parse(response.headers.get('location') ?? '', address);
      // only the host is named: the rest of the address holds a signature
      if (!next || !plainUrl(next.href) || !allowed(next)) throw new Error(`the download leads to an address that is not allowed (${next ? `${next.protocol}//${next.host.slice(0, 100)}` : 'none'})`);
      address = next.href;
      continue;
    }
    if (response.status !== 200 || !response.body) throw new Error(`GitHub answered ${response.status} to the download of the zip`);
    return limitedBytes(response.body, limit, late, 'the zip');
  }
}
