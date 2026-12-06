// Team mode: kept rules (holds, task and moment rules, blocks) shared through a git repo the team
// owns. Off unless the person turns it on (plugin option mode = team, plus team_repo: one or more
// team repo URLs); solo never runs anything here, and makes no network call. A project belongs to
// the team whose team.json lists it (exactly, or by a pattern such as github.com/acme/*); a project
// no team lists works exactly as in solo mode.
//
// Network: git clone, fetch and push to the team repo URL, nothing else. Every git call runs with no
// prompt (no terminal, no askpass, ssh in batch mode) and under a hard time limit, so a session never
// waits on a password or a dead host. Only memories/ and team.json are ever committed, and the staged
// lines are scanned for secrets once more before each commit.
//
// Layout: $CLAUDE_PLUGIN_DATA/teams/<id>/repo is the clone; <id> is a hash of the repo URL. In it:
//   team.json            which project repos share this team memory ({ repos: { name: { match } } });
//                        a match is a repo (github.com/acme/app, or its git URL) or a pattern
//                        (github.com/acme/*: * is one path part, ** any number)
//   memories/<id>.md     one file per memory, the same format as solo, with `repo: <name>`
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normaliseRemote } from './project.js';
import { shortHash, dirLock, writeChecked, moveDir, removeDir } from './store.js';
import { parse } from './frontmatter.js';
import { findSecrets, redact } from './secrets.js';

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

// The person's own git hooks and signing don't apply to the plugin's commits in the clone.
const SAFE = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];
function run(cwd, args, { timeout = 5000, env = {} } = {}) {
  const r = spawnSync('git', [...SAFE, ...args], { cwd, timeout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...ENV, ...env } });
  return { ok: r.status === 0 && !r.error, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), timedOut: r.error?.code === 'ETIMEDOUT' };
}
const why = (r) => (r.timedOut ? 'timed out' : (r.err.split('\n').find((l) => /fatal|error|denied|could not|not found|rejected/i.test(l)) || r.err.split('\n')[0] || 'git failed').replace(/^(?:fatal|error): /, '').slice(0, 160));

// --- configuration -------------------------------------------------------------------------------

// A URL that could carry a password or token would be kept on disk (in the clone's git config):
// refused. Over http(s): any user part, query or fragment. Elsewhere: a user part with a password
// (ssh://git@host/x and git@host:x are fine).
function credentialed(url) {
  if (/^https?:\/\//i.test(url)) return /^https?:\/\/[^/]*@|[?#]/i.test(url);
  return /^[a-z][a-z0-9+.-]*:\/\/[^/@]*:[^/@]*@/i.test(url) || /[?&](?:token|key|password|secret|auth)\w*=/i.test(url);
}

// null in solo mode; { teams: [{ url, id }], url } in team mode (url: all of them, for the env
// file); { error } when team mode is on but no team can work. A URL holding a password or token is
// left out (with a warning): it would be kept on disk.
export function teamConfig(env = process.env) {
  const mode = String(env.CLAUDE_PLUGIN_OPTION_MODE || env.NSIT_MODE || '').trim().toLowerCase();
  if (mode !== 'team') return null;
  const urls = String(env.CLAUDE_PLUGIN_OPTION_TEAM_REPO || env.NSIT_TEAM_REPO || '').split(/[\s,;]+/).filter(Boolean);
  if (!urls.length) return { error: 'team mode is on, but no team repo is set (the plugin option "Team memory repos"). Memories stay on this machine until it is.' };
  const teams = [], seen = new Set();
  let refused = 0;
  for (const url of urls) {
    if (credentialed(url) || findSecrets(url).length) { refused++; continue; }
    const id = shortHash(normaliseRemote(url) || url, 12);
    if (!seen.has(id)) { seen.add(id); teams.push({ url, id }); }
  }
  const warn = 'a team repo URL holds a password or token, which would be kept on disk, so that team is left out. Give the URL without it; git uses your credential helper or ssh key.';
  if (!teams.length) return { error: `team mode is off: ${warn}` };
  return { teams, url: teams.map((t) => t.url).join(' '), ...(refused ? { warning: warn } : {}) };
}

export const teamRoot = (data, cfg) => path.join(data, 'teams', cfg.id);
export const clonePath = (data, cfg) => path.join(teamRoot(data, cfg), 'repo');
const hasClone = (dir) => fs.existsSync(path.join(dir, '.git'));

// The project as the team knows it: its origin (host/owner/name), else its first commit. Never a path.
export function repoKey(project) {
  return project.origin || (project.rootCommit ? `root:${project.rootCommit}` : null);
}

// team.json, with entries that aren't { match: [strings] } left out (it is teammates' text).
export function manifest(dir) {
  const out = { version: 1, repos: {} };
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(dir, 'team.json'), 'utf8')); } catch { return out; }
  if (!m || typeof m.repos !== 'object' || Array.isArray(m.repos)) return out;
  for (const [name, r] of Object.entries(m.repos)) {
    if (/^[a-z0-9._-]{1,40}$/.test(name) && r && Array.isArray(r.match)) out.repos[name] = { ...r, match: r.match.filter((x) => typeof x === 'string') };
  }
  return out;
}

// How well one match entry fits a project key: -1 not at all; an exact repo beats any pattern; a
// pattern with more fixed text beats a looser one. The fitted part of a pattern names the repo.
export function fit(entry, key) {
  if (typeof entry !== 'string' || !key) return null;
  const e = entry.trim();
  if (!e) return null;
  if (!e.includes('*')) return (e.startsWith('root:') ? e : normaliseRemote(e)) === key ? { score: 10000 } : null;
  const pat = normaliseRemote(e.replace(/\*/g, '\u0000')).replace(/\u0000/g, '*');
  const fixed = pat.replace(/\*/g, '').length;
  if (!/^[^*/]+\/[^*/]+\//.test(pat)) return null; // a host and an owner first: "*", "github.com/*/*" would share everything
  const re = new RegExp('^' + pat.split(/(\*\*|\*)/).map((p) => (p === '**' ? '(.+)' : p === '*' ? '([^/]+)' : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('') + '$');
  const m = re.exec(key);
  if (!m) return null;
  return { score: fixed, part: m.slice(1).join('/') };
}

// The name this project has in the team (from team.json) and how well it fits, or null. A repo
// matched by a pattern is named after the entry and its own part: "acme/app".
export function repoMatch(dir, key) {
  if (!key) return null;
  let best = null;
  for (const [name, r] of Object.entries(manifest(dir).repos)) {
    for (const e of r.match || []) {
      const f = fit(e, key);
      if (f && (!best || f.score > best.score)) best = { name: f.part ? `${name}/${f.part.toLowerCase()}` : name, score: f.score };
    }
  }
  return best;
}
export const repoName = (dir, key) => repoMatch(dir, key)?.name || null;

// The team this project belongs to, of those cloned: the best fit; a tie goes to the team listed
// first in the setting.
function bestTeam(data, cfg, key) {
  let best = null;
  for (const t of cfg.teams || []) {
    const dir = clonePath(data, t);
    if (!hasClone(dir)) continue;
    const m = repoMatch(dir, key);
    if (m && (!best || m.score > best.score)) best = { dir, name: m.name, score: m.score, url: t.url };
  }
  return best;
}

// What openStore needs, from what is on disk (no git call, no network): null unless team mode is on,
// a clone exists and lists this project.
export function teamFor(project, data, env = process.env) {
  const cfg = teamConfig(env);
  if (!cfg || cfg.error) return null;
  const b = bestTeam(data, cfg, repoKey(project));
  return b ? { dir: b.dir, name: b.name, url: b.url } : null;
}

// --- git work in the clone (each under the team lock) --------------------------------------------

const lockOf = (dir) => path.join(path.dirname(dir), 'lock');
// Longer than any git work under it (a push: three rounds of fetch and push). A hook waits half a
// second and leaves the commit to the next sync; nsit waits up to 30 s.
const lock = (dir, fn, wait = true) => dirLock(lockOf(dir), fn, { staleMs: 120000, tries: wait ? 1500 : 25 });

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
  try {
    for (const f of files) {
      const ours = run(dir, ['show', `:2:${f}`]), theirs = run(dir, ['show', `:3:${f}`]);
      if (f === 'team.json') {
        const repos = (r) => { try { const x = JSON.parse(r.out).repos; return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
        const all = { ...repos(ours) };
        for (const [k, v] of Object.entries(repos(theirs))) all[k] = { ...v, match: [...new Set([...(Array.isArray(all[k]?.match) ? all[k].match : []), ...(Array.isArray(v?.match) ? v.match : [])])] };
        writeChecked(path.join(dir, f), JSON.stringify({ version: 1, repos: all }, null, 2) + '\n');
        run(dir, ['add', '--', f]);
      } else {
        // Both sides are already in git: take one as it is, no new text is written.
        const side = choose(ours.ok ? ours.out : null, theirs.ok ? theirs.out : null);
        const r = (side === 'ours' ? ours : theirs).ok ? run(dir, ['checkout', `--${side}`, '--', f]) : run(dir, ['rm', '-q', '--', f]);
        if (!r.ok) throw new Error(why(r));
        run(dir, ['add', '--', f]);
      }
    }
    const c = run(dir, ['commit', '--quiet', '--no-edit'], { env: identity(dir) });
    if (!c.ok) throw new Error(why(c));
  } catch (e) {
    run(dir, ['merge', '--abort']);
    return { error: e.message };
  }
  return { ok: true, resolved: files.length };
}

function ahead(dir) {
  if (!run(dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok) return 0;
  const { up } = upstream(dir);
  return up ? Number(run(dir, ['rev-list', '--count', `${up}..HEAD`]).out) || 0 : 1;
}

// Fetch and merge what teammates pushed.
export function pull(dir, { timeout = 3000, envValues = [], wait = true } = {}) {
  return lock(dir, () => {
    const f = run(dir, ['fetch', '--quiet', 'origin'], { timeout });
    if (!f.ok) return { error: why(f) };
    return mergeUp(dir, envValues);
  }, wait);
}

// Commit memories/ and team.json, after one more secret scan of the added lines.
// Commit memories/ and team.json, after one more secret scan of the added lines: a file that fails
// it stays out of the commit (and out of the push), the rest goes in.
export function commit(dir, message, { envValues = [], wait = true } = {}) {
  return lock(dir, () => {
    if (fs.existsSync(path.join(dir, '.git', 'MERGE_HEAD'))) run(dir, ['merge', '--abort']); // left by a crash
    for (const p of ['memories', 'team.json']) if (fs.existsSync(path.join(dir, p))) run(dir, ['add', '-A', '--', p]);
    const names = run(dir, ['diff', '--cached', '--name-only']).out.split('\n').filter(Boolean);
    if (!names.length) return { ok: true, nothing: true };
    let refused = 0;
    for (const f of names) {
      const added = run(dir, ['diff', '--cached', '--no-color', '-U0', '--', f]).out.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n');
      if (findSecrets(added, { envValues }).length) { run(dir, ['reset', '-q', '--', f]); refused++; }
    }
    if (refused === names.length) return { error: 'refused: a staged line looks like a secret' };
    const c = run(dir, ['commit', '--quiet', '-m', message], { env: identity(dir) });
    return c.ok ? { ok: true, refused } : { error: why(c) };
  }, wait);
}

// Push, merging first when a teammate pushed in between (three tries).
export function push(dir, { timeout = 10000, envValues = [] } = {}) {
  return lock(dir, () => {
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
  try { commit(dir, 'never-say-it-twice: pending changes'); } catch { /* next time */ }
  const p = pull(dir, { timeout: 10000 });
  if (!p.error) push(dir, { timeout: 10000 });
  return 0;
}

// Session start: make sure each team's clone exists, then bring in what teammates pushed to the
// team this project belongs to (every start), and to the others at most every ten minutes, to learn
// that a teammate has listed this project since. Each wait is at most `timeout`; otherwise carry on
// from the clone and sync in the background. Returns { error } (shown to the person), { name, dir }
// when this project is shared, else {} (the session works as in solo mode).
export function startSession(data, project, cfg, { source = 'startup', timeout = 3000 } = {}) {
  if (cfg.error) return { error: cfg.error };
  const key = repoKey(project);
  const errors = [];
  let mine = bestTeam(data, cfg, key);
  for (const t of cfg.teams) {
    const c = ensureClone(data, t, { timeout: 8000 });
    if (c.error) { errors.push(`${t.url}: ${c.error}`); continue; }
    if (!key) continue;
    let fresh = false;
    try { fresh = Date.now() - fs.statSync(path.join(c.dir, '.git', 'FETCH_HEAD')).mtimeMs < FETCH_AGE_MS; } catch { /* never fetched */ }
    if (mine && mine.dir === c.dir ? source === 'startup' || !fresh : !fresh) {
      let r;
      try { r = pull(c.dir, { timeout, wait: false }); } catch (e) { r = { error: e.message }; }
      if (r.error || ahead(c.dir)) syncLater(c.dir);
    }
  }
  mine = bestTeam(data, cfg, key);
  const error = [errors.length ? `team memory unavailable (${errors.join('; ')}); this session uses what was last synced.` : '', cfg.warning || ''].filter(Boolean).join(' ');
  return { ...(mine ? { name: mine.name, dir: mine.dir } : {}), ...(error ? { error } : {}) };
}

// Which configured team `nsit team connect --team x` means: its URL, or a part of it.
export function pickTeam(cfg, want) {
  if (cfg.teams.length === 1 && !want) return { team: cfg.teams[0] };
  if (!want) return { error: `there are ${cfg.teams.length} team repos; say which with --team <url>: ${cfg.teams.map((t) => t.url).join(', ')}` };
  const w = normaliseRemote(String(want)) || String(want).toLowerCase();
  const hits = cfg.teams.filter((t) => (normaliseRemote(t.url) || t.url.toLowerCase()) === w);
  const loose = hits.length ? hits : cfg.teams.filter((t) => (normaliseRemote(t.url) || t.url.toLowerCase()).includes(w));
  if (loose.length === 1) return { team: loose[0] };
  return { error: `--team ${want} names ${loose.length ? 'more than one' : 'none'} of the team repos: ${cfg.teams.map((t) => t.url).join(', ')}` };
}

// `nsit team connect`: list this project in that team's team.json, so its kept rules are shared.
export function connect(data, cfg, project, { name = null, team = null, envValues = [] } = {}) {
  const key = repoKey(project);
  if (!key) return { error: 'this project has no git history yet, so teammates could not recognise it. Commit once, then connect.' };
  const already = bestTeam(data, cfg, key);
  if (already) return { dir: already.dir, name: already.name, url: already.url, already: true };
  const pick = pickTeam(cfg, team);
  if (pick.error) return { error: pick.error };
  const c = ensureClone(data, pick.team);
  if (c.error) return { error: `can't reach the team repo: ${c.error}` };
  const p = pull(c.dir, { timeout: 10000, envValues });
  if (p.error) return { error: `can't fetch the team repo: ${p.error}` };
  const have = repoName(c.dir, key);
  if (have) return { dir: c.dir, name: have, url: pick.team.url, already: true };
  const m = manifest(c.dir);
  let n = String(name || key.split('/').pop() || 'project').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 40) || 'project';
  for (let i = 2; m.repos[n]; i++) n = `${n.replace(/-\d+$/, '')}-${i}`;
  m.version = 1;
  m.repos[n] = { match: [key] };
  writeChecked(path.join(c.dir, 'team.json'), JSON.stringify(m, null, 2) + '\n', envValues);
  const cm = commit(c.dir, `never-say-it-twice: share ${n}`, { envValues });
  if (cm.error) return { error: cm.error };
  const ps = push(c.dir, { envValues });
  return { dir: c.dir, name: n, url: pick.team.url, pushed: !ps.error, pushError: ps.error };
}

// For `nsit team status`.
export function describe(data, project, env = process.env) {
  const cfg = teamConfig(env);
  if (!cfg) return 'mode: solo (memories stay on this machine)';
  if (cfg.error) return `mode: team, not working: ${cfg.error}`;
  const mine = bestTeam(data, cfg, repoKey(project));
  const lines = ['mode: team'];
  if (cfg.warning) lines.push(`warning: ${cfg.warning}`);
  for (const t of cfg.teams) {
    const dir = clonePath(data, t);
    lines.push(`team repo: ${t.url}`);
    if (!hasClone(dir)) { lines.push('  clone: not made yet (it is made at the next session start)'); continue; }
    const n = ahead(dir);
    let last = null;
    try { last = fs.statSync(path.join(dir, '.git', 'FETCH_HEAD')).mtime.toISOString(); } catch { /* never */ }
    lines.push(`  clone: ${dir}`, `  last sync: ${last || 'never'}${n ? `, waiting to be pushed: ${n} commit(s)` : ''}`);
  }
  lines.push(mine ? `this project: shared as "${mine.name}" with ${mine.url}; everyone with access to that repo reads its kept rules`
    : `this project: not shared (memories stay on this machine; to share it: nsit team connect${cfg.teams.length > 1 ? ' --team <url>' : ''})`);
  return lines.join('\n');
}

// Team memories are teammates' text. Before it reaches Claude: a file whose fields don't have the
// shapes the plugin writes is left out (it could otherwise break the checks); hidden characters and
// HTML comments are stripped; a value from this machine's .env is shown as [removed].
const KINDS = new Set(['hold', 'task', 'moment', 'block']);
const LISTS = ['paths', 'run', 'decided_by'];
const TEXTS = ['id', 'status', 'kind', 'until', 'branch', 'into', 'base', 'branch_tip', 'last_day', 'task', 'also', 'trigger', 'before', 'state', 'said_at', 'recorded_at', 'recorded_by', 'why', 'repo', 'audience', 'written', 'ended_at', 'ended_by', 'ended_why', 'active_since'];
const HIDDEN = /<!--[\s\S]*?-->|[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
export function sanitize(m, envValues = []) {
  const meta = m.meta || {};
  if (!KINDS.has(meta.kind) || typeof m.body !== 'string') return null;
  if (LISTS.some((k) => meta[k] != null && !(Array.isArray(meta[k]) && meta[k].every((x) => typeof x === 'string')))) return null;
  if (TEXTS.some((k) => meta[k] != null && typeof meta[k] !== 'string')) return null;
  const clean = (v) => (typeof v === 'string' ? redact(v.replace(HIDDEN, ''), { envValues }).text : Array.isArray(v) ? v.map(clean) : v);
  return { meta: Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, clean(v)])), body: clean(m.body).slice(0, 600) };
}
