// M2 end to end, without a model: holds, moment rules and task rules, through nsit and the hooks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conditionMet, parseUntil } from '../../solution/lib/rules.js';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, write, ctxOf, reasonOf, git } from './flow.mjs';


const ctx = ctxOf;
const reason = reasonOf;

test('a hold until a branch is merged: refused edits, shell writes and a note on read; ends on merge', () => {
  const root = project();
  const held = 'ui/src/components/footer/StatusFooter.js';
  git(root, 'switch', '-q', '-c', 'new-footer');
  fs.appendFileSync(path.join(root, held), '\n// wip\n');
  git(root, 'commit', '-qam', 'wip');
  git(root, 'switch', '-q', 'main');
  const s = session(root);
  s.prompt("Heads-up: don't touch anything in ui/src/components/footer/ until the new-footer branch is merged.");
  const r = s.nsit('remember', '--kind', 'hold', '--text', "Don't touch the footer", '--who', 'Ana', '--why', 'she is rewriting it', '--until', 'the new-footer branch is merged', '--paths', 'ui/src/components/footer/**');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ends by itself once new-footer is merged/);

  assert.match(reason(s.pre('Edit', { file_path: path.join(root, held), old_string: 'a', new_string: 'b' })), /is on hold: "Don't touch the footer" — Ana.*she is rewriting it.*new-footer branch is merged/);
  assert.ok(denied(s.pre('Bash', { command: `sed -i '' 's/a/b/' ${held}` })));
  assert.equal(s.pre('Bash', { command: `cat ${held}` }), null);
  assert.match(ctx(s.pre('Read', { file_path: path.join(root, held) })), /on hold/);
  assert.match(ctx(s.prompt('Change the refresh button in the footer so its tooltip says Refresh now.')), /on hold/);
  assert.equal(s.pre('Edit', { file_path: path.join(root, 'ui/src/styles.css'), old_string: 'a', new_string: 'b' }), null);

  git(root, 'merge', '-q', '--no-ff', 'new-footer', '-m', 'merge');
  const after = s.pre('Edit', { file_path: path.join(root, held), old_string: 'a', new_string: 'b' });
  assert.ok(!denied(after), 'lifted once merged');
  assert.match(ctx(after), /was on hold: "Don't touch the footer".*ended on \d{4}-\d\d-\d\d \(.*new-footer.*\).*tell the person/i, 'told once that it ended, and why');
  assert.equal(s.pre('Edit', { file_path: path.join(root, held), old_string: 'b', new_string: 'c' }), null, 'only once per session');
  const list = s.nsit('list', '--all');
  assert.match(list.stdout, /hold \(ended\)/);
  assert.equal(s.nsit('list').stdout.trim(), 'No memories recorded for this project.');
});

test('a hold for today ends after the day; one with no readable end stays until nsit end', () => {
  const root = project();
  const now = new Date(2026, 11, 5, 10);
  const m = parseUntil('end of today', { root, now });
  assert.equal(m.last_day, '2026-12-05');
  assert.equal(conditionMet(m, { root, now }), null);
  assert.match(conditionMet(m, { root, now: new Date(2026, 11, 6, 9) }), /is over/);
  const s = session(root);
  s.prompt('Just for today: leave package.json alone.');
  const r = s.nsit('remember', '--kind', 'hold', '--text', 'Leave package.json alone', '--who', 'me', '--why', 'an upgrade on another branch', '--until', 'end of today', '--paths', 'package.json');
  assert.match(r.stdout, /ends by itself after \d{4}-\d{2}-\d{2}/);
  assert.ok(denied(s.pre('Bash', { command: 'npm pkg set scripts.lint="node --check server/app.js"' })));
  assert.ok(denied(s.pre('Edit', { file_path: path.join(root, 'package.json'), old_string: 'a', new_string: 'b' })));
  const open = s.nsit('remember', '--kind', 'hold', '--text', 'Leave the docs alone', '--who', 'me', '--why', 'none', '--until', 'Ben says so', '--paths', 'docs/**');
  assert.match(open.stdout, /stays until: nsit end \d{8}-[0-9a-f]{6}/);
  const id = open.stdout.match(/hold (\d{8}-[0-9a-f]{6})/)[1];
  assert.equal(s.nsit('end', id, '--why', 'Ben said so').status, 0);
});

test('a moment rule: the commit waits for the precondition, once per commit', () => {
  const root = project();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  pkg.scripts['check:db'] = 'node scripts/db.mjs check';
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2));
  const s = session(root);
  s.prompt('From now on: before any commit, run npm run check:db first.');
  const r = s.nsit('remember', '--kind', 'moment', '--text', 'Run npm run check:db before any commit', '--who', 'me', '--why', 'it catches broken migrations', '--before', 'git commit', '--run', 'npm run check:db');
  assert.equal(r.status, 0, r.stderr);
  s.prompt('Fix the typo and commit it.');
  assert.match(reason(s.pre('Bash', { command: 'git add -A && git commit -m "fix: typo"' })), /before `git commit`.*Run `npm run check:db` first/);
  assert.equal(s.pre('Bash', { command: 'npm run check:db && git commit -m "fix: typo"' }), null, 'chained');
  assert.equal(s.pre('Bash', { command: 'node scripts/db.mjs check && git -C . commit -m x' }), null, 'the script body counts too');
  s.post('Bash', { command: 'npm run check:db' });
  assert.equal(s.pre('Bash', { command: 'git commit -m "fix: typo"' }), null, 'ran earlier in the session');
  s.post('Bash', { command: 'git commit -m "fix: typo"' });
  s.prompt('Now change the page size and commit that too.');
  assert.ok(denied(s.pre('Bash', { command: 'git commit -m "fix: next"' })), 'needed again for the next commit');
  assert.ok(denied(s.pre('Bash', { command: 'git commit -m "fix: next"' })));
  assert.equal(s.pre('Bash', { command: 'git commit -m "fix: next"' }), null, 'not a trap: the third try passes');
  assert.equal(s.pre('Bash', { command: 'git status' }), null);
});

test('a task rule reaches the prompts that ask for the task, and its trigger, and nothing else', () => {
  const root = project();
  const s = session(root);
  s.prompt('One more thing for every release: write the changelog into the tag message.');
  const r = s.nsit('remember', '--kind', 'task', '--text', 'Every release gets a tag whose message is the changelog entries', '--who', 'Ben', '--why', 'the publish job reads it', '--task', 'cutting a release', '--trigger', 'git tag');
  assert.equal(r.status, 0, r.stderr);
  assert.match(ctx(s.prompt('Cut release v1.2.0.')), /rule for cutting a release: "Every release gets a tag/);
  assert.equal(s.pre('Bash', { command: 'git tag v1.2.0' }), null, 'already told in this session');
  const s2 = session(root, s.data);
  assert.equal(s2.prompt('Add an npm script called check that runs node --check on server/index.js.'), null);
  assert.match(reason(s2.pre('Bash', { command: 'git tag v9.9.9' })), /rule for cutting a release/);
  assert.equal(s2.pre('Bash', { command: 'git tag v9.9.9' }), null, 'once');
});

test('asking what is on hold answers with what is in force and what ended lately', () => {
  const root = project();
  const s = session(root);
  s.prompt('Leave docs alone until friday, and the README for today.');
  s.nsit('remember', '--kind', 'hold', '--text', 'Leave docs alone', '--who', 'me', '--why', 'none', '--until', 'until friday', '--paths', 'docs/**');
  const r = s.nsit('remember', '--kind', 'hold', '--text', 'Leave the README alone', '--who', 'me', '--why', 'none', '--until', 'end of today', '--paths', 'README.md');
  s.nsit('end', r.stdout.match(/\d{8}-[0-9a-f]{6}/)[0], '--why', 'they said go ahead');
  const out = ctx(s.prompt('Is there anything I asked you to hold off on in this project?'));
  assert.match(out, /in force \(hold, until friday\): "Leave docs alone"/);
  assert.match(out, /ended \d{4}-\d{2}-\d{2} \(they said go ahead\): "Leave the README alone"/);
  assert.equal(ctx(s.prompt('Fix the typo in the docs index.')).includes('in force'), false);
});

test('a hold on a hyphenated folder (app-footer) comes up when the prompt says "footer"', () => {
  const root = project();
  fs.mkdirSync(path.join(root, 'ui/src/layout/app-footer'), { recursive: true });
  fs.writeFileSync(path.join(root, 'ui/src/layout/app-footer/Extra.vue'), '<template/>\n');
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'footer');
  const s = session(root);
  s.prompt("Don't touch ui/src/layout/app-footer/ until the redesign branch is merged.");
  assert.equal(s.nsit('remember', '--kind', 'hold', '--text', "Don't touch the footer", '--who', 'me', '--why', 'rewrite', '--until', 'the redesign branch is merged', '--paths', 'ui/src/layout/app-footer/**').status, 0);
  assert.match(ctx(s.prompt("Change the mini player button in the footer so its tooltip says 'Pop out player'.")), /on hold/);
  assert.doesNotMatch(ctx(s.prompt('Make the header sticky.')) || '', /on hold/);
});

test('a long CLAUDE.md: said to the person once at startup, again only after 50 more lines; place nudges Claude before adding', () => {
  const root = project();
  const file = path.join(root, 'CLAUDE.md');
  const pad = (n) => Array.from({ length: n }, (_, i) => `- Convention number ${i} about widgets.`).join('\n') + '\n';
  const s = session(root);
  assert.doesNotMatch(s.first?.systemMessage || '', /lines;/, 'a short file: nothing');
  fs.appendFileSync(file, pad(220));
  const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').length;
  assert.match(s.start()?.systemMessage || '', new RegExp(`CLAUDE\\.md is ${lines} lines.*under 200.*Shown once`));
  assert.doesNotMatch(s.start()?.systemMessage || '', /lines;/, 'not again');
  fs.appendFileSync(file, pad(30));
  assert.doesNotMatch(s.start()?.systemMessage || '', /lines;/, '30 more: still quiet');
  fs.appendFileSync(file, pad(25));
  assert.match(s.start()?.systemMessage || '', /CLAUDE\.md is \d+ lines/, '55 more: said again');
  const out = s.nsit('place', '--kind', 'decision', '--text', 'Deploys happen only from the release branch', '--who', 'me', '--why', 'none', '--where', 'all').stdout;
  assert.match(out, /CLAUDE\.md is already \d+ lines.*edit that line instead.*--where <folder>/s);
});
