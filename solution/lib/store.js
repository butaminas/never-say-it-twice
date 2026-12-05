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
import { redact, redactDeep, findSecrets, envSecrets } from './secrets.js';
import { localDate } from './render.js';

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

export function newId(now = new Date()) {
  return localDate(now).replace(/-/g, '') + '-' + crypto.randomBytes(3).toString('hex');
}

export class Store {
  constructor({ data, project, envValues = [] }) {
    this.data = data;
    this.project = project;
    this.dir = path.join(data, 'projects', project.key);
    this.memDir = path.join(this.dir, 'memories');
    this.envValues = envValues;
  }

  // --- filtering -------------------------------------------------------------------------------
  clean(value) { return redactDeep(value, { envValues: this.envValues }).value; }
  cleanText(text) { return redact(text, { envValues: this.envValues }).text; }
  assertClean(text) {
    if (findSecrets(text, { envValues: this.envValues }).length) throw new SecretError('refused: the text still looks like it holds a secret');
  }
  safeWrite(file, text) {
    this.assertClean(text);
    atomicWrite(file, text);
  }

  // --- locking ---------------------------------------------------------------------------------
  withLock(fn) {
    const lock = path.join(this.dir, '.lock');
    fs.mkdirSync(this.dir, { recursive: true });
    for (let i = 0; ; i++) {
      try { fs.mkdirSync(lock); break; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
        if (i > 100) throw new Error('store is locked');
        sleep(20);
      }
    }
    try { return fn(); } finally { fs.rmSync(lock, { recursive: true, force: true }); }
  }

  // --- project ---------------------------------------------------------------------------------
  saveProject() {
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
    const now = new Date();
    const full = this.clean({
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

  read(id) {
    try {
      const { meta, body } = parse(fs.readFileSync(this.memoryFile(id), 'utf8'));
      return { meta, body };
    } catch { return null; }
  }

  list({ status = 'active', kind = null } = {}) {
    let names;
    try { names = fs.readdirSync(this.memDir).filter((f) => f.endsWith('.md')); } catch { return []; }
    const out = [];
    for (const f of names.sort()) {
      let m;
      try { m = parse(fs.readFileSync(path.join(this.memDir, f), 'utf8')); } catch { continue; }
      if (m.meta.format > FORMAT) continue; // written by a newer version: leave it alone
      if (status && m.meta.status !== status) continue;
      if (kind && (Array.isArray(kind) ? !kind.includes(m.meta.kind) : m.meta.kind !== kind)) continue;
      out.push(m);
    }
    return out;
  }

  update(id, patch) {
    return this.withLock(() => {
      const cur = this.read(id);
      if (!cur) throw new Error(`no memory ${id}`);
      if (cur.meta.format > FORMAT) throw new Error(`memory ${id} was written by a newer version`);
      const meta = this.clean({ ...cur.meta, ...patch, id: cur.meta.id });
      this.safeWrite(this.memoryFile(id), serialize(meta, cur.body));
      return { meta, body: cur.body };
    });
  }

  end(id, { by, why }) {
    return this.update(id, { status: 'ended', ended_at: new Date().toISOString(), ended_by: by || null, ended_why: why || null });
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

  // --- per-session scratch ---------------------------------------------------------------------
  sessionFile(sessionId) {
    const safe = String(sessionId || 'none').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || 'none';
    return path.join(this.dir, 'sessions', safe + '.json');
  }
  getSession(sessionId) { return readJson(this.sessionFile(sessionId), {}); }
  setSession(sessionId, value) {
    this.safeWrite(this.sessionFile(sessionId), JSON.stringify(this.clean(value)) + '\n');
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

export function openStore(project, { env = process.env } = {}) {
  return new Store({ data: dataRoot(env), project, envValues: envSecrets(project.root) });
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
