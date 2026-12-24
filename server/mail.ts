/** The mails. There is no real sender yet: they go to a folder or to the console of this computer. */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MailTarget } from './settings.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type SendMail = (mail: Mail) => Promise<void>;

export function mailer(target: MailTarget): SendMail {
  if (target === 'console') return async (mail) => console.log(`\n--- mail to ${mail.to}\n${mail.subject}\n\n${mail.text}\n---`);
  return async (mail) => {
    await mkdir(target.folder, { recursive: true });
    await writeFile(path.join(target.folder, `${Date.now()}-${randomUUID()}.json`), `${JSON.stringify(mail, null, 2)}\n`, { mode: 0o600 });
  };
}

export const codeMail = (to: string, code: string, minutes: number): Mail => ({
  to,
  subject: 'Your code for the SDA Workshop',
  text: `Your code is ${code}

Type it on the page where you asked for it. It works once, for ${minutes} minutes.

The workshop never asks you for this code by phone, chat or mail. Do not give it to anybody.
If you did not ask for a code, you can ignore this mail.
`,
});
