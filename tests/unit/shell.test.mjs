import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { splitCommands, words, simple, commands, scriptName, expand, normalise } from '../../solution/lib/shell.js';
import { tmpdir } from './helpers.mjs';

test('split and words', () => {
  assert.deepEqual(splitCommands('a && b || c; d | e').map((x) => x.text), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(splitCommands('echo "a && b"; x').map((x) => x.text), ['echo "a && b"', 'x']);
  assert.deepEqual(words(`git commit -m "fix: it's done" 'x y'`), ['git', 'commit', '-m', "fix: it's done", 'x y']);
});

test('assignments and wrappers are stripped', () => {
  assert.deepEqual(simple('APP_ENV=test FOO=1 node --test a.js').argv, ['node', '--test', 'a.js']);
  assert.equal(simple('APP_ENV=test node x').env.APP_ENV, 'test');
  assert.deepEqual(simple('sudo -E rm -rf data').argv, ['rm', '-rf', 'data']);
});

test('sh -c is looked into', () => {
  assert.deepEqual(commands(`bash -c 'rm data/app.sqlite && echo ok'`).map((c) => c.argv[0]), ['rm', 'echo']);
});

test('package-manager scripts', () => {
  assert.equal(scriptName(['npm', 'run', 'db:fresh', '--', '--force']), 'db:fresh');
  assert.equal(scriptName(['npm', '--silent', 'run', 'build']), 'build');
  assert.equal(scriptName(['npm', 'test']), 'test');
  assert.equal(scriptName(['npm', 't']), 'test');
  assert.equal(scriptName(['yarn', 'lint']), 'lint');
  assert.equal(scriptName(['pnpm', 'install']), null);
  assert.equal(scriptName(['npm', 'install']), null);
  assert.equal(scriptName(['node', 'x.js']), null);
});

test('scripts expand to their bodies', () => {
  const d = tmpdir();
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ scripts: { reset: 'npm run wipe', wipe: 'node scripts/db.mjs wipe' } }));
  const ex = expand('npm run reset', d);
  assert.ok(ex.some((c) => c.argv.join(' ') === 'node scripts/db.mjs wipe' && c.viaScript === 'wipe'));
});

test('normalise drops assignments and extra spaces', () => {
  assert.equal(normalise('APP_ENV=test   node   --test  a.js'), 'node --test a.js');
});
