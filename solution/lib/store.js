// The plugin's own store, and the only module that writes to disk (apart from node-path.cjs, which
// runs before the ES modules load). Every byte goes through the secret filter before it is written.
//
// Layout under the plugin's data folder ($CLAUDE_PLUGIN_DATA):
//   projects/<key>/project.json         where the project is, its origin and root commit
//   projects/<key>/memories/<id>.md     one file per memory (frontmatter + short body)
//   projects/<key>/state/<name>.json    small bookkeeping (flags already shown, breach counts, ...)
//   projects/<key>/sessions/<id>.json   per-session scratch, deleted after a few days
// Only what native files (CLAUDE.md, .claude/rules, skills) can't express is kept here, and never a
// copy of a native line: a stale copy would contradict the file it came from.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { serialize, parse } from './frontmatter.js';
import { redact, redactDeep, findSecrets, guardSecrets, storeSecrets } from './secrets.js';
import { localDate } from './render.js';
import { teamFor, commit, syncLater, sanitize } from './team.js';

export const FORMAT = 1;
const BODY_MAX = 600;
const SESSION_TTL_MS = 3 * 24 * 3600 * 1000;

export class SecretError extends Error {}

export function dataRoot(env = process.env) {
  const d = env.CLAUDE_PLUGIN_DATA || env.NSIT_DATA;
  if (!d) throw new Error('the plugin data folder is unknown (run inside a Claude Code session with the plugin enabled)');
  return d;
}

function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

// Run fn while holding a lock folder. A lock older than staleMs was left by a process that died.
export function dirLock(lock, fn, { staleMs = 10000, tries = 100 } = {}) {
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const me = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); fs.writeFileSync(path.join(lock, 'owner'), me); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) {
          // Rename first: of two processes that saw the same stale lock, only one rename succeeds.
          const grave = `${lock}.stale.${process.pid}.${crypto.randomBytes(3).toString('hex')}`;
          try { fs.renameSync(lock, grave); fs.rmSync(grave, { recursive: true, force: true }); } catch { /* the other one won */ }
          continue;
        }
      } catch { continue; }
      if (i > tries) throw new Error('store is locked');
      sleep(20);
    }
  }
  try { return fn(); } finally {
    // Release only our own lock: if it was taken over as stale, it is someone else's now.
    try { if (fs.readFileSync(path.join(lock, 'owner'), 'utf8') === me) fs.rmSync(lock, { recursive: true, force: true }); } catch { /* gone */ }
  }
}

// Disk helpers for team mode (team.js): every write still passes the secret filter here.
export function writeChecked(file, text, envValues = []) {
  if (findSecrets(text, { envValues }).length) throw new SecretError('refused: the text looks like it holds a secret');
  atomicWrite(file, text);
}
export function moveDir(from, to) {
  try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); return true; } catch { return false; }
}
export function removeDir(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* gone */ } }

export function newId(now = new Date()) {
  return localDate(now).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex');
}

export class Store {
  // envValues: what the store itself must never hold (strict). guardValues: what may not go into the
  // project's instruction files (stock words like `postgres` allowed there).
  // memDir: where the memory files are (the team clone's memories/ for the team half, see openStore).
  constructor({ data, project, envValues = [], guardValues = envValues, memDir = null }) {
    this.data = data;
    this.project = project;
    this.dir = path.join(data, 'projects', project.key);
    this.memDir = memDir || path.join(this.dir, 'memories');
    this.team = null; // { store, dir, name, push: 'later' | 'none' } in team mode, for a shared project
    this.envValues = envValues;
    this.guardValues = guardValues;
    // A store written by a newer version of the plugin is left alone: every write becomes a no-op.
    this.readOnly = (readJson(path.join(this.dir, 'project.json'), {}).format || 0) > FORMAT;
  }

  // --- filtering -------------------------------------------------------------------------------
  clean(value) { return redactDeep(value, { envValues: this.envValues }).value; }
  cleanText(text) { return redact(text, { envValues: this.envValues }).text; }
  assertClean(text) {
    if (findSecrets(text, { envValues: this.envValues }).length) throw new SecretError('refused: the text still looks like it holds a secret');
  }
  safeWrite(file, text) {
    if (this.readOnly) return;
    this.assertClean(text);
    atomicWrite(file, text);
  }
  // Fields that steer the plugin (a hold's condition, a block's pattern) must never be half-redacted:
  // refuse the write instead of keeping "[removed]" where a condition was.
  cleanMeta(meta) {
    const r = redactDeep(meta, { envValues: this.envValues });
    if (r.removed) throw new SecretError('refused: a field holds what looks like a secret');
    return r.value;
  }

  // --- locking ---------------------------------------------------------------------------------
  withLock(fn) {
    fs.mkdirSync(this.dir, { recursive: true });
    return dirLock(path.join(this.dir, '.lock'), fn);
  }

  // --- project ---------------------------------------------------------------------------------
  saveProject() {
    if (this.readOnly) return;
    const file = path.join(this.dir, 'project.json');
    const prev = readJson(file, {});
    const next = this.clean({ ...prev, ...this.project, format: FORMAT, first_seen: prev.first_seen || new Date().toISOString() });
    delete next.last_seen;
    if (JSON.stringify(prev, Object.keys(prev).sort()) !== JSON.stringify(next, Object.keys(next).sort())) {
      this.safeWrite(file, JSON.stringify(next, null, 2) + '\n');
    }
  }

  // --- memories --------------------------------------------------------------------------------
  memoryFile(id) {
    if (!/^[0-9]{8}-[0-9a-f]{6}$/.test(id)) throw new Error(`bad memory id: ${id}`);
    return path.join(this.memDir, id + '.md');
  }

  write(meta, body = '') {
    if (this.team && meta.audience === 'team' && !this.team.accepted) meta = { ...meta, audience: 'me' }; // not yet shared from this machine
    if (this.team && meta.audience === 'team') {
      const r = this.team.store.write({ ...meta, repo: this.team.name }, body);
      this.teamChanged(`add ${r.meta.kind} ${r.meta.id}`);
      return { ...r, team: true };
    }
    const now = new Date();
    const full = this.cleanMeta({
      format: FORMAT,
      id: meta.id || newId(now),
      status: 'active',
      audience: 'me',
      recorded_at: now.toISOString(),
      ...meta,
    });
    let text = this.cleanText(String(body)).trim();
    if (text.length > BODY_MAX) text = text.slice(0, BODY_MAX - 1).trimEnd() + '…';
    const out = serialize(full, text);
    return this.withLock(() => {
      this.safeWrite(this.memoryFile(full.id), out);
      return { meta: full, body: text };
    });
  }

  // A teammate's memory for this project, or null. On a machine that hasn't said yes to sharing this
  // project, what this person changed in it (ended it, a breach) is kept here, over the team's copy.
  teamOverlay(m) {
    if (!m || this.team.accepted) return m;
    let o = null;
    try { o = this.getState('team-overlay', {})[m.meta.id]; } catch { /* none */ }
    return o ? { ...m, meta: { ...m.meta, ...o }, local: true } : m;
  }
  teamRead(id) {
    if (!this.team) return null;
    const m = this.team.store.read(id);
    return m && this.team.names.includes(m.meta.repo) ? this.teamOverlay(sanitize(m, this.envValues)) : null;
  }

  read(id) {
    try {
      const { meta, body } = parse(fs.readFileSync(this.memoryFile(id), 'utf8'));
      return { meta, body };
    } catch { return this.teamRead(id); }
  }

  list({ status = 'active', kind = null } = {}) {
    const own = this.listOwn({ status, kind });
    if (!this.team) return own;
    // An overlay only ever ends a memory, so for the active ones the active files are enough.
    const shared = this.team.store.listOwn({ status: status === 'active' ? 'active' : null, kind }).filter((m) => this.team.names.includes(m.meta.repo)).map((m) => this.teamOverlay(sanitize(m, this.envValues))).filter((m) => m && (!status || m.meta.status === status));
    return own.concat(shared).sort((a, b) => (a.meta.id < b.meta.id ? -1 : 1));
  }

  // Team notes for this project: its own, and those recorded in every other repo its team lists
  // (the repos of one team are related: a UI and its API, the servers they run on).
  notes() {
    if (this._notes && this._scan && this._notes.key === this._scan.key && this._notes.tkey === this.team?.store._scan?.key) return this._notes.list;
    const list = this.notesNow();
    this._notes = { key: this._scan?.key, tkey: this.team?.store._scan?.key, list };
    return list;
  }
  notesNow() {
    const own = this.list({ kind: 'note' });
    if (!this.team) return own;
    const others = this.team.store.listOwn({ kind: 'note' }).filter((m) => !this.team.names.includes(m.meta.repo))
      .map((m) => this.teamOverlay(sanitize(m, this.envValues))).filter((m) => m && m.meta.status === 'active');
    return own.concat(others);
  }

  listOwn({ status = 'active', kind = null } = {}) {
    const out = [];
    for (const { meta, body } of this.scan(status === 'active' ? 'active' : 'all')) {
      if (meta.format > FORMAT) continue; // written by a newer version: leave it alone
      if (status && meta.status !== status) continue;
      if (kind && (Array.isArray(kind) ? !kind.includes(meta.kind) : meta.kind !== kind)) continue;
      out.push({ meta: { ...meta }, body });
    }
    return out;
  }

  // Every memory file, parsed. After years there are thousands, and reading them all on every hook
  // gets slow, so what was parsed is kept in an index and reused while the folder is unchanged: the
  // plugin writes by renaming into the folder, and git replaces files the same way (a team clone's
  // .git/index is part of the key too). A file edited in place by hand is picked up at the next
  // session start, which checks each file's time and size (deep). An index that would hold a
  // secret is not written.
  scan(which = 'all') {
    let st;
    try { st = fs.statSync(this.memDir); } catch { return []; }
    let git = '';
    try { git = String(fs.statSync(path.join(this.memDir, '..', '.git', 'index')).mtimeMs); } catch { /* not a clone */ }
    const key = `${st.mtimeMs}:${git}`;
    // A folder changed in the last two seconds may change again within the clock's resolution
    // (one second on some file systems): check each file then.
    const deep = this.deep || Date.now() - st.mtimeMs < 2000;
    // Two indexes: the active memories (what the hooks read) and all of them. After years most have
    // ended, so the hooks parse a fraction.
    this._scan = this._scan && this._scan.key === key ? this._scan : { key };
    if (!deep && this._scan[which]) return this._scan[which];
    const base = path.join(this.dir, 'cache', `scan-${shortHash(this.memDir)}`);
    if (!deep) {
      const c = readJson(`${base}.${which}.json`, null);
      if (c && c.v === 2 && c.key === key && Array.isArray(c.items)) return (this._scan[which] = c.items);
    }
    const cached = readJson(`${base}.all.json`, null);
    const ok = cached && cached.v === 2 && Array.isArray(cached.items);
    let names;
    try { names = fs.readdirSync(this.memDir).filter((f) => f.endsWith('.md')).sort(); } catch { return []; }
    const known = new Map(ok ? cached.items.map((i) => [i.f, i]) : []);
    const items = [];
    for (const f of names) {
      let s;
      try { s = fs.statSync(path.join(this.memDir, f)); } catch { continue; }
      const prev = known.get(f);
      if (prev && prev.t === s.mtimeMs && prev.n === s.size) { items.push(prev); continue; }
      try { const m = parse(fs.readFileSync(path.join(this.memDir, f), 'utf8')); items.push({ f, t: s.mtimeMs, n: s.size, meta: m.meta, body: m.body }); } catch { /* unreadable: left out */ }
    }
    const active = items.filter((i) => i.meta.status === 'active');
    this._scan = { key, all: items, active };
    this.deep = false;
    if (!this.readOnly) {
      try {
        this.safeWrite(`${base}.all.json`, JSON.stringify({ v: 2, key, items }));
        this.safeWrite(`${base}.active.json`, JSON.stringify({ v: 2, key, items: active }));
      } catch { /* no index: read the files next time */ }
    }
    return this._scan[which];
  }

  update(id, patch) {
    if (this.team && !fs.existsSync(this.memoryFile(id)) && this.teamRead(id)) {
      if (!this.team.accepted) { // not shared from this machine: the change stays here
        const clean = this.cleanMeta(patch);
        this.updateState('team-overlay', (cur) => { cur[id] = { ...(cur[id] || {}), ...clean }; });
        return { ...this.teamRead(id), local: true };
      }
      const r = this.team.store.update(id, patch);
      this.teamChanged(`${patch.status === 'ended' ? 'end' : 'update'} ${r.meta.kind} ${id}`);
      return { ...r, team: true };
    }
    return this.withLock(() => {
      const cur = this.read(id);
      if (!cur) throw new Error(`no memory ${id}`);
      if (cur.meta.format > FORMAT) throw new Error(`memory ${id} was written by a newer version`);
      // The new fields must be clean (refused otherwise); what was stored before is redacted if a .env
      // value has since appeared in it, so a rule can always be ended.
      const meta = { ...this.clean(cur.meta), ...this.cleanMeta(patch), id: cur.meta.id };
      const body = this.cleanText(cur.body);
      // A teammate's rule is never rewritten with parts of it removed by this machine's .env.
      if (this.shared && (body !== cur.body || JSON.stringify(this.clean(cur.meta)) !== JSON.stringify(cur.meta))) throw new SecretError('refused: this shared rule holds a value from this machine\'s .env');
      this.safeWrite(this.memoryFile(id), serialize(meta, body));
      return { meta, body };
    });
  }

  end(id, { by, why }) {
    return this.update(id, { status: 'ended', ended_at: new Date().toISOString(), ended_by: by || null, ended_why: why || null });
  }

  // A personal memory taken out (it moved to the team).
  remove(id) {
    if (this.readOnly) return;
    this.withLock(() => fs.rmSync(this.memoryFile(id), { force: true }));
  }

  // Commit a change to the team clone; push it in the background unless the caller pushes itself.
  teamChanged(what) {
    let r;
    // Busy (a sync in progress) or failing: the file stays in memories/ and the next sync commits it.
    try { r = commit(this.team.dir, `never-say-it-twice: ${what}`, { envValues: this.envValues, wait: this.team.push !== 'later' }); } catch (e) { r = { error: e.message }; }
    if (r.error && this.team.push === 'later') syncLater(this.team.dir);
    this.team.lastCommit = r;
    if (!r.error && !r.nothing && this.team.push === 'later') syncLater(this.team.dir);
    return r;
  }

  // --- small state -----------------------------------------------------------------------------
  getState(name, fallback = {}) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('bad state name');
    return readJson(path.join(this.dir, 'state', name + '.json'), fallback);
  }
  setState(name, value) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('bad state name');
    this.safeWrite(path.join(this.dir, 'state', name + '.json'), JSON.stringify(this.clean(value)) + '\n');
  }
  // Read, change and write in one locked step (hooks run in parallel). fn may mutate or return a new value.
  updateState(name, fn, fallback = {}) {
    return this.withLock(() => {
      const cur = this.getState(name, fallback);
      const next = fn(cur) ?? cur;
      this.setState(name, next);
      return next;
    });
  }

  // A marker that this project has active holds, so hooks/run.sh knows a Read needs Node.
  setHot(on) {
    if (this.readOnly) return;
    const f = path.join(this.data, 'hot', this.project.key);
    if (on && !fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); }
    else if (!on && fs.existsSync(f)) fs.rmSync(f, { force: true });
  }

  // --- per-session scratch ---------------------------------------------------------------------
  sessionFile(sessionId) {
    const safe = String(sessionId || 'none').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'none';
    return path.join(this.dir, 'sessions', safe + '.json');
  }
  getSession(sessionId) { return readJson(this.sessionFile(sessionId), {}); }
  // The sweep baseline: per knowledge file (keyed by a hash of its path) its mtime, size and line
  // hashes. Hashes only, so it is written even when the store is read-only.
  baselineFile(sessionId) { return this.sessionFile(sessionId).replace(/\.json$/, '.lines.json'); }
  getBaseline(sessionId) { return readJson(this.baselineFile(sessionId), {}); }
  setBaseline(sessionId, value) {
    const text = JSON.stringify(value) + '\n';
    this.assertClean(text);
    atomicWrite(this.baselineFile(sessionId), text);
  }
  setSession(sessionId, value) {
    this.safeWrite(this.sessionFile(sessionId), JSON.stringify(this.clean(value)) + '\n');
  }
  updateSession(sessionId, fn) {
    return this.withLock(() => {
      const cur = this.getSession(sessionId);
      const next = fn(cur) ?? cur;
      this.setSession(sessionId, next);
      return next;
    });
  }
  pruneSessions() {
    const dir = path.join(this.dir, 'sessions');
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const f of names) {
      try { if (fs.statSync(path.join(dir, f)).mtimeMs < cutoff) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* gone */ }
    }
  }
}

// A short hash for ids that are not secrets but look random (prompt ids, file names): 12 hex characters
// pass the secret filter, a UUID or a 40-character SHA doesn't.
export function shortHash(value, n = 12) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, n);
}

// The project's identity (git common dir, origin, root commit) costs four git calls. SessionStart
// works it out and caches it; the other hooks read the cache.
function identityFile(data, dir) { return path.join(data, 'cache', `id-${shortHash(dir, 16)}.json`); }
export function readIdentity(data, dir) {
  const id = readJson(identityFile(data, dir), null);
  return id && id.key && id.root ? id : null;
}
export function writeIdentity(data, dir, project) {
  const text = JSON.stringify(project) + '\n';
  if (findSecrets(text).length) return; // a project path that looks like a secret: just don't cache it
  atomicWrite(identityFile(data, dir), text);
}

// A line's fingerprint for the sweep baseline: the person's own lines are known by these, never kept.
export const lineHash = (line) => shortHash(String(line).replace(/\r$/, '').trim(), 10);

// Redact secrets in a knowledge file, line by line, leaving alone the lines whose hash is in `keep`
// (the lines the file had before Claude touched it: the person's own). keep = null sweeps every line.
// Writes through a symlink. Returns { removed, text } or null when the file can't be read.
export function sweepLines(file, envValues, keep = null) {
  let real, text;
  try { real = fs.realpathSync(file); text = fs.readFileSync(real, 'utf8'); } catch { return null; }
  if (text.includes('\u0000')) return null; // binary: not knowledge
  let removed = 0;
  const out = text.split('\n').map((l) => {
    if (!l.trim() || (keep && keep.has(lineHash(l)))) return l;
    const r = redact(l, { envValues });
    removed += r.removed;
    return r.text;
  }).join('\n');
  if (removed) atomicWrite(real, out);
  return { removed, text: removed ? out : text };
}

export function openStore(project, { env = process.env, push = 'later' } = {}) {
  const data = dataRoot(env);
  const envValues = storeSecrets(project.root), guardValues = guardSecrets(project.root);
  const store = new Store({ data, project, envValues, guardValues });
  // Team mode, for a project listed in the team repo: a second store over the clone's memories/.
  let t = null;
  try { t = teamFor(project, data, env); } catch { /* an unreadable team repo: solo for this session */ }
  if (t) {
    const shared = new Store({ data, project, envValues, guardValues, memDir: path.join(t.dir, 'memories') });
    shared.shared = true;
    let accepted = false;
    try { accepted = store.getState('team', {}).id === t.id; } catch { /* not yet */ }
    store.team = { ...t, push, store: shared, accepted };
  }
  return store;
}

// Lines for Claude Code's CLAUDE_ENV_FILE, so the nsit command finds this store from the Bash tool.
export function writeEnvFile(file, vars, { pathPrepend = null } = {}) {
  if (!file) return;
  const q = (v) => "'" + String(v).replace(/'/g, "'\\''") + "'";
  let cur = '';
  try { cur = fs.readFileSync(file, 'utf8'); } catch { /* new */ }
  const lines = Object.entries(vars).filter(([, v]) => v != null).map(([k, v]) => `export ${k}=${q(v)}`);
  if (pathPrepend) lines.push(`case ":$PATH:" in *:${q(pathPrepend)}:*) ;; *) export PATH=${q(pathPrepend)}:"$PATH" ;; esac`);
  const missing = lines.filter((l) => !cur.split('\n').includes(l));
  if (missing.length) fs.appendFileSync(file, (cur && !cur.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n');
}
