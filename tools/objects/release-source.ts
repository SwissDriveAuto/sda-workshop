/** Where a release is read from: a folder, or an address. What comes back is not trusted; nothing is read past its limit. */
import { createLocalStore, type ObjectStore } from 'your-map-your-rules/tools/storage';
import { limitedBytes, TIMEOUT_MS, timeLimit } from './download.ts';
import { bytesText } from '../../src/bytes.ts';
import { oneLine } from './result.ts';

export interface Source {
  /** For messages. */
  name: string;
  /** Undefined: there is no such file. */
  read(key: string, limit: number): Promise<Uint8Array | undefined>;
}

/** A folder with a release. (The store can also sign addresses; nothing here does, so its secret is never used.) */
export const folderStore = (dir: string): ObjectStore => createLocalStore({ dir, secret: 'unused', urlPrefix: '/' });

export function folderSource(dir: string, store: Pick<ObjectStore, 'head' | 'getBytes'> = folderStore(dir)): Source {
  return {
    name: dir,
    async read(key, limit) {
      const found = await store.head(key);
      if (!found) return undefined;
      if (found.size > limit) throw new Error(`${key} is larger than ${bytesText(limit)}`);
      const bytes = await store.getBytes(key);
      // (never "there is no such file": for the list of the withdrawn files that would mean that nothing is withdrawn)
      if (!bytes) throw new Error(`${key} is there but cannot be read`);
      return bytes;
    },
  };
}

const HERE = ['localhost', '127.0.0.1', '[::1]'];

/** The files under an address. No key, no cookie and no redirect: the address is the one that was asked for. */
export function webSource(address: string, fetcher: typeof fetch = fetch, timeoutMs = TIMEOUT_MS): Source {
  const base = URL.parse(address);
  if (!base || !(base.protocol === 'https:' || (base.protocol === 'http:' && HERE.includes(base.hostname)))) throw new Error('the address of a release starts with https:// (http:// only for this computer)');
  if (base.username || base.password || base.search || base.hash) throw new Error('write the address of a release without a user name, "?" and "#"');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return {
    name: base.href,
    async read(key, limit) {
      const { signal, late } = timeLimit(timeoutMs);
      const url = new URL(key, base).href;
      let response: Response;
      try {
        response = await Promise.race([fetcher(url, { redirect: 'manual', credentials: 'omit', headers: { 'user-agent': 'sda-workshop' }, signal }), late]);
      } catch (err) {
        throw new Error(`${url} cannot be reached: ${oneLine((err as Error).message, 200)}`, { cause: err });
      }
      if (response.status === 200 && response.body) return limitedBytes(response.body, limit, late, key);
      void response.body?.cancel().catch(() => {});
      if (response.status === 404) return undefined;
      if (response.status >= 300 && response.status < 400) throw new Error(`${url} leads to another address. Use the address where the files are.`);
      throw new Error(`${url} answered ${response.status}`);
    },
  };
}

export const openSource = (from: string, fetcher?: typeof fetch): Source => (/^[a-z][a-z0-9+.-]*:\/\//i.test(from) ? webSource(from, fetcher) : folderSource(from));
