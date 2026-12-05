import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { identify, normaliseRemote } from '../../solution/lib/project.js';
import { tmpdir, gitRepo } from './helpers.mjs';

test('two copies with the same root commit get different keys', () => {
  const a = tmpdir(), b = tmpdir();
  gitRepo(a); gitRepo(b);
  const ia = identify(a), ib = identify(b);
  assert.equal(ia.rootCommit, ib.rootCommit, 'same content and date give the same root commit');
  assert.notEqual(ia.key, ib.key);
});

test('a subfolder and a worktree share the key of their repo', () => {
  const a = tmpdir();
  gitRepo(a);
  fs.mkdirSync(path.join(a, 'sub'));
  const wt = path.join(tmpdir(), 'wt');
  execFileSync('git', ['worktree', 'add', '-q', wt], { cwd: a, stdio: 'ignore' });
  assert.equal(identify(path.join(a, 'sub')).key, identify(a).key);
  assert.equal(identify(wt).key, identify(a).key);
  assert.equal(identify(path.join(a, 'sub')).root, a);
});

test('a folder without git has a key of its own', () => {
  const d = tmpdir();
  const i = identify(d);
  assert.equal(i.git, false);
  assert.equal(i.root, d);
  assert.match(i.key, /^[0-9a-f]{16}$/);
});

test('remote URLs normalise to host/owner/name', () => {
  assert.equal(normaliseRemote('git@github.com:Acme/Shop-API.git'), 'github.com/acme/shop-api');
  assert.equal(normaliseRemote('https://user' + ':' + 'pw@github.com/acme/shop-api.git/'), 'github.com/acme/shop-api');
  assert.equal(normaliseRemote('ssh://git@gitlab.example.com:2222/team/app.git'), 'gitlab.example.com/team/app');
});
