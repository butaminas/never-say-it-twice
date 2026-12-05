import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findSecrets, redact, envSecrets, looksRandom, parseEnv } from '../../solution/lib/secrets.js';
import { tmpdir } from './helpers.mjs';

const appKey = 'base64:' + crypto.randomBytes(32).toString('base64');
const token = 'pulse_stg_' + crypto.randomBytes(20).toString('hex');

function project() {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, '.env'), `APP_KEY=${appKey}\nDB_PATH=data/app.sqlite\nPORT=3000\nexport API_TOKEN="abc123def456ghi789"\n`);
  fs.writeFileSync(path.join(dir, '.env.example'), 'APP_KEY=\nDB_PATH=data/app.sqlite\n');
  return dir;
}

test('.env secrets: whole value, without base64:, and a 16-character slice', () => {
  const env = envSecrets(project());
  const core = appKey.slice('base64:'.length);
  for (const text of [`key is ${appKey}`, `key is ${core}`, `part ${core.slice(8, 24)} here`]) {
    const r = redact(text, { envValues: env });
    assert.ok(r.removed > 0, text);
    assert.ok(!r.text.includes(core.slice(8, 24)), r.text);
  }
});

test('.env non-secrets stay usable (block patterns need them)', () => {
  const env = envSecrets(project());
  assert.ok(!env.includes('data/app.sqlite'));
  assert.ok(!env.includes('3000'));
  assert.ok(env.includes('abc123def456ghi789'));
  const r = redact('never rm data/app.sqlite; PORT=3000', { envValues: env });
  assert.equal(r.removed, 0);
});

test('shapes: a pasted token, URL credentials, bearer, provider keys, JWT, PEM', () => {
  const cases = [
    `STAGING_TOKEN="${token}"`,
    `the staging token is ${token}`,
    'postgres://app' + ':' + 's3cretPassw0rd@db.internal:5432/app',
    'Authorization: Bear' + 'er abcdefghijklmnop1234567890',
    'sk' + '-ant-api03-' + 'A1b2C3d4E5f6G7h8I9j0K1l2',
    'ghp_' + 'a'.repeat(10) + '1234567890ABCDEFGHIJ',
    'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    '-----BEGIN RSA PRIV' + 'ATE KEY-----\nMIIEow\n-----END RSA PRIV' + 'ATE KEY-----',
    'password: hunter22hunter',
  ];
  for (const c of cases) {
    const r = redact(c);
    assert.ok(r.removed > 0, `not caught: ${c}`);
  }
  assert.ok(!redact(`the staging token is ${token}`).text.includes(token.slice(10, 26)));
});

test('ordinary text is left alone', () => {
  const clean = [
    'Run npm run db:fresh -- --force only on a throwaway copy.',
    'Rule for ui/src/components/footer/StatusFooter.js and server/api/checks.js',
    'Decided 2026-12-04 by Rasa; recorded 2026-12-05T15:12:09Z; id 20261205-a3f9c1',
    'commit 4f2a9c1 moved ui/src/util/dates.js to ui/src/lib/time.js',
    'test_get_api_checks_returns_empty_list_for_unknown_slug',
    'auth: required for every endpoint; token: see the team vault',
    'Use `process.env.API_KEY` from the environment',
    'https://github.com/acme/shop-api/blob/main/README.md',
    'DEFAULT_PAGE_SIZE = 20, PAGE_LIMIT = 7',
    '{"key": "abcdef0123456789"}',
    'store: /private/var/folders/h8/1lf9mj4144q5w8pv4ns_m_j40000gn/T/tmp.x/projects',
  ];
  for (const c of clean) assert.equal(redact(c).removed, 0, `false positive: ${c} -> ${redact(c).text}`);
});

test('looksRandom', () => {
  assert.ok(looksRandom(crypto.randomBytes(20).toString('hex')));
  assert.ok(looksRandom(crypto.randomBytes(24).toString('base64url')));
  assert.ok(!looksRandom('averyveryverylongidentifiername'));
  assert.ok(!looksRandom('ui/src/components/footer/StatusFooter'));
});

test('parseEnv handles export, quotes and comments', () => {
  assert.deepEqual(parseEnv('export A="x y"\nB=z # note\n# c\nC=\'q\''), [
    { key: 'A', value: 'x y' }, { key: 'B', value: 'z' }, { key: 'C', value: 'q' },
  ]);
});
