/** PNG files with node:zlib alone: written for the pictures of the site, read for the images in a model. */
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/** Rows from the top, four bytes for each pixel: red, green, blue, alpha. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.byteLength);
  out.writeUInt32BE(data.byteLength, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.byteLength)), 8 + data.byteLength);
  return out;
}

/** What each filter of PNG guesses for a byte from its left, upper and upper left neighbour. */
const GUESS: readonly ((left: number, up: number, corner: number) => number)[] = [
  () => 0,
  (left) => left,
  (_, up) => up,
  (left, up) => (left + up) >> 1,
  (left, up, corner) => {
    const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
    return a <= b && a <= c ? left : b <= c ? up : corner;
  },
];

export function encodePng({ width, height, data }: Pixels): Buffer {
  const row = width * 4;
  const out = Buffer.alloc((row + 1) * height);
  const tried = new Uint8Array(row);
  for (let y = 0; y < height; y++) {
    let best = Infinity;
    // the filter with the smallest numbers packs best
    GUESS.forEach((guess, filter) => {
      let sum = 0;
      for (let i = 0; i < row; i++) {
        const at = y * row + i;
        const left = i >= 4 ? data[at - 4]! : 0;
        const value = (data[at]! - guess(left, y ? data[at - row]! : 0, y && i >= 4 ? data[at - row - 4]! : 0)) & 255;
        tried[i] = value;
        sum += value < 128 ? value : 256 - value;
      }
      if (sum >= best) return;
      best = sum;
      out[y * (row + 1)] = filter;
      out.set(tried, y * (row + 1) + 1);
    });
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8); // 8 bits, colour with alpha
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(out, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}

/** Numbers of each pixel, by the colour type of PNG: grey, colour, palette, grey with alpha, colour with alpha. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** The usual sorts: 8 bits (a palette also with fewer), not interlaced. Undefined for the others; throws when it is broken. */
export function decodePng(file: Uint8Array): Pixels | undefined {
  const b = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  if (!b.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  const [width, height, bits, type, interlaced] = [b.readUInt32BE(16), b.readUInt32BE(20), b[24]!, b[25]!, b[28]!];
  const channels = CHANNELS[type];
  if (!channels || interlaced || !(bits === 8 || (type === 3 && bits < 8))) return undefined;
  const packed: Buffer[] = [];
  let [palette, clear]: (Buffer | undefined)[] = [];
  for (let at = 8; at + 12 <= b.length; ) {
    const [length, name] = [b.readUInt32BE(at), b.toString('latin1', at + 4, at + 8)];
    const data = b.subarray(at + 8, at + 8 + length);
    if (name === 'IDAT') packed.push(data);
    else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') clear = data;
    at += 12 + length;
  }
  const row = Math.ceil((width * channels * bits) / 8);
  const size = (row + 1) * height;
  const raw = inflateSync(Buffer.concat(packed), { maxOutputLength: size });
  if (raw.length !== size) throw new Error('the PNG is not complete');
  const step = bits < 8 ? 1 : channels;
  const lines = new Uint8Array(row * height);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const guess = GUESS[raw[y * (row + 1)]!];
    if (!guess) throw new Error('the PNG has an unknown filter');
    for (let i = 0; i < row; i++) {
      const at = y * row + i;
      const left = i >= step ? lines[at - step]! : 0;
      lines[at] = raw[at + y + 1]! + guess(left, y ? lines[at - row]! : 0, y && i >= step ? lines[at - row - step]! : 0);
    }
    for (let x = 0; x < width; x++) {
      const [from, to] = [y * row + x * channels, (y * width + x) * 4];
      if (type === 3) {
        const byte = lines[y * row + ((x * bits) >> 3)]!;
        const index = (byte >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
        for (let k = 0; k < 3; k++) data[to + k] = palette?.[index * 3 + k] ?? 0;
        data[to + 3] = clear?.[index] ?? 255;
      } else {
        const colour = channels > 2;
        for (let k = 0; k < 3; k++) data[to + k] = lines[from + (colour ? k : 0)]!;
        data[to + 3] = channels % 2 ? 255 : lines[from + channels - 1]!;
      }
    }
  }
  return { width, height, data };
}
