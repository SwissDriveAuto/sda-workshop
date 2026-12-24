import { Pool, type PoolClient } from 'pg';

export function openDatabase(url: string): Pool {
  const pool = new Pool({ connectionString: url, max: 5 });
  // a connection that breaks while nobody uses it: the next query opens a new one
  pool.on('error', () => undefined);
  return pool;
}

/** Runs `work` completely or not at all. */
export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let broken = false;
  try {
    await db.query('begin');
    const result = await work(db);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback').catch(() => (broken = true));
    throw error;
  } finally {
    db.release(broken);
  }
}
