/** Brings the database to the newest state: runs each file of `migrations/` once, in the order of their numbers. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { transaction } from './db.ts';

const FOLDER = path.join(import.meta.dirname, 'migrations');
/** Any number, the same for all who migrate this database at the same time. */
const LOCK = 13_2026;

export interface Migration {
  name: string;
  sql: string;
}

export async function readMigrations(folder = FOLDER): Promise<Migration[]> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(path.join(folder, name), 'utf8') })));
}

/** Runs what is missing and answers its names. Stops when a file that ran before has changed or is gone. */
export async function migrate(pool: Pool, migrations?: readonly Migration[]): Promise<string[]> {
  const files = migrations ?? (await readMigrations());
  return transaction(pool, async (db) => {
    await db.query('select pg_advisory_xact_lock($1)', [LOCK]);
    await db.query('create table if not exists migrations (name text primary key, sha256 text not null, ran_at timestamptz not null default now())');
    const { rows } = await db.query<{ name: string; sha256: string }>('select name, sha256 from migrations order by name');
    const ran = new Map(rows.map((row) => [row.name, row.sha256]));
    for (const name of ran.keys()) if (!files.some((file) => file.name === name)) throw new Error(`the migration ${name} ran here, but its file is gone`);
    const done: string[] = [];
    for (const { name, sql } of files) {
      const sha256 = createHash('sha256').update(sql).digest('hex');
      const before = ran.get(name);
      if (before && before !== sha256) throw new Error(`the migration ${name} changed after it ran here: write a new file instead`);
      if (before) continue;
      await db.query(sql);
      await db.query('insert into migrations (name, sha256) values ($1, $2)', [name, sha256]);
      done.push(name);
    }
    return done;
  });
}
