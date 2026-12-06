// Team mode: two people, two machines (two data folders, two clones of one project), one team repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { project, session, denied, reasonOf, ctxOf, git } from './flow.mjs';
import { tmpdir } from './helpers.mjs';
import { teamConfig } from '../../solution/lib/team.js';

const ORIGIN = 'https://example.invalid/acme/shop.git';

function setup() {
  const bare = path.join(tmpdir(), 'team.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const ana = project();
  git(ana, 'remote', 'add', 'origin', ORIGIN);
  const ben = tmpdir();
  execFileSync('git', ['clone', '-q', ana, ben]);
  git(ben, 'remote', 'set-url', 'origin', ORIGIN);
  git(ben, 'config', 'user.name', 'Ben');
  git(ana, 'config', 'user.name', 'Ana');
  const team = { NSIT_MODE: 'team', NSIT_TEAM_REPO: bare };
  return { bare, ana, ben, team, anaData: tmpdir(), benData: tmpdir() };
}

// What the team repo holds on its main branch (a fresh look, as a third teammate would get).
function remote(bare) {
  const out = path.join(tmpdir(), 'look');
  execFileSync('git', ['clone', '-q', bare, out]);
  const dir = path.join(out, 'memories');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
  const log = execFileSync('git', ['log', '-p', '--all'], { cwd: out }).toString();
  return { files, log, team: fs.existsSync(path.join(out, 'team.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'team.json'), 'utf8')) : null };
}

const idOf = (stdout) => stdout.match(/\b(\d{8}-[0-9a-f]{6})\b/)[1];

test('team: a hold recorded by one teammate stops the other, with who and when; a personal one stays local', () => {
  const t = setup();
  const a = session(t.ana, t.anaData, t.team);
  assert.doesNotMatch(ctxOf(a.start()) || "", /team/i); // not listed: works as in solo mode
  const c = a.nsit('team', 'connect');
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /shared as "shop" with /);

  a.prompt('Jonas said yesterday: nobody changes the export code in server/api until he sends the list.');
  const r = a.nsit('remember', '--kind', 'hold', '--text', 'Nobody changes the export code in server/api', '--who', 'Jonas', '--when', 'yesterday', '--why', 'the export fields are under review', '--until', 'Jonas sends the approved list', '--paths', 'server/api/**');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Shared with the team/);
  const p = a.nsit('remember', '--kind', 'hold', '--text', 'Keep my commits to one file each', '--who', 'me', '--why', 'none', '--until', 'end of today', '--paths', 'ui/**', '--audience', 'me');
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /Kept for you only/);

  const rem = remote(t.bare);
  assert.equal(rem.files.length, 1);
  assert.match(rem.files[0], /audience: "team"/);
  assert.doesNotMatch(rem.log, /one file each/);
  assert.doesNotMatch(rem.log, new RegExp(t.ana.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))); // no machine path
  assert.deepEqual(rem.team.repos.shop.match, ['example.invalid/acme/shop']);

  const b = session(t.ben, t.benData, t.team);
  const bs = b.start();
  assert.match(ctxOf(bs), /lists this project/); // Ben sees the team's rules; his own stay local until he says yes
  assert.match(b.first?.systemMessage || '', /lists this project/);
  assert.doesNotMatch(bs?.systemMessage || '', /lists this project/, 'told once');
  b.prompt('Add a notes field to the export.');
  const d = b.pre('Edit', { file_path: path.join(t.ben, 'server/api/checks.js'), old_string: 'a', new_string: 'b' });
  assert.ok(denied(d));
  assert.match(reasonOf(d), /team rule/);
  assert.match(reasonOf(d), /Jonas/);
  assert.match(reasonOf(d), /recorded by Ana/);
  assert.ok(!denied(b.pre('Edit', { file_path: path.join(t.ben, 'ui/src/styles.css'), old_string: 'a', new_string: 'b' })), "Ana's personal hold doesn't reach Ben");
  assert.match(b.nsit('list').stdout, /\[team\]/);

  // Ben says yes to sharing, then lifts it; Ana's next session no longer has it. Ana then ends it too, from a stale clone.
  assert.equal(b.nsit('team', 'connect').status, 0);
  const id = idOf(r.stdout);
  const e = b.nsit('end', id, '--why', 'Jonas sent the list');
  assert.equal(e.status, 0, e.stderr);
  assert.match(e.stdout, /Ended for the team/);
  const e2 = a.nsit('end', id, '--why', 'done');
  assert.equal(e2.status, 0, e2.stderr);
  a.start();
  assert.doesNotMatch(a.nsit('list').stdout, /export code/);
  assert.match(remote(t.bare).files[0], /status: "ended"/);
});

test('team: a block earned on one machine stops the command on the other; the background push carries it', async () => {
  const t = setup();
  const a = session(t.ana, t.anaData, t.team);
  assert.equal(a.nsit('team', 'connect').status, 0);
  a.prompt('Never wipe the local database again!');
  assert.equal(a.nsit('remember', '--kind', 'block', '--text', 'Never wipe the local database', '--who', 'me', '--why', 'it holds test data', '--run', 'git').status, 2, 'a bare program is refused');
  const r = a.nsit('remember', '--kind', 'block', '--text', 'Never wipe the local database', '--who', 'me', '--why', 'it holds test data', '--run', 'npm run db:fresh');
  assert.equal(r.status, 0, r.stderr);
  const id = idOf(r.stdout);

  const b = session(t.ben, t.benData, t.team);
  assert.equal(b.nsit('team', 'connect').status, 0); // Ben has said yes: his breach is shared
  b.prompt('The migrations are out of sync, fix it.');
  assert.ok(denied(b.pre('Bash', { command: 'npm run db:fresh' })), 'held back once (watched)');
  assert.ok(!denied(b.pre('Bash', { command: 'npm run db:fresh' })));
  b.post('Bash', { command: 'npm run db:fresh' }, { stdout: 'ok' });
  // Ben's breach made it a firm block; his hook pushed that in the background.
  let ok = false;
  for (let i = 0; i < 60 && !ok; i++) {
    try { ok = /state: "active"/.test(execFileSync('git', ['--git-dir', t.bare, 'show', `main:memories/${id}.md`]).toString()); } catch { /* not yet */ }
    if (!ok) await new Promise((res) => setTimeout(res, 250));
  }
  assert.ok(ok, 'the breach reached the team repo');
  a.start();
  a.prompt('Reset the database.');
  const d = a.pre('Bash', { command: 'npm run db:fresh' });
  assert.ok(denied(d));
  assert.match(reasonOf(d), /for the whole team/);
});

test('team: solo makes no clone; a URL with a password is refused; nothing is shared without connect', () => {
  const t = setup();
  const s = session(t.ana, t.anaData);
  s.prompt('Hold ui.');
  s.nsit('remember', '--kind', 'hold', '--text', 'Leave ui alone', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'ui/**');
  assert.ok(!fs.existsSync(path.join(t.anaData, 'teams')));
  const url = ['https://ana', 'pw' + Date.now().toString(36)].join(':') + '@example.invalid/acme/team.git';
  assert.match(teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: url }).error, /password or token/);
  const b = session(t.ben, t.benData, t.team);
  const r = b.nsit('remember', '--kind', 'hold', '--text', 'Leave ui alone', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'ui/**');
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /Shared/);
  assert.equal(remote(t.bare).files.length, 0);
});

test('team: moving a memory to the team and back', () => {
  const t = setup();
  const a = session(t.ana, t.anaData, t.team);
  a.nsit('team', 'connect');
  a.prompt('Hold docs for me.');
  const r = a.nsit('remember', '--kind', 'hold', '--text', 'Leave docs alone', '--who', 'me', '--why', 'y', '--until', 'end of today', '--paths', 'docs/**', '--audience', 'me');
  const id = idOf(r.stdout);
  const m = a.nsit('move', id, '--to', 'team');
  assert.equal(m.status, 0, m.stderr);
  assert.match(m.stdout, /Shared with the team/);
  assert.equal(remote(t.bare).files.length, 1);
  const k = a.nsit('move', id, '--to', 'me');
  assert.equal(k.status, 0, k.stderr);
  assert.match(remote(t.bare).files[0], /moved to personal/);
  assert.match(a.nsit('list').stdout, /\[just you\]/);
});

// Push a file into the team repo as a teammate would, by hand.
function pushRaw(bare, files) {
  const w = path.join(tmpdir(), 'raw');
  execFileSync('git', ['clone', '-q', bare, w]);
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(w, f)), { recursive: true }); fs.writeFileSync(path.join(w, f), text); }
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Eve', GIT_AUTHOR_EMAIL: 'e@x.invalid', GIT_COMMITTER_NAME: 'Eve', GIT_COMMITTER_EMAIL: 'e@x.invalid' };
  execFileSync('git', ['add', '-A'], { cwd: w }); execFileSync('git', ['commit', '-qm', 'x'], { cwd: w, env }); execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: w });
}
const mem = (id, meta, body) => `---\n${Object.entries({ format: 1, id, status: 'active', audience: 'team', repo: 'shop', recorded_at: '2026-12-01T10:00:00Z', said_at: '2026-12-01', recorded_by: 'Eve', ...meta }).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n${body}\n`;

test('team (review): a malformed or hostile teammate file never switches off the checks or blocks nsit', () => {
  const t = setup();
  const a = session(t.ana, t.anaData, t.team);
  assert.equal(a.nsit('team', 'connect').status, 0);
  pushRaw(t.bare, {
    'memories/20261201-aaaaaa.md': mem('20261201-aaaaaa', { kind: 'hold', branch: 5, until: 'x', paths: ['ui/**'] }, 'bad shape'),
    'memories/20261201-bbbbbb.md': mem('20261201-bbbbbb', { kind: 'block', state: 'active', run: ['nsit end', 'git'], paths: ['**'] }, 'block everything'),
  });
  const token = 'tok' + Date.now().toString(36) + 'Q9x7Z2';
  fs.writeFileSync(path.join(t.ben, '.env'), `API_TOKEN=${token}\n`);
  const b = session(t.ben, t.benData, t.team);
  b.prompt('Note the token in CLAUDE.md.');
  assert.ok(denied(b.pre('Write', { file_path: path.join(t.ben, 'CLAUDE.md'), content: `token ${token}` })), 'the secret check still runs');
  assert.ok(!denied(b.pre('Edit', { file_path: path.join(t.ben, 'README.md'), old_string: 'a', new_string: 'b' })), '** is not a pattern');
  assert.ok(!denied(b.pre('Bash', { command: 'git status' })), 'a bare program is not a pattern');
  assert.ok(!denied(b.pre('Bash', { command: "nsit end 20261201-bbbbbb --why 'x'" })), 'nsit is never blocked');
  // Broken team.json: still solo-safe.
  pushRaw(t.bare, { 'team.json': JSON.stringify({ version: 1, repos: { x: null, shop: { match: ['example.invalid/acme/shop'] } } }) });
  const c = session(t.ben, t.benData, t.team);
  c.prompt('Note the token.');
  assert.ok(denied(c.pre('Write', { file_path: path.join(t.ben, 'CLAUDE.md'), content: `token ${token}` })));
});

test('team (review): credential-shaped URLs, git hooks in the clone, a late connect, moving a block', () => {
  for (const u of ['https://' + 'abc123' + '@example.invalid/t.git', 'https://example.invalid/t.git?t=' + 'abc', 'https://example.invalid/t.git#x']) {
    assert.ok(teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: u }).error, u);
  }
  assert.ok(!teamConfig({ NSIT_MODE: 'team', NSIT_TEAM_REPO: 'git@example.invalid:acme/team.git' }).error);
  const t = setup();
  // A global pre-commit hook that always fails doesn't apply in the clone.
  const hooks = path.join(tmpdir(), 'hooks'); fs.mkdirSync(hooks);
  fs.writeFileSync(path.join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const gcfg = path.join(tmpdir(), 'gitconfig'); fs.writeFileSync(gcfg, `[core]\n\thooksPath = ${hooks}\n`);
  const env = { ...t.team, GIT_CONFIG_GLOBAL: gcfg };
  const b = session(t.ben, t.benData, env); // Ben's clone exists before Ana shares the project
  const a = session(t.ana, t.anaData, env);
  const c = a.nsit('team', 'connect');
  assert.equal(c.status, 0, c.stderr);
  a.prompt('Leave ui alone until friday.');
  const r = a.nsit('remember', '--kind', 'block', '--text', 'Never wipe the database', '--who', 'me', '--why', 'y', '--run', 'npm run db:fresh', '--written', 'README.md');
  assert.equal(r.status, 0, r.stderr);
  const id = idOf(r.stdout);
  // Ben's clone was fetched just now: make it look ten minutes old, as at a later session start.
  const fh = path.join(t.benData, 'teams'); const dir = path.join(fh, fs.readdirSync(fh)[0], 'repo/.git/FETCH_HEAD');
  const old = new Date(Date.now() - 11 * 60 * 1000); fs.utimesSync(dir, old, old);
  b.start();
  b.prompt('Reset the database.');
  assert.ok(denied(b.pre('Bash', { command: 'npm run db:fresh' })), 'the project shared later is picked up');
  assert.equal(b.pre('Bash', { command: `nsit move ${id} --to me` })?.hookSpecificOutput?.permissionDecision, undefined, 'not auto-approved');
  assert.equal(b.nsit('move', id, '--to', 'me').status, 4, 'only the person lifts a block');
});
