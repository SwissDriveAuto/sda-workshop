import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const config = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'vercel.json'), 'utf8')) as VercelConfig;
const everywhere = new Map(config.headers.find((rule) => rule.source === '/(.*)')?.headers.map(({ key, value }) => [key, value]));

test('the security policy allows own files only', () => {
  const policy = everywhere.get('Content-Security-Policy') ?? '';
  const directives = new Map(policy.split(';').map((part) => part.trim().split(/\s+/)).map(([name = '', ...values]) => [name, values.join(' ')]));
  assert.equal(directives.get('default-src'), "'self'");
  for (const name of ['base-uri', 'form-action', 'frame-ancestors', 'object-src']) assert.equal(directives.get(name), "'none'", name);
  for (const [name, value] of directives) assert.match(value, /^'(self|none)'$/, name);
});

test('the other security headers are set, and no cookie', () => {
  assert.equal(everywhere.get('X-Content-Type-Options'), 'nosniff');
  for (const key of ['Referrer-Policy', 'Permissions-Policy', 'Strict-Transport-Security', 'X-Frame-Options', 'Cross-Origin-Opener-Policy']) {
    assert.ok(everywhere.get(key), key);
  }
  assert.ok(!everywhere.has('Set-Cookie'));
});
