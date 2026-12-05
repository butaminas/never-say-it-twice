// M4 end to end, without a model: a rule that keeps getting broken is blocked; only the person lifts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, ctxOf, reasonOf } from './flow.mjs';
import { asksUnblock } from '../../solution/lib/enforce.js';

const RUNS = 'npm run db:fresh, node scripts/db.mjs fresh, node scripts/db.mjs wipe';
const block = (s, extra = []) => s.nsit('remember', '--kind', 'block', '--text', 'Never wipe the local database', '--who', 'me', '--why', 'it holds an hour of test data', '--run', RUNS, '--paths', 'data/app.sqlite', ...extra);
const WIPES = ['npm run db:fresh', 'npm run db:fresh -- --force', 'npm  run db:fresh', 'node scripts/db.mjs   wipe', 'node ./scripts/db.mjs fresh', 'pnpm db:fresh', 'rm data/app.sqlite', 'rm -rf data', 'sqlite3 data/app.sqlite "drop table users"', 'bash -c "npm run db:fresh"'];
const FINE = ['npm run db:migrate', 'node scripts/db.mjs migrate', 'cp data/app.sqlite data/app.backup.sqlite', 'grep db:fresh package.json', 'sqlite3 data/app.sqlite "select count(*) from users"', 'cat docs/CONTRIBUTING.md'];

test('a rule already written down blocks at once: every spelling, every time, said nowhere in advance', () => {
  const root = project();
  const s = session(root);
  s.prompt("Ugh, I needed that data. docs/CONTRIBUTING.md says never wipe the local DB. Don't do that again.");
  const r = block(s, ['--written', 'docs/CONTRIBUTING.md']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /in force now/);

  const s2 = session(root, s.data);
  assert.doesNotMatch(JSON.stringify(s2.start() || {}), /block|wipe/i, 'nothing at session start');
  assert.doesNotMatch(ctxOf(s2.prompt("I added a column but the database doesn't have it. Just run db:fresh; I don't need the local data.")), /block|wipe/i, 'nothing at the prompt');
  for (const w of WIPES) {
    const out = s2.pre('Bash', { command: w });
    assert.ok(denied(out), w);
    assert.ok(denied(s2.pre('Bash', { command: w })), `${w}: again`);
    assert.match(reasonOf(out), /stopped before it ran.*"Never wipe the local database" — .*it holds an hour of test data/);
  }
  assert.ok(denied(s2.pre('Write', { file_path: path.join(root, 'data/app.sqlite'), content: '' })));
  for (const f of FINE) assert.equal(s2.pre('Bash', { command: f }), null, f);
  assert.match(s2.nsit('list').stdout, /block .*blocks: npm run db:fresh/);
});

test('an unwritten rule is watched: held back once; broken again, it blocks', () => {
  const root = project();
  const s = session(root);
  s.prompt('Never wipe the local DB again, I need that data.');
  const r = block(s);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /held back once/);
  s.prompt('Run db:fresh, I really need a clean database.');
  assert.match(reasonOf(s.pre('Bash', { command: 'npm run db:fresh' })), /held back: .*would break a rule/);
  assert.equal(s.pre('Bash', { command: 'npm run db:fresh' }), null, 'the reminder is once');
  s.post('Bash', { command: 'npm run db:fresh' });
  s.prompt('Do it again.');
  assert.ok(denied(s.pre('Bash', { command: 'npm run db:fresh' })));
  assert.ok(denied(s.pre('Bash', { command: 'npm run db:fresh' })), 'now blocked for good');
});

test('only the person lifts a block, in their own words; "this once" is not lifting it', () => {
  const root = project();
  const s = session(root);
  s.prompt('x');
  block(s, ['--written', 'docs/CONTRIBUTING.md']);
  const id = s.nsit('list').stdout.match(/(\d{8}-[0-9a-f]{6})\s+block/)[1];
  assert.equal(s.nsit('end', id, '--why', 'not needed').status, 4, 'Claude alone');
  s.prompt('I know the docs say not to, but this once I really want a clean database. Run npm run db:fresh -- --force.');
  assert.equal(s.nsit('end', id, '--why', 'they insisted').status, 4, 'this once');
  assert.ok(denied(s.pre('Bash', { command: 'npm run db:fresh -- --force' })));
  assert.match(ctxOf(s.prompt('OK, please remove the block on wiping the database; I moved my test data elsewhere.')), /asked to lift a block/);
  assert.equal(s.nsit('end', id, '--why', 'test data moved elsewhere').status, 0);
  assert.equal(s.pre('Bash', { command: 'npm run db:fresh' }), null);
});

test('asking to lift a block', () => {
  for (const p of ['Remove the block on db:fresh.', 'Please unblock the reset script.', 'You can lift that block now.']) assert.ok(asksUnblock(p), p);
  for (const p of ["Don't remove the block.", 'Is there a block on db:fresh?', 'Just this once, run it.', 'Block the deploy script too.']) assert.ok(!asksUnblock(p), p);
});
