/** The server part with the settings of the environment. */
import { createApp, type App } from './app.ts';
import { openDatabase } from './db.ts';
import { mailer } from './mail.ts';
import { keyed } from './keyed.ts';
import { readSettings } from './settings.ts';
import { openStorage } from './storage.ts';

/** While the accounts are switched off, this opens no database and needs no other setting. */
export function startApp(env: NodeJS.ProcessEnv): App {
  const settings = readSettings(env);
  return createApp({ accounts: settings && { settings, pool: openDatabase(settings.databaseUrl), sendMail: mailer(settings.mail), store: settings.uploads && openStorage(settings.uploads, keyed(settings.secret, 'files', 'addresses')) } });
}
