// Team notes: every repo a team's team.json lists is related (a UI and its API, the servers they run
// on). A note recorded in one comes up, for Claude, in the others when the work touches its topic:
// in the prompt, a file read or edited, or a command. Once per session, and never elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { project, session, ctxOf, git } from './flow.mjs';
import { tmpdir } from './helpers.mjs';
import { noteMatches, noteTopics } from '../../solution/lib/rules.js';

function teamRepo(repos) {
  const bare = path.join(tmpdir(), 'team.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const work = tmpdir();
  execFileSync('git', ['clone', '-q', bare, work]);
  fs.writeFileSync(path.join(work, 'team.json'), JSON.stringify({ version: 1, repos }, null, 2));
  execFileSync('git', ['add', 'team.json'], { cwd: work });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-qm', 'team'], { cwd: work });
  execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: work });
  return bare;
}
function at(origin) { const root = project(); git(root, 'remote', 'add', 'origin', origin); return root; }
const note = (s, text, about, why = 'none') => s.nsit('remember', '--kind', 'note', '--text', text, '--who', 'me', '--why', why, '--about', about);

test('notes: a fact said in the API reaches Claude in the UI when the work touches it, and only then', () => {
  const team = teamRepo({ api: { match: ['example.invalid/acme/api'] }, web: { match: ['example.invalid/acme/web'] }, ops: { match: ['example.invalid/acme/ops'] } });
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: team };
  const api = session(at('https://example.invalid/acme/api.git'), tmpdir(), env);
  assert.equal(api.nsit('team', 'connect').status, 0);
  const r = note(api, 'User sessions are short now (15 minutes): expect quick logouts, and the UI should warn before it logs someone out', 'login, logout, user session, auth', 'security review asked for it');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /comes up, for Claude, in every repo/);

  const webRoot = at('git@example.invalid:acme/web.git');
  const web = session(webRoot, tmpdir(), env);
  assert.match(ctxOf(web.start()) || '', /lists this project/);
  // Unrelated work: nothing.
  assert.doesNotMatch(ctxOf(web.prompt('Make the song list sortable by artist.')) || '', /quick logouts/);
  assert.doesNotMatch(ctxOf(web.pre('Edit', { file_path: path.join(webRoot, 'src/pages/Songs.vue'), old_string: 'a', new_string: 'b' })) || '', /quick logouts/);
  // A prompt about it: told, with where it came from, who and why, as an instruction to Claude.
  const c = ctxOf(web.prompt('Add a "remember me" checkbox to the login page.')) || '';
  assert.match(c, /from api: "User sessions are short now/);
  assert.match(c, /security review asked for it/);
  assert.match(c, /Let it shape what you build here/);
  // Once per session.
  assert.doesNotMatch(ctxOf(web.pre('Edit', { file_path: path.join(webRoot, 'src/pages/auth/LoginForm.vue'), old_string: 'a', new_string: 'b' })) || '', /quick logouts/);
  // A fresh session where only a file touches it: the path brings it up (auth/, LoginForm).
  const web2 = session(webRoot, tmpdir(), env);
  web2.prompt('Tidy up the form spacing.');
  assert.match(ctxOf(web2.pre('Read', { file_path: path.join(webRoot, 'src/pages/auth/LoginForm.vue') })) || '', /quick logouts/);
  // It is listed where it applies.
  assert.match(web2.nsit('list').stdout, /note .*about: login, logout, user session, auth; from api/);
});

test('notes: a DevOps fact reaches the back end through a command or a config file', () => {
  const team = teamRepo({ api: { match: ['example.invalid/acme/api'] }, ops: { match: ['example.invalid/acme/ops'] } });
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: team };
  const ops = session(at('https://example.invalid/acme/ops.git'), tmpdir(), env);
  assert.equal(ops.nsit('team', 'connect').status, 0);
  assert.equal(note(ops, 'The testing server has 1 GB of RAM: Horizon supervisors there must stay within it', 'horizon, queue workers, supervisor', 'it is the smallest droplet').status, 0);

  const apiRoot = at('https://example.invalid/acme/api.git');
  const api = session(apiRoot, tmpdir(), env);
  api.prompt('Bump the default number of processes so jobs finish faster.');
  assert.match(ctxOf(api.pre('Edit', { file_path: path.join(apiRoot, 'config/horizon.php'), old_string: 'a', new_string: 'b' })) || '', /1 GB of RAM/);
  const api2 = session(apiRoot, tmpdir(), env);
  api2.prompt('Check the jobs are processing.');
  assert.match(ctxOf(api2.pre('Bash', { command: 'php artisan horizon:status' })) || '', /1 GB of RAM/);
});

test('notes: an unlisted project never sees them; recording needs team mode and the yes; topics must be specific', () => {
  const team = teamRepo({ api: { match: ['example.invalid/acme/api'] } });
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: team };
  const api = session(at('https://example.invalid/acme/api.git'), tmpdir(), env);
  // No yes yet: refused, with the way to share.
  assert.match(note(api, 'Sessions are short', 'login').stderr, /nsit team connect/);
  assert.equal(api.nsit('team', 'connect').status, 0);
  assert.match(note(api, 'Sessions are short', 'user, server, test page').stderr, /everyday words/);
  assert.equal(note(api, 'Sessions are short', 'login, logout').status, 0);
  const other = session(at('https://example.invalid/someone/blog.git'), tmpdir(), env);
  assert.doesNotMatch(ctxOf(other.prompt('Fix the login page.')) || '', /Sessions are short/);
  assert.match(note(other, 'x', 'login').stderr, /isn't in one/);
  // Solo: refused.
  const solo = session(project(), tmpdir());
  assert.match(note(solo, 'x', 'login').stderr, /isn't in one/);
});

test('notes: topic matching', () => {
  assert.deepEqual(noteTopics('user, login, test page, Horizon'), ['login', 'Horizon']);
  assert.deepEqual(noteTopics('horizon, memory, queue workers, web UI'), ['horizon', 'queue workers']);
  assert.ok(noteMatches('resources/js/pages/auth/LoginForm.vue', 'login'));
  assert.ok(noteMatches('config/horizon.php', 'horizon, queue workers'));
  assert.ok(noteMatches('Scale the queue workers up', 'horizon, queue workers'));
  assert.ok(!noteMatches('Scale the queue up', 'horizon, queue workers'));
  assert.ok(!noteMatches('src/pages/Songs.vue', 'login, logout, user session'));
  assert.ok(!noteMatches('Add a user to the seed data', 'login, logout, user session'));
});

test('notes: a busy topic brings up the newest three, and says how many more there are', () => {
  const team = teamRepo({ api: { match: ['example.invalid/acme/api'] }, web: { match: ['example.invalid/acme/web'] } });
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: team };
  const api = session(at('https://example.invalid/acme/api.git'), tmpdir(), env);
  assert.equal(api.nsit('team', 'connect').status, 0);
  for (let i = 1; i <= 6; i++) assert.equal(note(api, `Login fact number ${i}`, 'login').status, 0);
  const web = session(at('https://example.invalid/acme/web.git'), tmpdir(), env);
  const c = ctxOf(web.prompt('Fix the login page.')) || '';
  assert.equal((c.match(/Login fact number/g) || []).length, 3);
  assert.match(c, /Login fact number 6/);
  assert.match(c, /3 older note\(s\) on the same topic/);
});
