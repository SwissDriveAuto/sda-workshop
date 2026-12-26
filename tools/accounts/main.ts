/** `npm run accounts`: the database of the accounts, for the person who runs the site. */
import { createInterface } from 'node:readline/promises';
import { readEmail } from '../../server/app.ts';
import { openDatabase } from '../../server/db.ts';
import { migrate } from '../../server/migrate.ts';
import { accountOf, blockedOfInbox, deleteAccount, forgetBlockedAddress, isBlockedAddress, isRole, profileOf, ROLES, setBlocked, setRole } from '../../server/profiles.ts';
import { keyed } from '../../server/keyed.ts';
import { readSecret, readStorage } from '../../server/settings.ts';
import { openStorage } from '../../server/storage.ts';
import { drawMissing } from '../../server/pictures.ts';
import { cleanStorage, cleanWaiting } from '../../server/uploads.ts';

const USAGE = `Usage: npm run accounts -- <command>
  migrate                    bring the database to the newest state
  clean                      delete the files of uploads and drafts that are over. Run it every day, also after the uploads were switched off; it needs the settings of the site and of the storage. It also looks into the storage, and deletes what lies in waiting/ for more than a day
  pictures                   draw the pictures of approved objects that have none, for example after a drawing that failed
  role <address> <role>      give a role: ${ROLES.join(', ')}
  block <address>            block an account and end its sessions
  unblock <address>          let the blocked accounts of an inbox in again, also after one was deleted
  delete <address> [keep-name]
                             delete an account, for a person who asks for it. Of a blocked one, a hash of the address stays for a year.
                             Approved objects stay, by "Anonymous contributor", or with their name when the person wants that
The person must have signed in once. DATABASE_URL names the database. "unblock" and "delete" need ACCOUNTS_SECRET, the one of the site.`;

class Stop extends Error {}
const stop = (text: string): never => {
  throw new Stop(text);
};

async function ask(question: string): Promise<void> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await Promise.race([lines.question(`${question} [y/N] `), new Promise<string>((resolve) => lines.once('close', () => resolve('')))]);
  lines.close();
  if (!/^y(es)?$/i.test(answer.trim())) stop('Nothing changed.');
}

const cleaned = (removed: number, failed: number): string => `Deleted: ${removed}.${failed ? ` Refused by the storage: ${failed}. They are tried again later.` : ''}`;

/** Asks nothing: it only adds what is missing. */
async function pictures(): Promise<string> {
  const url = process.env.DATABASE_URL || stop('DATABASE_URL is not set');
  const store = openStorage(readStorage(process.env), keyed(readSecret(process.env), 'files', 'addresses'));
  const pool = openDatabase(url);
  try {
    const { drawn, failed } = await drawMissing({ pool, store });
    return `Drawn: ${drawn}.${failed ? ` Not possible: ${failed}. Their cards have no picture.` : ''}`;
  } finally {
    await pool.end();
  }
}

/** Asks nothing: it deletes only what the site gave up, and a timer can run it. */
async function clean(): Promise<string> {
  const url = process.env.DATABASE_URL || stop('DATABASE_URL is not set');
  const store = openStorage(readStorage(process.env), keyed(readSecret(process.env), 'files', 'addresses'));
  const pool = openDatabase(url);
  try {
    const { removed, failed } = await cleanStorage({ pool, store }, { most: 10_000 });
    const lines = [cleaned(removed, failed)];
    try {
      const waiting = await cleanWaiting(store);
      lines.push(`In waiting/, older than a day: ${cleaned(waiting.removed, waiting.failed)}`);
    } catch (error) {
      console.log(lines[0]);
      stop(`No list of the files in waiting/, so old ones can still be there. The key needs the right to list the bucket. ${(error as Error).message}`);
    }
    return lines.join('\n');
  } finally {
    await pool.end();
  }
}

async function run([command, address, role]: string[]): Promise<string> {
  if (command === 'clean') return clean();
  if (command === 'pictures') return pictures();
  const known = command === 'migrate' || command === 'block' || command === 'unblock' || (command === 'delete' && (role === undefined || role === 'keep-name')) || (command === 'role' && isRole(role ?? ''));
  if (!known) stop(USAGE);
  const url = process.env.DATABASE_URL || stop('DATABASE_URL is not set');
  const where = URL.canParse(url) ? `${new URL(url).pathname.slice(1)} on ${new URL(url).hostname}` : stop('DATABASE_URL is not an address');
  const secret = command === 'unblock' || command === 'delete' ? readSecret(process.env) : '';
  const pool = openDatabase(url);
  try {
    if (command === 'migrate') {
      await ask(`Bring the database ${where} to the newest state?`);
      const done = await migrate(pool);
      return done.length ? `Done: ${done.join(', ')}` : 'The database is up to date.';
    }
    // no answer repeats the address
    const email = readEmail(address) ?? stop('This is not an e-mail address.');
    const account = await accountOf(pool, email);
    const describe = async (userId: string): Promise<string> => {
      const profile = await profileOf(pool, userId);
      return `the account "${profile.name ?? 'without a name'}" (${profile.role}${profile.blocked ? ', blocked' : ''}) in the database ${where}`;
    };
    if (command === 'unblock') {
      // a block counts for the whole inbox, so each of its blocked accounts keeps the person out
      const blocked = await blockedOfInbox(pool, email);
      for (const userId of blocked) {
        await ask(`Unblock ${await describe(userId)}${userId === account?.userId ? '' : ', which has another address of the same inbox'}?`);
        await setBlocked(pool, userId, false);
      }
      if (blocked.length) return (await isBlockedAddress(pool, secret, email)) ? 'Done. A blocked account of this inbox that was deleted still keeps the person out: run the same command again.' : 'Done.';
      await ask(`This inbox has no blocked account. If a blocked one was deleted in the database ${where}, may the person come back?`);
      return (await forgetBlockedAddress(pool, secret, email)) ? 'Done.' : 'There was no blocked one either. Nothing changed.';
    }
    if (!account) return stop('There is no account with this address. The person must sign in once.');
    const person = await describe(account.userId);
    if (command === 'role' && isRole(role!)) {
      await ask(`Give the role ${role} to ${person}?`);
      await setRole(pool, (await profileOf(pool, account.userId)).id, role, null);
    } else if (command === 'delete') {
      await ask(`Delete ${person} for ever?${role === 'keep-name' ? ' The name stays on approved objects.' : ''}`);
      await deleteAccount(pool, secret, account.userId, role === 'keep-name');
    } else {
      await ask(`Block ${person}?`);
      await setBlocked(pool, account.userId, true);
    }
    return 'Done.';
  } finally {
    await pool.end();
  }
}

try {
  console.log(await run(process.argv.slice(2)));
} catch (error) {
  // the details of a database error can hold an address
  const code = (error as { code?: unknown } | null)?.code;
  console.error(error instanceof Stop || !code ? (error as Error).message : `The database refused: ${String(code)}`);
  process.exitCode = 1;
}
