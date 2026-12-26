/**
 * Reports about objects, and what a maintainer does with them: hide an object, show it again, block its author. Every
 * step is kept, and every step can be undone. An object is named by its id in the releases: the ones of Git
 * are not in the database.
 */
import type { Pool, PoolClient } from 'pg';
import { REPORT_LENGTH } from '../src/name-length.ts';
import { isId } from '../src/object-list.ts';
import { transaction } from './db.ts';
import { Refusal } from './http.ts';
import { BLOCKED_LIST, REPORT_LIST, REPORTS_SHOWN } from './limits.ts';
import { atLeast, changeBlocked, MAY_BLOCK, type Profile, type Role } from './profiles.ts';
import { readReason } from './reviews.ts';

export const REPORT_REASONS = ['rights', 'private', 'place', 'offensive', 'broken', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
const isReportReason = (value: unknown): value is ReportReason => (REPORT_REASONS as readonly unknown[]).includes(value);

export const objectIn = (value: unknown): string => {
  if (!isId(value)) throw new Refusal(404, 'not-found');
  return value;
};

export interface NewReport {
  slug: string;
  reason: ReportReason;
  words: string;
}
/** A report as it is stored, or a refusal. "Something else" needs words. */
export function readReport({ object, reason, words = '' }: Readonly<Record<string, unknown>>): NewReport {
  const slug = objectIn(object);
  const text = words === '' ? '' : readReason(words, REPORT_LENGTH);
  if (!isReportReason(reason) || text === undefined || (reason === 'other' && !text)) throw new Refusal(400, 'report');
  return { slug, reason, words: text };
}
/** `profileId`: undefined for a visitor without an account. */
export async function addReport(pool: Pool, { slug, reason, words }: NewReport, profileId: string | undefined): Promise<void> {
  await pool.query('insert into reports (slug, reason, words, profile_id) values ($1, $2, $3, $4)', [slug, reason, words, profileId ?? null]);
}

/** The ids of all hidden objects. */
export async function hiddenObjects(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ slug: string }>('select slug from hidings where shown_at is null order by slug');
  return rows.map((row) => row.slug);
}

// ---- the maintainer ----

/** For everybody else the addresses do not exist. */
export function maintainerOrRefuse(person: Profile): Profile {
  if (!atLeast(person.role, 'maintainer')) throw new Refusal(404, 'not-found');
  return person;
}
/** Locks the own profile, with the role as it is now. */
async function lockMaintainer(db: PoolClient, id: string): Promise<void> {
  const { rows } = await db.query<Profile>('select id, name, role, blocked from profiles where id = $1 and not blocked for update', [id]);
  if (!rows[0]) throw new Refusal(401, 'signed-out');
  maintainerOrRefuse(rows[0]);
}

export interface Report {
  reason: ReportReason;
  words: string;
  createdAt: string;
  open: boolean;
  /** Somebody who was signed in; `person`: the public name, null without one. */
  account: boolean;
  person: string | null;
}
export interface Reported {
  object: string;
  /** The newest report: a decision is about the reports up to it. */
  newest: number;
  /** How many reports nobody has looked at. */
  open: number;
  hidden: boolean;
  /** Its newest approved version, when it is of an account. */
  name: string | null;
  kind: string | null;
  /** Null for an object of Git. */
  author: { id: string; name: string | null; blocked: boolean; mayBlock: boolean } | null;
  reports: Report[];
}
/**
 * Every object that was reported or hidden: the ones with open reports first, then the hidden ones, then the rest. In each
 * part the objects that exist come first (of accounts, and `siteObjects`, the ids of those of Git): reports about invented
 * ids cannot push them out of the list.
 */
export async function reportedObjects(pool: Pool, siteObjects: readonly string[] = []): Promise<Reported[]> {
  const { rows } = await pool.query<Reported>(
    `select s.slug as object, coalesce(c.newest, 0)::float8 as newest, coalesce(c.open, 0)::int as open, h.slug is not null as hidden, v.name, v.kind,
       case when p.id is not null then json_build_object('id', p.id, 'name', p.name, 'blocked', p.blocked, 'mayBlock', ${MAY_BLOCK}) end as author,
       coalesce(l.reports, '[]') as reports
     from (select slug from reports union select slug from hidings) s
       left join (select slug, max(id) as newest, count(*) filter (where closed_at is null) as open from reports group by slug) c on c.slug = s.slug
       left join hidings h on h.slug = s.slug and h.shown_at is null
       left join objects o on o.slug = s.slug
       left join profiles p on p.id = o.profile_id
       left join lateral (select a.name, a.kind from versions a join reviews r on r.version_id = a.id where a.object_id = o.id and r.state = 'approved' order by a.number desc limit 1) v on true
       left join lateral (
         select json_agg(json_build_object('reason', n.reason, 'words', n.words, 'createdAt', n.created_at, 'open', n.closed_at is null, 'account', n.profile_id is not null, 'person', w.name) order by n.id desc) as reports
         from (select * from reports where slug = s.slug order by id desc limit $1) n left join profiles w on w.id = n.profile_id
       ) l on true
     order by coalesce(c.open, 0) > 0 desc, h.slug is not null desc, (o.slug is not null or s.slug = any($3)) desc, c.newest desc nulls last, s.slug limit $2`,
    [REPORTS_SHOWN, REPORT_LIST, siteObjects],
  );
  return rows;
}

export const ACTIONS = ['hide', 'show', 'close'] as const;
export type Action = (typeof ACTIONS)[number];
export const isAction = (value: unknown): value is Action => (ACTIONS as readonly unknown[]).includes(value);

/**
 * `hide` and `close` end the reports up to `newest`, the last one that the maintainer saw: a later one stays open.
 * The same twice, also by two maintainers at the same moment, changes nothing more.
 */
export async function act(pool: Pool, maintainerId: string, slug: string, action: Action, newest: number): Promise<void> {
  await transaction(pool, async (db) => {
    await lockMaintainer(db, maintainerId);
    if (action === 'show') await db.query('update hidings set shown_at = now(), shown_by = $2 where slug = $1 and shown_at is null', [slug, maintainerId]);
    if (action === 'hide') await db.query('insert into hidings (slug, hidden_by) values ($1, $2) on conflict (slug) where shown_at is null do nothing', [slug, maintainerId]);
    if (action !== 'show') await db.query('update reports set closed_at = now(), closed_by = $2 where slug = $1 and id <= $3 and closed_at is null', [slug, maintainerId, newest]);
  });
}

/** Blocks the account, or lets it in again. Not the own one and not another maintainer: only the operator does that. */
export async function blockAuthor(pool: Pool, maintainerId: string, profileId: string, blocked: boolean): Promise<void> {
  await transaction(pool, async (db) => {
    await lockMaintainer(db, maintainerId);
    const { rows } = await db.query<{ role: Role; gone: boolean }>('select role, user_id is null as gone from profiles where id = $1 for update', [profileId]);
    if (!rows[0] || rows[0].gone) throw new Refusal(404, 'not-found');
    if (rows[0].role === 'maintainer') throw new Refusal(403, 'maintainer');
    await changeBlocked(db, profileId, blocked, maintainerId);
  });
}

export interface BlockedAccount {
  id: string;
  name: string | null;
  since: Date;
  /** The names of a few of its objects that were sent for review, the newest first: many people have no public name. Not of a draft, which nobody else sees. */
  objects: string[];
  /** Versions that wait for a review again when the account is let in. */
  waiting: number;
}
/** The blocked accounts that a page can let in again, the last one first. */
export async function blockedAccounts(pool: Pool): Promise<BlockedAccount[]> {
  const { rows } = await pool.query<BlockedAccount>(
    `select p.id, p.name, coalesce(b.since, p.created_at) as since,
       array(select v.name from objects o join lateral (select a.name, a.created_at from versions a join reviews r on r.version_id = a.id where a.object_id = o.id order by a.number desc limit 1) v on true where o.profile_id = p.id order by v.created_at desc limit 3) as objects,
       (select count(*) from reviews r join objects o on o.id = r.object_id where o.profile_id = p.id and r.state = 'in-review')::int as waiting
     from profiles p left join lateral (select max(changed_at) as since from block_changes where profile_id = p.id and blocked) b on true
     where p.blocked and ${MAY_BLOCK} order by since desc, p.id limit $1`,
    [BLOCKED_LIST],
  );
  return rows;
}
