// Team mode: kept rules (holds, task and moment rules, blocks) shared through a git repo the team
// owns. Off unless the person turns it on (plugin option mode = team, plus team_repo); solo never
// runs anything here, and makes no network call.
//
// Network: git clone, fetch and push to the team repo URL, nothing else. Every git call runs with no
// prompt (no terminal, no askpass, ssh in batch mode) and under a hard time limit, so a session never
// waits on a password or a dead host. Only memories/ and team.json are ever committed, and the staged
// lines are scanned for secrets once more before each commit.
//
// Layout: $CLAUDE_PLUGIN_DATA/teams/<id>/repo is the clone; <id> is a hash of the repo URL. In it:
//   team.json            which project repos share this team memory ({ repos: { name: { match } } })
//   memories/<id>.md     one file per memory, the same format as solo, with `repo: <name>`
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseRemote } from './project.js';
import { shortHash, dirLock, writeChecked, moveDir, removeDir } from './store.js';
import { parse } from './frontmatter.js';
import { findSecrets } from './secrets.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GIT_ASKPASS: 'true',
  SSH_ASKPASS: 'true',
  GIT_SSH_COMMAND: 'ssh -oBatchMode=yes -oConnectTimeout=5',
  GIT_MERGE_AUTOEDIT: 'no',
};
const FETCH_AGE_MS = 10 * 60 * 1000;

function run(cwd, args, { timeout = 5000, env = {} } = {}) {
  const r = spawnSync('git', args, { cwd, timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...ENV, ...env } });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), timedOut: r.error?.code === 'ETIMEDOUT' };
}
const why = (r) => (r.timedOut ? 'timed out' : (r.err.split('\n').find((l) => /fatal|error|denied|could not|not found|rejected/i.test(l)) || r.err.split('\n')[0] || 'git failed').replace(/^(?:fatal|error): /, '').slice(0, 160));

// --- configuration -------------------------------------------------------------------------------

// A URL that carries a password or token would be kept on disk (in the clone's git config): refused.
const CREDENTIALS = /^[a-z][a-z0-9+.-]*:\/\/[^/?#@]*:[^/?#@]*@|[?&](?:token|key|password|secret|access_token|private_token|auth)=/i;

// null in solo mode; { url, id } in team mode; { error } when team mode is on but can't work.
export function teamConfig(env = process.env) {
  const mode = String(env.CLAUDE_PLUGIN_OPTION_MODE || env.NSIT_MODE || '').trim().toLowerCase();
  if (mode !== 'team') return null;
  const url = String(env.CLAUDE_PLUGIN_OPTION_TEAM_REPO || env.NSIT_TEAM_REPO || '').trim();
  if (!url) return { error: 'team mode is on, but no team repo is set (the plugin option "Team memory repo"). Memories stay on this machine until it is.' };
  if (CREDENTIALS.test(url) || findSecrets(url).length) return { error: 'team mode is off: the team repo URL holds a password or token, which would be kept on disk. Give the URL without it; git uses your credential helper or ssh key.' };
  return { url, id: shortHash(normaliseRemote(url) || url, 12) };
}

export const teamRoot = (data, cfg) => path.join(data, 'teams', cfg.id);
export const clonePath = (data, cfg) => path.join(teamRoot(data, cfg), 'repo');
const hasClone = (dir) => fs.existsSync(path.join(dir, '.git'));

// The project as the team knows it: its origin (host/owner/name), else its first commit. Never a path.
export function repoKey(project) {
  return project.origin || (project.rootCommit ? `root:${project.rootCommit}` : null);
}

export function manifest(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'team.json'), 'utf8'));
    return m && typeof m.repos === 'object' && m.repos ? m : { version: 1, repos: {} };
  } catch { return { version: 1, repos: {} }; }
}

// The name this project has in the team (from team.json), or null when it isn't shared.
export function repoName(dir, key) {
  if (!key) return null;
  for (const [name, r] of Object.entries(manifest(dir).repos)) if ((r.match || []).includes(key)) return name;
  return null;
}

// What openStore needs, from what is on disk (no git call, no network): null unless team mode is on,
// the clone exists and this project is listed in it.
export function teamFor(project, data, env = process.env) {
  const cfg = teamConfig(env);
  if (!cfg || cfg.error) return null;
  const dir = clonePath(data, cfg);
  if (!hasClone(dir)) return null;
  const name = repoName(dir, repoKey(project));
  return name ? { dir, name, url: cfg.url } : null;
}

// --- git work in the clone (each under the team lock) --------------------------------------------

const lockOf = (dir) => path.join(path.dirname(dir), 'lock');

function identity(dir) {
  const name = run(dir, ['config', '--get', 'user.name']).out;
  const email = run(dir, ['config', '--get', 'user.email']).out;
  const env = {};
  if (!name) { env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = process.env.USER || 'never-say-it-twice'; }
  if (!email) { env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = 'never-say-it-twice@localhost'; }
  return env;
}

function upstream(dir) {
  const branch = run(dir, ['symbolic-ref', '--short', 'HEAD']).out || 'main';
  const up = run(dir, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]).ok ? `origin/${branch}` : null;
  return { branch, up };
}

export function ensureClone(data, cfg, { timeout = 15000 } = {}) {
  const dir = clonePath(data, cfg);
  if (hasClone(dir)) return { dir };
  const tmp = `${dir}.tmp-${process.pid}`;
  removeDir(tmp);
  writeChecked(path.join(teamRoot(data, cfg), 'README'), 'The never-say-it-twice plugin keeps a clone of your team memory repo here.\n');
  const r = run(teamRoot(data, cfg), ['clone', '--quiet', cfg.url, tmp], { timeout });
  if (!r.ok) { removeDir(tmp); return { error: why(r) }; }
  if (!moveDir(tmp, dir)) removeDir(tmp); // another session cloned it first
  return { dir };
}

// One memory file changed on both sides: ended beats active beats watched; then more breaches; then
// the remote copy. Ended is final, so a removal or an end is never lost.
function choose(ours, theirs) {
  const rank = (t) => {
    if (t === null) return [-1, 0];
    let m = {};
    try { m = parse(t).meta; } catch { /* unreadable: lowest */ }
    return [m.status === 'ended' ? 3 : m.state === 'active' ? 2 : 1, Number(m.breaches) || 0];
  };
  const a = rank(ours), b = rank(theirs);
  return a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]) ? 'ours' : 'theirs';
}

function mergeUp(dir, envValues) {
  const { up } = upstream(dir);
  if (!up) return { ok: true };
  if (!run(dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok) {
    const r = run(dir, ['reset', '-q', '--hard', up]);
    return r.ok ? { ok: true } : { error: why(r) };
  }
  const m = run(dir, ['merge', '--quiet', '--no-edit', up], { env: identity(dir) });
  if (m.ok) return { ok: true };
  const files = run(dir, ['diff', '--name-only', '--diff-filter=U']).out.split('\n').filter(Boolean);
  if (!files.length) { run(dir, ['merge', '--abort']); return { error: why(m) }; }
  for (const f of files) {
    const ours = run(dir, ['show', `:2:${f}`]), theirs = run(dir, ['show', `:3:${f}`]);
    if (f === 'team.json') {
      const parse2 = (r) => { try { return JSON.parse(r.out).repos || {}; } catch { return {}; } };
      const repos = { ...parse2(ours) };
      for (const [k, v] of Object.entries(parse2(theirs))) repos[k] = { ...v, match: [...new Set([...(repos[k]?.match || []), ...(v.match || [])])] };
      writeChecked(path.join(dir, f), JSON.stringify({ version: 1, repos }, null, 2) + '\n', envValues);
    } else {
      const side = choose(ours.ok ? ours.out : null, theirs.ok ? theirs.out : null);
      writeChecked(path.join(dir, f), (side === 'ours' ? ours.out : theirs.out) + '\n', envValues);
    }
    run(dir, ['add', '--', f]);
  }
  const c = run(dir, ['commit', '--quiet', '--no-edit'], { env: identity(dir) });
  if (!c.ok) { run(dir, ['merge', '--abort']); return { error: why(c) }; }
  return { ok: true, resolved: files.length };
}

function ahead(dir) {
  if (!run(dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok) return 0;
  const { up } = upstream(dir);
  return up ? Number(run(dir, ['rev-list', '--count', `${up}..HEAD`]).out) || 0 : 1;
}

// Fetch and merge what teammates pushed.
export function pull(dir, { timeout = 3000, envValues = [] } = {}) {
  return dirLock(lockOf(dir), () => {
    const f = run(dir, ['fetch', '--quiet', 'origin'], { timeout });
    if (!f.ok) return { error: why(f) };
    return mergeUp(dir, envValues);
  });
}

// Commit memories/ and team.json, after one more secret scan of the added lines.
export function commit(dir, message, { envValues = [] } = {}) {
  return dirLock(lockOf(dir), () => {
    for (const p of ['memories', 'team.json']) if (fs.existsSync(path.join(dir, p))) run(dir, ['add', '-A', '--', p]);
    const diff = run(dir, ['diff', '--cached', '--no-color', '-U0']).out;
    if (!diff) return { ok: true, nothing: true };
    const added = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
    if (findSecrets(added, { envValues }).length) { run(dir, ['reset', '-q']); return { error: 'refused: a staged line looks like a secret' }; }
    const c = run(dir, ['commit', '--quiet', '-m', message], { env: identity(dir) });
    return c.ok ? { ok: true } : { error: why(c) };
  });
}

// Push, merging first when a teammate pushed in between (three tries).
export function push(dir, { timeout = 10000, envValues = [] } = {}) {
  return dirLock(lockOf(dir), () => {
    if (!ahead(dir)) return { ok: true, nothing: true };
    let last = null;
    for (let i = 0; i < 3; i++) {
      const { branch } = upstream(dir);
      const p = run(dir, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], { timeout });
      if (p.ok) { run(dir, ['fetch', '--quiet', 'origin'], { timeout }); return { ok: true }; }
      last = p;
      if (p.timedOut) break;
      const f = run(dir, ['fetch', '--quiet', 'origin'], { timeout });
      if (!f.ok) { last = f; break; }
      const m = mergeUp(dir, envValues);
      if (m.error) return m;
    }
    return { error: why(last) };
  });
}

// Pull then push, in a process of its own: a hook returns at once, the push finishes behind it.
export function syncLater(dir) {
  try {
    const child = spawn(process.execPath, [path.join(HERE, 'entry.cjs'), 'sync', dir], { detached: true, stdio: 'ignore', env: process.env });
    child.unref();
  } catch { /* retried at the next session start */ }
}

// Entry for `entry.cjs sync <dir>`.
export function main(argv) {
  const dir = argv[0];
  if (!dir || !hasClone(dir)) return 0;
  const p = pull(dir, { timeout: 15000 });
  if (!p.error) push(dir, { timeout: 15000 });
  return 0;
}

// Session start: make sure the clone exists, then bring in what teammates pushed (fetch at most every
// ten minutes, and wait at most `timeout`; otherwise carry on from the clone and sync in the
// background). Returns { error } (shown to the person), { name } when this project is shared,
// or { unshared: true }.
export function startSession(data, project, cfg, { source = 'startup', timeout = 3000 } = {}) {
  if (cfg.error) return { error: cfg.error };
  const c = ensureClone(data, cfg, { timeout: 8000 });
  if (c.error) return { error: `team memory unavailable (${c.error}); this session uses what was last synced.` };
  const name = repoName(c.dir, repoKey(project));
  if (!name) return { unshared: !!repoKey(project) };
  let fresh = false;
  try { fresh = Date.now() - fs.statSync(path.join(c.dir, '.git', 'FETCH_HEAD')).mtimeMs < FETCH_AGE_MS; } catch { /* never fetched */ }
  if (source === 'startup' || !fresh) {
    const r = pull(c.dir, { timeout });
    if (r.error || ahead(c.dir)) syncLater(c.dir);
  }
  return { name, dir: c.dir };
}

// `nsit team connect`: list this project in team.json, so its kept rules are shared.
export function connect(data, cfg, project, { name = null, envValues = [] } = {}) {
  const c = ensureClone(data, cfg);
  if (c.error) return { error: `can't reach the team repo: ${c.error}` };
  const key = repoKey(project);
  if (!key) return { error: 'this project has no git history yet, so teammates could not recognise it. Commit once, then connect.' };
  const p = pull(c.dir, { timeout: 10000, envValues });
  if (p.error) return { error: `can't fetch the team repo: ${p.error}` };
  const have = repoName(c.dir, key);
  if (have) return { dir: c.dir, name: have, already: true };
  const m = manifest(c.dir);
  let n = String(name || key.split('/').pop() || 'project').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40) || 'project';
  for (let i = 2; m.repos[n]; i++) n = `${n.replace(/-\d+$/, '')}-${i}`;
  m.version = 1;
  m.repos[n] = { match: [key] };
  writeChecked(path.join(c.dir, 'team.json'), JSON.stringify(m, null, 2) + '\n', envValues);
  const cm = commit(c.dir, `never-say-it-twice: share ${n}`, { envValues });
  if (cm.error) return { error: cm.error };
  const ps = push(c.dir, { envValues });
  return { dir: c.dir, name: n, pushed: !ps.error, pushError: ps.error };
}

// For `nsit team status`.
export function describe(data, project, env = process.env) {
  const cfg = teamConfig(env);
  if (!cfg) return 'mode: solo (memories stay on this machine)';
  if (cfg.error) return `mode: team, not working: ${cfg.error}`;
  const dir = clonePath(data, cfg);
  const lines = [`mode: team\nteam repo: ${cfg.url}`];
  if (!hasClone(dir)) return lines.concat('clone: not made yet (it is made at the next session start, or by: nsit team connect)').join('\n');
  const name = repoName(dir, repoKey(project));
  lines.push(`clone: ${dir}`);
  lines.push(name ? `this project: shared as "${name}"` : 'this project: not shared with the team (to share it: nsit team connect)');
  const n = ahead(dir);
  if (n) lines.push(`waiting to be pushed: ${n} commit(s)`);
  let last = null;
  try { last = fs.statSync(path.join(dir, '.git', 'FETCH_HEAD')).mtime.toISOString(); } catch { /* never */ }
  lines.push(`last sync: ${last || 'never'}`);
  return lines.join('\n');
}

// Team memories are teammates' text: strip what could hide instructions (HTML comments, zero-width
// and direction-changing characters) before it reaches Claude.
const HIDDEN = /<!--[\s\S]*?-->|[​-‏‪-‮⁠-⁤﻿]/g;
export function sanitize(m) {
  const clean = (v) => (typeof v === 'string' ? v.replace(HIDDEN, '') : Array.isArray(v) ? v.map(clean) : v);
  const meta = Object.fromEntries(Object.entries(m.meta).map(([k, v]) => [k, clean(v)]));
  return { meta, body: clean(m.body).slice(0, 600) };
}
