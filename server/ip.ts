/** The address of a visitor, for the limits only. It is never stored or logged as it is. */
import { BlockList, isIP } from 'node:net';

const MAPPED = new BlockList();
MAPPED.addSubnet('::ffff:0:0', 96, 'ipv6');

/**
 * The networks that the limits count, the smallest first: an IPv4 address alone, or the /64 and the /48 of an IPv6
 * address. One connection has every address of a /64, and often every /64 of a /48. Undefined when `text` is no address.
 */
export function networks(text: string): string[] | undefined {
  const version = isIP(text);
  if (version === 4) return [text];
  if (version !== 6 || text.includes('%')) return undefined;
  // the URL writes every IPv6 address in the same way, without dots
  const [head = '', tail] = new URL(`http://[${text}]`).hostname.slice(1, -1).split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right].map((g) => parseInt(g, 16));
  if (MAPPED.check(text, 'ipv6')) return [[groups[6]! >> 8, groups[6]! & 255, groups[7]! >> 8, groups[7]! & 255].join('.')];
  return [4, 3].map((count) => `${groups.slice(0, count).map((g) => g.toString(16)).join(':')}::/${count * 16}`);
}

/**
 * The networks of a request. `header` is the one that the hosting sets itself (README, "Accounts"): behind anything else a
 * visitor could write it. When it is missing or odd, all such requests share one counter.
 */
export function clientNetworks(request: Request, connection: string | undefined, header: string | undefined): string[] {
  const from = header ? request.headers.get(header) : connection;
  return networks(from?.trim() ?? '') ?? ['unknown'];
}
