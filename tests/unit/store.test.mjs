import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Store, SecretError, writeEnvFile } from '../../solution/lib/store.js';
import { tmpdir } from './helpers.mjs';

function store(envValues = []) {
  const data = tmpdir();
  return new Store({ data, project: { key: 'abcdef0123456789', root: '/x', git: true }, envValues });
}

test('write, read, list, end', () => {
  const s = store();
  const { meta } = s.write({ kind: 'hold', decided_by: ['Rasa'], said_at: '2026-12-04' }, 'Leave the footer alone.');
  assert.match(meta.id, /^\d{8}-[0-9a-f]{6}$/);
  assert.equal(s.read(meta.id).body, 'Leave the footer alone.');
  assert.equal(s.list().length, 1);
  s.end(meta.id, { by: 'plugin', why: 'branch merged' });
  assert.equal(s.list().length, 0);
  assert.equal(s.list({ status: null })[0].meta.ended_why, 'branch merged');
});

test('secrets are redacted in body and fields, and a file never holds one', () => {
  const key = 'base64:' + crypto.randomBytes(32).toString('base64');
  const s = store([key, key.slice(7)]);
  const tok = 'tok_' + crypto.randomBytes(20).toString('hex');
  const { meta } = s.write({ kind: 'decision', note: `use ${tok}` }, `APP_KEY=${key} and ${tok}`);
  const raw = fs.readFileSync(path.join(s.memDir, meta.id + '.md'), 'utf8');
  assert.ok(!raw.includes(key.slice(15, 31)));
  assert.ok(!raw.includes(tok.slice(4, 20)));
  assert.match(raw, /\[removed\]/);
});

test('session scratch and state go through the filter too', () => {
  const tok = 'ghp_' + 'Z'.repeat(6) + crypto.randomBytes(12).toString('hex');
  const s = store();
  s.setSession('sess-1', { lastCommand: `curl -H "Authorization: Bearer ${tok}" x` });
  s.setState('flags', { shown: [tok] });
  const all = fs.readdirSync(s.dir, { recursive: true }).map((f) => path.join(s.dir, f)).filter((f) => fs.statSync(f).isFile());
  for (const f of all) assert.ok(!fs.readFileSync(f, 'utf8').includes(tok.slice(4, 20)), f);
  assert.ok(s.getSession('sess-1').lastCommand.includes('[removed]'));
});

test('memories from a newer format are skipped and not rewritten', () => {
  const s = store();
  fs.mkdirSync(s.memDir, { recursive: true });
  fs.writeFileSync(path.join(s.memDir, '20261205-aaaaaa.md'), '---\nformat: 2\nid: "20261205-aaaaaa"\nstatus: "active"\n---\nfuture\n');
  assert.equal(s.list().length, 0);
  assert.throws(() => s.update('20261205-aaaaaa', { status: 'ended' }));
});

test('ids are validated, so a crafted id cannot escape the folder', () => {
  const s = store();
  assert.throws(() => s.read('../../etc/passwd') ?? (() => { throw new Error(); })());
  assert.throws(() => s.memoryFile('../x'));
});

test('a stale lock is taken over', () => {
  const s = store();
  fs.mkdirSync(path.join(s.dir, '.lock'), { recursive: true });
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(s.dir, '.lock'), old, old);
  assert.ok(s.write({ kind: 'hold' }, 'x').meta.id);
});

test('the env file gets exports once, quoted', () => {
  const f = path.join(tmpdir(), 'env');
  writeEnvFile(f, { NSIT_DATA: "/a b/it's", NSIT_SESSION: 's1' });
  writeEnvFile(f, { NSIT_DATA: "/a b/it's", NSIT_SESSION: 's1' });
  assert.equal(fs.readFileSync(f, 'utf8'), "export NSIT_DATA='/a b/it'\\''s'\nexport NSIT_SESSION='s1'\n");
});

test('SecretError is raised when redaction cannot clean the text', () => {
  const s = store();
  assert.throws(() => s.safeWrite(path.join(s.dir, 'x'), 's' + 'k-' + 'A1b2C3d4E5f6G7h8I9j0K1l2'), SecretError);
});
