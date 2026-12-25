/** The request to a mail service, with a made-up one on this computer. Nothing is sent. */
import assert from 'node:assert/strict';
import { createServer, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { codeMail, MailError, mailer } from './mail.ts';

const TARGET = { service: 'resend', key: 'made-up-key', from: 'Workshop <codes@example.test>' } as const;
const MAIL = codeMail('person-1@example.test', '123456', 10);

async function service(t: TestContext, answer: RequestListener): Promise<string> {
  const server = createServer(answer).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  t.after(() => void (server.closeAllConnections(), server.close()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/emails`;
}

test('one request, with the key in its header and the mail as JSON', async (t) => {
  const asked: { method?: string | undefined; headers: IncomingHttpHeaders; body: unknown }[] = [];
  const url = await service(t, async (req, res) => {
    let text = '';
    for await (const part of req) text += String(part);
    asked.push({ method: req.method, headers: req.headers, body: JSON.parse(text) });
    res.end('{"id":"1"}');
  });
  await mailer(TARGET, { url })(MAIL);
  assert.equal(asked.length, 1);
  const [{ method, headers, body }] = asked as [(typeof asked)[0]];
  assert.deepEqual([method, headers.authorization, headers['content-type']], ['POST', 'Bearer made-up-key', 'application/json']);
  assert.ok(headers['user-agent'], 'the service refuses a request without it');
  assert.deepEqual(body, { from: TARGET.from, to: [MAIL.to], subject: MAIL.subject, text: MAIL.text });
});

test('what goes wrong is an error that repeats nothing, after one request', async (t) => {
  const failing = async (answer: RequestListener, code: string) => {
    let asked = 0;
    const url = await service(t, (req, res) => (asked++, answer(req, res)));
    await assert.rejects(mailer(TARGET, { url, ms: 200 })(MAIL), (error: Error) => {
      assert.ok(error instanceof MailError);
      assert.equal(error.code, code);
      assert.doesNotMatch(`${error.stack}${JSON.stringify(error)}${String(error.cause)}`, /person-1|123456|made-up-key/);
      return true;
    });
    assert.equal(asked, 1);
  };
  await failing((_, res) => void res.writeHead(403).end(`{"message":"${MAIL.to} is not verified"}`), 'mail-http-403');
  await failing((_, res) => void res.writeHead(429, { 'retry-after': '1' }).end(), 'mail-http-429');
  // the key goes nowhere else
  await failing((_, res) => void res.writeHead(307, { location: '/other' }).end(), 'mail-connection');
  await failing((req) => void req.socket.destroy(), 'mail-connection');
  await failing(() => undefined, 'mail-timeout');
});
