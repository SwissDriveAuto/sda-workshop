/** Mails that nobody waits for: to the moderators when an object waits, and to an author whose object is in a release. All after an answer or by the timer. */
import type { Pool } from 'pg';
import { ACCOUNT_PAGE, REVIEW_PAGE, UPLOADS_PAGE } from '../src/addresses.ts';
import { transaction } from './db.ts';
import { Refusal, waitFor } from './http.ts';
import { keyed } from './keyed.ts';
import { count, countIn, noticeCounts, type Rules } from './limits.ts';
import { releasedMail, waitingMail, type SendMail } from './mail.ts';
import { JOINED, MAY_DECIDE_OWN, WAITING } from './reviews.ts';
import { HIDDEN } from './uploads.ts';

export interface Notices {
  pool: Pool;
  secret: string;
  rules: Rules;
  /** The address of the site. */
  origin: string;
  sendMail: SendMail;
  /** Never with an address. */
  logError(where: string, error: unknown): void;
}

/**
 * To each moderator who wants it, one mail a day while something waits that this person may decide. It names nobody.
 * `submitter`: who has just sent a version, and gets none; without one it is the reminder of the daily timer, for what came
 * after the last mail. It begins nothing new after `until` (on the clock of `performance`).
 */
export async function tellModerators({ pool, secret, rules, origin, sendMail, logError }: Notices, { submitter, until = Infinity }: { submitter?: string; until?: number }): Promise<void> {
  const { rows } = await pool.query<{ id: string; email: string; waiting: number }>(
    `select m.id, u.email, (select count(*) from ${JOINED} where ${WAITING} and (p.id <> m.id or ${MAY_DECIDE_OWN}))::int as waiting from profiles m join users u on u.id = m.user_id
     where m.role in ('reviewer', 'maintainer') and m.wants_review_mails and not m.blocked and m.id is distinct from $1::uuid`,
    [submitter ?? null],
  );
  for (const { id, email, waiting } of rows) {
    if (performance.now() >= until) return;
    if (!waiting) continue;
    if (await count(pool, [{ key: keyed(secret, 'limit', `review mails ${id}`), rules: rules.reviewMailsPerPerson }, ...noticeCounts(rules)])) continue;
    await sendMail(waitingMail(email, waiting, `${origin}${REVIEW_PAGE}`, `${origin}${ACCOUNT_PAGE}`)).catch((error: unknown) => logError('sending a mail', error));
  }
}

/**
 * One mail for each version that `publish` has noted in a release: that command knows no mail service, so the daily
 * cleaning sends them. Each is noted before it goes, so two at once never send it twice. It stops at the first error, at
 * the end of the mails of the day, and begins nothing new after `until` (on the clock of `performance`). Answers how many went.
 */
export async function tellReleased({ pool, rules, origin, sendMail, logError }: Notices, until = Infinity): Promise<number> {
  let sent = 0;
  try {
    while (performance.now() < until) {
      const next = await transaction(pool, async (db) => {
        const { rows } = await db.query<{ id: string; object: string; name: string; number: number; email: string }>(
          `select r.id, o.id as object, v.name, v.number, u.email from ${JOINED} join users u on u.id = p.user_id
           where r.release is not null and r.release_told_at is null and not p.blocked and not ${HIDDEN} order by r.released_at limit 1 for update of r skip locked`,
        );
        if (!rows[0]) return undefined;
        const wait = await countIn(db, noticeCounts(rules));
        if (wait) throw waitFor(wait);
        await db.query('update reviews set release_told_at = now() where id = $1', [rows[0].id]);
        return rows[0];
      });
      if (!next) break;
      await sendMail(releasedMail(next.email, next, `${origin}${UPLOADS_PAGE}#${next.object}`));
      sent++;
    }
  } catch (error) {
    // a refusal: no mails are left for today
    if (!(error instanceof Refusal)) logError('sending a mail', error);
  }
  return sent;
}
