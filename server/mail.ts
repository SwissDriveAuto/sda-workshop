/** The mails: to a folder or the console of this computer, or to people through the HTTP interface of a mail service. */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { foreign } from '../src/html.ts';
import { MAIL_MS } from './limits.ts';
import type { Decision } from './reviews.ts';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export type SendMail = (mail: Mail) => Promise<void>;

interface Service {
  /** The setting with the key. */
  keyName: string;
  url: string;
  headers(key: string): Record<string, string>;
  body(from: string, mail: Mail): object;
}
/** To add another service, describe its request here and in the README. */
export const MAIL_SERVICES = {
  // https://resend.com/docs/api-reference/emails/send-email
  resend: {
    keyName: 'RESEND_API_KEY',
    url: 'https://api.resend.com/emails',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (from, { to, subject, text }) => ({ from, to: [to], subject, text }),
  },
} as const satisfies Record<string, Service>;
export type MailService = keyof typeof MAIL_SERVICES;
export const isMailService = (name: string): name is MailService => Object.hasOwn(MAIL_SERVICES, name);

export type MailTarget = 'console' | { folder: string } | { service: MailService; key: string; from: string };

/** Its `code` goes to the log. Neither the message nor the code repeats the mail, the key or the words of the service, which can hold the address. */
export class MailError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`the mail service: ${code}`);
    this.code = code;
  }
}

/** `url` and `ms` are for the tests. */
export function mailer(target: MailTarget, { url, ms = MAIL_MS }: { url?: string; ms?: number } = {}): SendMail {
  if (target === 'console') return async (mail) => console.log(`\n--- mail to ${mail.to}\n${mail.subject}\n\n${mail.text}\n---`);
  if ('service' in target) return (mail) => post(MAIL_SERVICES[target.service], target, mail, url, ms);
  return async (mail) => {
    await mkdir(target.folder, { recursive: true });
    await writeFile(path.join(target.folder, `${Date.now()}-${randomUUID()}.json`), `${JSON.stringify(mail, null, 2)}\n`, { mode: 0o600 });
  };
}

/** Once, without another try: after an unclear end the mail could arrive twice, and the person can ask again. */
async function post(service: Service, { key, from }: { key: string; from: string }, mail: Mail, url = service.url, ms: number): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'sda-workshop', ...service.headers(key) },
      body: JSON.stringify(service.body(from, mail)),
      // the key and the address go to this service only
      redirect: 'error',
      signal: AbortSignal.timeout(ms),
    });
  } catch (error) {
    throw new MailError((error as Error).name === 'TimeoutError' ? 'mail-timeout' : 'mail-connection');
  }
  // what the service writes about it is not needed, and not read
  await response.body?.cancel().catch(() => undefined);
  if (!response.ok) throw new MailError(`mail-http-${response.status}`);
}

const DECISION_TEXT: Readonly<Record<Decision, string>> = {
  approved: 'It is approved, and everybody can see it in the gallery. The games get it with the next object release. Thank you!',
  'needs-changes': 'It needs changes before it can be approved. Correct it, and send a new version for review.',
  refused: 'The workshop does not take this version.',
};
/** After a review. The name and the reason are words of others: this mail is plain text, and the name stays on its line. */
export const decisionMail = (to: string, { name, number }: { name: string; number: number }, decision: Decision, reason: string, link: string): Mail => ({
  to,
  subject: 'Your object in the SDA Workshop was reviewed',
  text: `Your object: ${foreign(name)} (version ${number})

${DECISION_TEXT[decision]}
${reason ? `\nThe reviewer wrote:\n\n${reason.replace(/^/gm, '> ')}\n` : ''}
See it here: ${link}
`,
});

/** When a version is in a release. It names no time that nobody can promise. */
export const releasedMail = (to: string, { name, number }: { name: string; number: number }, link: string): Mail => ({
  to,
  subject: 'Your object is ready for the games',
  text: `Your object: ${foreign(name)} (version ${number})

It is in the objects for the games now. Each game takes new objects at its own rhythm, usually within about a day.
An object that stops a car, or that stands in the place of a building, first needs a yes in the game.

See it here: ${link}
`,
});

/** To a moderator. It says nothing about the objects or their authors. */
export const waitingMail = (to: string, waiting: number, link: string, account: string): Mail => {
  const what = waiting === 1 ? '1 object waits for a review' : `${waiting} objects wait for a review`;
  return {
    to,
    subject: `${what} in the SDA Workshop`,
    text: `${what}: ${link}

You get this mail about once a day at most, while something waits, because you are a moderator of the workshop.
To stop it, sign in and take the tick away on the page "Your account": ${account}
`,
  };
};

export const codeMail = (to: string, code: string, minutes: number): Mail => ({
  to,
  subject: 'Your code for the SDA Workshop',
  text: `Your code is ${code}

Type it on the page where you asked for it, in the same browser. It works once, for ${minutes} minutes.

The workshop never asks you for this code by phone, chat or mail. Do not give it to anybody.
If you did not ask for a code, you can ignore this mail.
`,
});
