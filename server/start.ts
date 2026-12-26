/** The server part with the settings of the environment. */
import { createApp, type App } from './app.ts';
import { openDatabase } from './db.ts';
import { rulesWithMails } from './limits.ts';
import { mailer } from './mail.ts';
import { keyed } from './keyed.ts';
import { readSettings } from './settings.ts';
import { openStorage, type DraftStore, type UploadStorage } from './storage.ts';

/** While the accounts are switched off, this opens no database and needs no other setting. `siteObjects`: the ids of the objects of Git. */
export function startApp(env: NodeJS.ProcessEnv, siteObjects: readonly string[] = []): App {
  const settings = readSettings(env);
  const open = (storage: UploadStorage): DraftStore => openStorage(storage, keyed(settings!.secret, 'files', 'addresses'));
  return createApp({
    ...(settings?.mailsPerDay ? { rules: rulesWithMails(settings.mailsPerDay) } : {}),
    accounts: settings && { settings, siteObjects, pool: openDatabase(settings.databaseUrl), sendMail: mailer(settings.mail), store: settings.uploads && open(settings.uploads), cleaning: settings.cleaning && { secret: settings.cleaning.secret, store: open(settings.cleaning.storage) } },
  });
}
