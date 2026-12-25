/** The picture of an approved object, for its card in the gallery: drawn here as the build draws those of `objects/`, never sent by a browser. */
import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { MODEL_GLB, PACKAGE_LIMITS } from 'your-map-your-rules/tools/object-check';
import { PICTURE } from '../src/picture-size.ts';
import { processUrl, runBeside, type Limits } from './beside.ts';
import { transaction } from './db.ts';
import { DRAWING, STORAGE, UPLOAD } from './limits.ts';
import type { Uploads } from './uploads.ts';

export const PICTURE_PROCESS = 'picture-process';
/** The PNG, or something else when the drawing did not work. */
export type Draw = (glb: Uint8Array) => Promise<unknown>;

export const drawPicture = (glb: Uint8Array, limits: Limits = DRAWING, file: URL = processUrl(PICTURE_PROCESS)): Promise<unknown> => runBeside(file, glb, limits);

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Only a PNG of the one size: the process that drew it had the file of a stranger. */
export function isPicture(value: unknown): value is Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength < 57 || value.byteLength > DRAWING.bytes) return false;
  const b = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  return b.subarray(0, 8).equals(SIGNATURE) && b.toString('latin1', 12, 16) === 'IHDR' && b.readUInt32BE(16) === PICTURE.width && b.readUInt32BE(20) === PICTURE.height && b.toString('latin1', b.length - 8, b.length - 4) === 'IEND';
}

/**
 * Draws the pictures that are missing, in any order, so that one that never works does not hold up the others. It begins
 * nothing after `until`, on the clock of `performance`.
 */
export async function drawMissing(uploads: Parameters<typeof keepPicture>[0], { most = Infinity, until = Infinity }: { most?: number; until?: number } = {}): Promise<{ drawn: number; failed: number }> {
  const done = { drawn: 0, failed: 0 };
  for (const id of await withoutPicture(uploads.pool)) {
    if (done.drawn + done.failed >= most || performance.now() >= until) break;
    await keepPicture(uploads, id).then(
      () => done.drawn++,
      () => done.failed++,
    );
  }
  return done;
}
async function withoutPicture(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>("select id from reviews where state = 'approved' and picture is null order by random()");
  return rows.map((row) => row.id);
}

/** Draws and keeps the picture of an approved version. Nothing happens when it has one. */
export async function keepPicture({ pool, store, draw = drawPicture }: Pick<Uploads, 'pool' | 'store'> & { draw?: Draw | undefined }, reviewId: string): Promise<void> {
  const { rows } = await pool.query<{ key: string; sha256: string }>("select f.key, f.sha256 from reviews r join files f on f.version_id = r.version_id where r.id = $1 and r.state = 'approved' and r.picture is null and f.path = $2", [reviewId, MODEL_GLB]);
  const file = rows[0];
  if (!file) return;
  const glb = await store.getBytes(file.key, PACKAGE_LIMITS.bytes);
  if (!glb || createHash('sha256').update(glb).digest('hex') !== file.sha256) throw new Error('model.glb is not the file that was checked');
  const picture = await draw(glb);
  if (!isPicture(picture)) throw new Error('no picture');

  const key = `pictures/${randomUUID()}.png`;
  // as for the files of a version: until the row has it, it counts as rubbish
  await pool.query('insert into removals (key, not_before) values ($1, now() + make_interval(secs => $2))', [key, 2 * UPLOAD.leaseSeconds]);
  /** From when on the file can go: a write without a clear end can still come. */
  let rubbishAfter: number = STORAGE.unclearSeconds;
  let kept = false;
  try {
    await store.put(key, picture, { contentType: 'image/png', cacheControl: 'private, max-age=31536000, immutable' });
    rubbishAfter = 0;
    kept = await transaction(pool, async (db) => {
      const { rowCount } = await db.query('update reviews set picture = $2 where id = $1 and picture is null and exists (select 1 from removals where key = $2 and taken is null)', [reviewId, key]);
      if (rowCount) await db.query('delete from removals where key = $1', [key]);
      return !!rowCount;
    });
  } finally {
    // also when somebody else was faster
    if (!kept) await pool.query('update removals set not_before = now() + make_interval(secs => $2), taken = null where key = $1', [key, rubbishAfter]).catch(() => undefined);
  }
}
