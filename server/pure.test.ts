import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp, readEmail } from './app.ts';
import { clientNetworks, networks } from './ip.ts';
import { keyed } from './keyed.ts';
import { RULES, rulesWithMails } from './limits.ts';
import { readMigrations } from './migrate.ts';
import { checkName, nameKey } from './names.ts';
import { atLeast } from './profiles.ts';
import { readSettings, readStorage } from './settings.ts';
import { startApp } from './start.ts';

const ON = { ACCOUNTS: 'on', ACCOUNTS_SECRET: 'x'.repeat(32), SITE_ORIGIN: 'http://localhost:5173', MAIL: 'console', DATABASE_URL: 'postgresql://localhost/never' };

test('the accounts are off unless they are switched on', async () => {
  for (const env of [{}, { ACCOUNTS: '' }, { ACCOUNTS: 'off' }, { ...ON, ACCOUNTS: 'off' }]) {
    assert.equal(readSettings(env), undefined);
    const app = startApp(env);
    for (const [method, path] of [['GET', '/api/me'], ['POST', '/api/sign-in/code'], ['POST', '/api/sign-in'], ['DELETE', '/api/me']] as const) {
      const answer = await app(new Request(`http://localhost:5173${path}`, { method }), { after: () => assert.fail('works after the answer') });
      assert.equal(answer.status, 404, path);
    }
  }
  assert.ok(readSettings(ON));
});

test('the uploads have a switch of their own, and a folder only on this computer', () => {
  assert.equal(readSettings(ON)?.uploads, undefined);
  assert.equal(readSettings({ ...ON, UPLOADS: 'off', UPLOADS_STORAGE: 'folder:x' })?.uploads, undefined);
  assert.ok('folder' in readSettings({ ...ON, UPLOADS: 'on', UPLOADS_STORAGE: 'folder:x' })!.uploads!);
  assert.ok('folder' in readStorage({ ...ON, ACCOUNTS: 'off', UPLOADS: 'off', UPLOADS_STORAGE: 'folder:x' }), 'the cleaning works on when they are switched off');
  const s3 = { ...ON, UPLOADS: 'on', UPLOADS_STORAGE: 's3', UPLOADS_S3_ENDPOINT: 'https://s3.example.test', UPLOADS_S3_BUCKET: 'drafts', UPLOADS_S3_ACCESS_KEY_ID: 'id', UPLOADS_S3_SECRET_ACCESS_KEY: 'key' };
  assert.deepEqual(readSettings(s3)?.uploads, { endpoint: 'https://s3.example.test', region: 'us-east-1', bucket: 'drafts', accessKeyId: 'id', secretAccessKey: 'key', forcePathStyle: true });
  for (const [change, name] of [
    [{ UPLOADS: 'yes' }, /UPLOADS/],
    [{ ACCOUNTS: 'off' }, /UPLOADS needs ACCOUNTS/],
    [{ UPLOADS_STORAGE: '' }, /UPLOADS_STORAGE/],
    [{ UPLOADS_STORAGE: 'folder:' }, /UPLOADS_STORAGE/],
    [{ UPLOADS_S3_BUCKET: '' }, /UPLOADS_S3_BUCKET/],
    [{ UPLOADS_S3_ENDPOINT: 'nowhere' }, /UPLOADS_S3_ENDPOINT/],
  ] as const) assert.throws(() => readSettings({ ...s3, ...change }), name);
});

const REAL_MAIL = { ...ON, SITE_ORIGIN: 'https://workshop.example.test', MAIL: 'resend', RESEND_API_KEY: 'made-up-key', MAIL_FROM: 'Workshop <codes@example.test>' };

test('real mails need a service, its key and a sender', () => {
  assert.deepEqual(readSettings(REAL_MAIL)?.mail, { service: 'resend', key: 'made-up-key', from: 'Workshop <codes@example.test>' });
  assert.ok(readSettings({ ...REAL_MAIL, MAIL_FROM: 'codes@example.test' }));
  for (const [change, name] of [
    [{ RESEND_API_KEY: '' }, /RESEND_API_KEY/],
    [{ RESEND_API_KEY: 'made-up\nkey' }, /RESEND_API_KEY/],
    [{ MAIL_FROM: '' }, /MAIL_FROM/],
    [{ MAIL_FROM: 'Workshop' }, /MAIL_FROM/],
    [{ MAIL_FROM: 'A <a@example.test>\nBcc: <b@example.test>' }, /MAIL_FROM/],
    [{ MAIL: 'constructor' }, /MAIL/],
    [{ MAIL: 'folder:x' }, /MAIL/],
  ] as const) assert.throws(() => readSettings({ ...REAL_MAIL, ...change }), (error: Error) => name.test(error.message) && !error.message.includes('made-up'));
});

test('the mails of a day: from the setting, with a part for people with an account', () => {
  assert.equal(readSettings(ON)?.mailsPerDay, undefined);
  assert.equal(readSettings({ ...ON, MAILS_PER_DAY: '10' })?.mailsPerDay, 10);
  for (const wrong of ['0', '-1', '1.5', 'ten', '1e3', '1000000']) assert.throws(() => readSettings({ ...ON, MAILS_PER_DAY: wrong }), /MAILS_PER_DAY/);
  const parts = (perDay: number) => [rulesWithMails(perDay).mails[0]!.max, rulesWithMails(perDay).mailsToNew[0]!.max];
  assert.deepEqual([500, 10, 5, 2, 1].map(parts), [[500, 300], [10, 6], [5, 3], [2, 1], [1, 1]]);
  assert.deepEqual(rulesWithMails(RULES.mails[0].max), RULES, 'the same part as in the code');
});

test('the address of a game: optional, with https, and without a part of its own behind the #', () => {
  const on = { ...ON, UPLOADS: 'on', UPLOADS_STORAGE: 'folder:x' };
  assert.equal(readSettings(on)?.gameUrl, undefined);
  assert.equal(readSettings({ ...on, GAME_URL: 'https://game.example.test/?map=a' })?.gameUrl, 'https://game.example.test/?map=a');
  assert.equal(readSettings({ ...on, GAME_URL: 'http://localhost:5180' })?.gameUrl, 'http://localhost:5180/');
  for (const wrong of ['game', 'javascript:alert(1)', 'https://game.example.test/#x', 'https://a:b@game.example.test/']) assert.throws(() => readSettings({ ...on, GAME_URL: wrong }), /GAME_URL/);
  const online = { ...REAL_MAIL, UPLOADS: 'on', UPLOADS_STORAGE: 's3', UPLOADS_S3_ENDPOINT: 'https://s3.example.test', UPLOADS_S3_BUCKET: 'a', UPLOADS_S3_ACCESS_KEY_ID: 'a', UPLOADS_S3_SECRET_ACCESS_KEY: 'a' };
  assert.throws(() => readSettings({ ...online, GAME_URL: 'http://game.example.test/' }), /GAME_URL/);
});

test('the games that people may connect: none by default, and a wrong entry is named without its values', () => {
  const on = { ...ON, UPLOADS: 'on', UPLOADS_STORAGE: 'folder:x' };
  const game = { id: 'test-game', name: 'Test Game', redirect: 'https://game.example.test/back', secretHash: 'a'.repeat(64), enabled: true };
  const read = (...games: unknown[]) => readSettings({ ...on, CONNECT_GAMES: JSON.stringify(games) })?.games;
  assert.equal(readSettings(on)?.games, undefined);
  assert.equal(read(), undefined);
  assert.equal(readSettings({ ...ON, CONNECT_GAMES: JSON.stringify([game]) })?.games, undefined, 'not without the uploads');
  assert.deepEqual(read(game), [game]);
  assert.ok(read({ ...game, redirect: 'http://localhost:5180/back' }) && read({ ...game, enabled: false }));
  const wrong: [string, unknown][] = [
    ['id', 'Test Game'], ['name', ''], ['name', 'two\nlines'], ['redirect', 'http://game.example.test/back'], ['redirect', 'https://game.example.test/#back'], ['redirect', 'https://a:b@game.example.test/'], ['redirect', 'javascript:alert(1)'],
    ['secretHash', 'the-secret-itself'], ['enabled', 'false'], ['enabled', undefined],
  ];
  for (const [field, value] of wrong) {
    assert.throws(() => read({ ...game, [field]: value }), (error: Error) => {
      assert.match(error.message, new RegExp(`CONNECT_GAMES: "${field}" of game 1`));
      return !error.message.includes('the-secret-itself');
    }, `${field}: ${String(value)}`);
  }
  assert.throws(() => read(game, game), /twice/);
  assert.throws(() => read(...Array.from({ length: 21 }, (_, i) => ({ ...game, id: `game-${i}` }))), /at most 20/);
  for (const text of ['{', '{}', 'test-game']) assert.throws(() => readSettings({ ...on, CONNECT_GAMES: text }), /CONNECT_GAMES/);
});

test('the daily cleaning needs a secret and a storage, not the uploads', () => {
  const cleaning = { ...ON, CRON_SECRET: 'c'.repeat(16), UPLOADS_STORAGE: 'folder:x' };
  assert.ok(readSettings(cleaning)?.cleaning);
  assert.equal(readSettings({ ...cleaning, CRON_SECRET: '' })?.cleaning, undefined);
  assert.equal(readSettings({ ...cleaning, UPLOADS_STORAGE: '' })?.cleaning, undefined);
  for (const wrong of ['too-short', 'with a space in it']) assert.throws(() => readSettings({ ...cleaning, CRON_SECRET: wrong }), /CRON_SECRET/);
});

test('a wrong setting is named, without its value', () => {
  const wrong: [Record<string, string>, RegExp][] = [
    [{ ACCOUNTS: 'yes' }, /ACCOUNTS/],
    [{ ACCOUNTS_SECRET: 'short-secret' }, /ACCOUNTS_SECRET/],
    [{ DATABASE_URL: '' }, /DATABASE_URL/],
    [{ SITE_ORIGIN: 'http://localhost:5173/path' }, /SITE_ORIGIN/],
    [{ SITE_ORIGIN: 'http://workshop.example.test' }, /SITE_ORIGIN/],
    [{ MAIL: 'smtp' }, /MAIL/],
    // codes in the log of a server on the internet
    [{ SITE_ORIGIN: 'https://workshop.example.test' }, /MAIL/],
  ];
  for (const [change, message] of wrong) {
    assert.throws(() => readSettings({ ...ON, ...change }), (error: Error) => {
      assert.match(error.message, message);
      assert.ok(!error.message.includes('short-secret'));
      return true;
    });
  }
});

test('an address the app does not know gets 404, also the ones of the library', async () => {
  const app = createApp({});
  for (const path of ['/api/', '/api/auth/get-session', '/api/auth/update-user', '/api/me/', '/api/constructor']) {
    assert.equal((await app(new Request(`http://localhost${path}`), { after: () => undefined })).status, 404, path);
  }
});

test('hashes need the key, and differ for each use', () => {
  assert.notEqual(keyed('a', 'code', '123456'), keyed('b', 'code', '123456'));
  assert.notEqual(keyed('a', 'code', '123456'), keyed('a', 'limit', '123456'));
});

test('e-mail addresses are read in one way only', () => {
  assert.equal(readEmail(' Person-1@Example.TEST '), 'person-1@example.test');
  for (const wrong of ['', 'person', 'a@b', 'a b@example.test', 'a@example.test\nbcc: b@example.test', 'a@-example.test', `${'a'.repeat(65)}@example.test`, 7, null, ['a@example.test']]) {
    assert.equal(readEmail(wrong), undefined, String(wrong));
  }
  // the library sends no code to these, and says so only after the answer
  for (const refused of ['a&b@example.test', 'o/m@example.test', 'first..last@example.test', '.first@example.test', 'last.@example.test', "o'@example.test", 'person@example.xn--p1ai']) assert.equal(readEmail(refused), undefined, refused);
});

test('the limits count an IPv4 address, or the /64 and the /48 of an IPv6 address', () => {
  const network = (text: string): string | undefined => networks(text)?.join(' ');
  assert.equal(network('192.0.2.7'), '192.0.2.7');
  assert.equal(network('::ffff:192.0.2.7'), '192.0.2.7');
  assert.equal(network('::ffff:c000:207'), '192.0.2.7');
  assert.equal(network('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64 2001:db8:1::/48');
  assert.equal(network('2001:db8:1:2::1'), network('2001:0DB8:1:2:ffff::9'));
  assert.notEqual(network('2001:db8:1:2::1'), network('2001:db8:1:3::1'));
  assert.equal(networks('2001:db8:1:2::1')![1], networks('2001:db8:1:3::1')![1]);
  assert.notEqual(networks('2001:db8:1:2::1')![1], networks('2001:db8:2:2::1')![1]);
  assert.equal(network('::1'), '0:0:0:0::/64 0:0:0::/48');
  for (const wrong of ['', 'localhost', '192.0.2.7, 192.0.2.8', 'fe80::1%eth0', '1.2.3']) assert.equal(network(wrong), undefined, wrong);
});

test('a header counts only when the settings name it', () => {
  const clientNetwork = (...of: Parameters<typeof clientNetworks>): string => clientNetworks(...of).join();
  const request = new Request('http://localhost/', { headers: { 'x-client': '192.0.2.1', 'x-forwarded-for': '192.0.2.2' } });
  assert.equal(clientNetwork(request, '192.0.2.9', undefined), '192.0.2.9');
  assert.equal(clientNetwork(request, '192.0.2.9', 'x-client'), '192.0.2.1');
  // missing where it should be: one counter for all, never a fallback that a visitor can choose
  assert.equal(clientNetwork(request, '192.0.2.9', 'x-other'), 'unknown');
  // the same with more than one value, or one that is no address
  for (const values of [['192.0.2.1', '192.0.2.2'], ['192.0.2.1, 192.0.2.2'], ['odd'], ['192.0.2.1:80'], ['']]) assert.equal(clientNetwork(new Request('http://localhost/', { headers: values.map((value) => ['x-client', value]) }), '192.0.2.9', 'x-client'), 'unknown', values.join());
});

test('names: letters of every language, no address, no name of the workshop', () => {
  for (const name of ['Zoë', "Jean-Luc d'Arc", 'Müller 2', 'Иван', '山田太郎', 'हिन्दी', 'J. R.']) assert.ok('name' in checkName(name), name);
  assert.deepEqual(checkName('  Two   Words '), { name: 'Two Words', key: nameKey('two words') });
  const problems: [string, string][] = [
    ['a', 'length'], ['', 'length'], ['x'.repeat(41), 'length'],
    ['person@example.test', 'address'], ['www.example', 'address'], ['example.test', 'address'], ['http://x', 'address'],
    ['<b>bold</b>', 'characters'], ['two\nlines', 'characters'], ['zero\u200bwidth', 'characters'], ['\u202eright', 'characters'], ['...', 'characters'], ['o\u0338\u0336\u0335\u0334', 'characters'],
    ['Maintainer', 'reserved'], ['MAINTA1NER', 'reserved'], ['Anonymous contributor', 'reserved'], ['аdmin', 'reserved'], // the first letter is Cyrillic
  ];
  for (const [name, problem] of problems) assert.deepEqual(checkName(name), { problem }, name);
  assert.equal(nameKey('Zoë'), nameKey('ZOE'));
  assert.equal(nameKey('Paul'), nameKey('PAUI'));
  // vowels of other scripts are no accents
  assert.notEqual(nameKey('कि'), nameKey('का'));
});

test('each role may do what those before it may', () => {
  assert.ok(atLeast('maintainer', 'reviewer') && atLeast('reviewer', 'reviewer') && !atLeast('contributor', 'reviewer'));
});

test('the migrations only add', async () => {
  const files = await readMigrations();
  // a number can be missing for a while, when two are made at the same time; none is there twice
  assert.equal(new Set(files.map(({ name }) => name.slice(0, 4))).size, files.length);
  files.forEach(({ name, sql }) => {
    assert.match(name, /^\d{4}_[a-z0-9_]+\.sql$/);
    const code = sql.replace(/--.*/g, '').replace(/on delete (cascade|set null)/g, '');
    assert.doesNotMatch(code, /\b(drop|truncate|delete|rename|update)\b/i, name);
  });
});
