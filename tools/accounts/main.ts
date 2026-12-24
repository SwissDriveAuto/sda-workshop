/** `npm run accounts`: the database of the accounts, for the person who runs the site. */
import { createInterface } from 'node:readline/promises';
import { readEmail } from '../../server/app.ts';
import { openDatabase } from '../../server/db.ts';
import { migrate } from '../../server/migrate.ts';
import { accountOf, isRole, profileOf, ROLES, setBlocked, setRole } from '../../server/profiles.ts';

const USAGE = `Usage: npm run accounts -- <command>
  migrate                    bring the database to the newest state
  role <address> <role>      give a role: ${ROLES.join(', ')}
  block <address>            block an account and end its sessions
  unblock <address>          let a blocked account in again
The person must have signed in once. DATABASE_URL names the database.`;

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

async function run([command, address, role]: string[]): Promise<string> {
  const known = command === 'migrate' || command === 'block' || command === 'unblock' || (command === 'role' && isRole(role ?? ''));
  if (!known) stop(USAGE);
  const url = process.env.DATABASE_URL || stop('DATABASE_URL is not set');
  const where = URL.canParse(url) ? `${new URL(url).pathname.slice(1)} on ${new URL(url).hostname}` : stop('DATABASE_URL is not an address');
  const pool = openDatabase(url);
  try {
    if (command === 'migrate') {
      await ask(`Bring the database ${where} to the newest state?`);
      const done = await migrate(pool);
      return done.length ? `Done: ${done.join(', ')}` : 'The database is up to date.';
    }
    // no answer repeats the address
    const account = await accountOf(pool, readEmail(address) ?? stop('This is not an e-mail address.'));
    if (!account) return stop('There is no account with this address. The person must sign in once.');
    const profile = await profileOf(pool, account.userId);
    const person = `the account "${profile.name ?? 'without a name'}" (${profile.role}${profile.blocked ? ', blocked' : ''}) in the database ${where}`;
    if (command === 'role' && isRole(role!)) {
      await ask(`Give the role ${role} to ${person}?`);
      await setRole(pool, profile.id, role, null);
    } else {
      await ask(`${command === 'block' ? 'Block' : 'Unblock'} ${person}?`);
      await setBlocked(pool, account.userId, command === 'block');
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
