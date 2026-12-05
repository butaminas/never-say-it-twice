// Regressions from the second review, the Mediums: tasks, moments, task triggers, hold notes, nsit end.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, ctxOf } from './flow.mjs';
import { bashWrites } from '../../solution/lib/rules.js';

const ok = (r) => assert.equal(r.status, 0, r.stderr);

test('R2-M3: task rules match questions and other wordings, not one shared stem', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on every release gets a changelog check.');
  ok(s.nsit('remember', '--kind', 'task', '--text', 'Check the changelog before a release', '--who', 'me', '--why', 'we shipped without notes', '--task', 'cutting a release', '--also', 'ship, publish a version, tag a version'));
  for (const p of ['Can you cut release v1.2.0?', 'Ship v1.2.0.', 'Time to publish a new version.']) assert.match(ctxOf(s.prompt(p)), /rule for cutting a release/, p);
  for (const p of ['Fix the cutting-off of long titles in the footer.', 'The released build is slow, profile it.']) assert.doesNotMatch(ctxOf(s.prompt(p)), /rule for cutting a release/, p);
  assert.notEqual(s.nsit('remember', '--kind', 'task', '--text', 'x', '--who', 'me', '--why', 'y', '--task', 'a the').status, 0);
  ok(s.nsit('remember', '--kind', 'task', '--text', 'Hotfixes get a changelog line', '--who', 'me', '--why', 'y', '--task', 'hotfix'));
  assert.match(ctxOf(s.prompt('Make a hot fix for the login bug.')), /rule for hotfix/);
});

test('R2-M4: moment rules need a real program, every step of the precondition, && only, and no edit since', () => {
  const root = project();
  const s = session(root);
  s.prompt('Always lint and test before committing.');
  assert.notEqual(s.nsit('remember', '--kind', 'moment', '--text', 'Lint first', '--who', 'me', '--why', 'y', '--before', 'any commit', '--run', 'npm test').status, 0);
  ok(s.nsit('remember', '--kind', 'moment', '--text', 'Lint and test before every commit', '--who', 'me', '--why', 'CI is slow to tell us', '--before', 'git commit', '--run', 'npm run build:ui && npm test'));
  s.prompt('Commit it.');
  s.post('Bash', { command: 'npm run build:ui' });
  assert.ok(denied(s.pre('Bash', { command: 'git commit -m x' })), 'only half the precondition ran');
  s.post('Bash', { command: 'npm test' });
  assert.equal(s.pre('Bash', { command: 'git commit -m x' }), null, 'both ran');
  s.post('Edit', { file_path: path.join(root, 'server/app.js') });
  s.prompt('Commit again.');
  assert.ok(denied(s.pre('Bash', { command: 'git commit -m y' })), 'an edit since');
  s.prompt('And again.');
  assert.ok(denied(s.pre('Bash', { command: 'npm run build:ui && npm test; git commit -m z' })), '; is not &&');
  assert.equal(s.pre('Bash', { command: 'npm run -s build:ui && npm test && git commit -m z' }), null);
  assert.equal(s.pre('Bash', { command: 'git commit --dry-run' }), null);
});

test('R2-M5: listing tags is not cutting a release', () => {
  const root = project();
  const s = session(root);
  s.prompt('Releases need a changelog check.');
  ok(s.nsit('remember', '--kind', 'task', '--text', 'Check the changelog before a release', '--who', 'me', '--why', 'y', '--task', 'cutting a release', '--trigger', 'git tag'));
  const s2 = session(root, s.data);
  s2.prompt('Look around.');
  for (const c of ['git tag', 'git tag -l', 'git tag --list "v*"', 'git tag -d v0.9', 'git tag --contains HEAD']) assert.equal(s2.pre('Bash', { command: c }), null, c);
  assert.ok(denied(s2.pre('Bash', { command: 'git tag v1.2.0' })));
});

test('R2-M6: ending a rule is not approved silently', () => {
  const root = project();
  const s = session(root);
  s.prompt('Hands off docs.');
  const r = s.nsit('remember', '--kind', 'hold', '--text', 'Leave docs alone', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'docs/**');
  ok(r);
  const id = r.stdout.match(/\d{8}-[0-9a-f]{6}/)[0];
  s.prompt('Fix the typo in docs/api.md.');
  assert.equal(s.pre('Bash', { command: `nsit end ${id} --why 'needed to fix the typo'` })?.hookSpecificOutput?.permissionDecision, undefined);
  assert.equal(s.pre('Bash', { command: 'nsit list' })?.hookSpecificOutput?.permissionDecision, 'allow');
});

test('R2-M8: hold notes only on words that name the held path', () => {
  const root = project();
  const s = session(root);
  s.prompt('Hands off the footer and package.json.');
  ok(s.nsit('remember', '--kind', 'hold', '--text', 'Leave the footer', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'ui/src/components/footer/**'));
  ok(s.nsit('remember', '--kind', 'hold', '--text', 'Leave package.json', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'package.json'));
  for (const p of ['Add a new component for the page header.', 'Rename the Button component props.', 'Parse the JSON response in server/api/checks.js.']) assert.doesNotMatch(ctxOf(s.prompt(p)), /on hold/, p);
  assert.match(ctxOf(s.prompt('Change the footer text.')), /footer.* is on hold/);
  assert.match(ctxOf(s.prompt('Add a script to package.json.')), /package\.json is on hold/);
});
