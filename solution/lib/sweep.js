// The safety net behind the write guards: after Claude changes a knowledge file by any route (an
// Edit, a shell redirect, `python -c`, `git stash pop`), the lines it added are swept for secrets.
//
// The person's own lines are never touched. A baseline (per session, hashes only) records each
// knowledge file's lines when the session starts and again before each prompt, so edits the person
// makes between turns count as theirs. A sweep redacts only lines that are not in the baseline, then
// takes the result as the new baseline.
import fs from 'node:fs';
import path from 'node:path';
import { instructionFiles } from './instructions.js';
import { sweepLines, lineHash, shortHash } from './store.js';

const MAX_FILES = 400;
const MAX_BYTES = 512 * 1024;
const ROOT_FILES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.github/copilot-instructions.md'];
const SKIP = new Set(['node_modules', '.git', 'worktrees', 'plugins', 'projects', 'cache', 'todos', 'shell-snapshots', 'statsig', 'ide', 'debug', 'file-history', 'session-env']);

// Claude Code's config folder, from the transcript path (<config>/projects/<slug>/<id>.jsonl), so a
// custom CLAUDE_CONFIG_DIR is found without guessing.
export function configDir(transcriptPath, env = process.env) {
  if (transcriptPath) {
    const projects = path.dirname(path.dirname(transcriptPath));
    if (path.basename(projects) === 'projects') return path.dirname(projects);
  }
  return env.CLAUDE_CONFIG_DIR || path.join(env.HOME || '', '.claude');
}

function walk(dir, keep, out, depth) {
  if (out.size >= MAX_FILES || depth < 0) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(abs, keep, out, depth - 1); }
    else if ((e.isFile() || e.isSymbolicLink()) && keep(e.name)) out.add(abs);
    if (out.size >= MAX_FILES) return;
  }
}

const md = (n) => n.endsWith('.md');

// Every file Claude Code reads as knowledge for this project: the project's instruction files,
// everything under .claude/ but its settings, this project's auto memory, and the person's own
// CLAUDE.md, rules, skills, agents and commands.
export function knowledgeFiles(root, transcriptPath, env = process.env) {
  const out = new Set();
  for (const f of instructionFiles(root)) out.add(path.join(root, f));
  for (const f of ROOT_FILES) if (fs.existsSync(path.join(root, f))) out.add(path.join(root, f));
  walk(path.join(root, '.claude'), (n) => !/^settings(\.local)?\.json$/.test(n), out, 4);
  if (transcriptPath) walk(path.join(path.dirname(transcriptPath), 'memory'), md, out, 1);
  const cfg = configDir(transcriptPath, env);
  if (fs.existsSync(path.join(cfg, 'CLAUDE.md'))) out.add(path.join(cfg, 'CLAUDE.md'));
  for (const sub of ['rules', 'skills', 'agents', 'commands']) walk(path.join(cfg, sub), md, out, 3);
  return [...out];
}

function entry(file, text) {
  const st = fs.statSync(file);
  return { m: st.mtimeMs, s: st.size, h: [...new Set(text.split('\n').filter((l) => l.trim()).map(lineHash))] };
}

// mode 'baseline': take what is there as the person's. mode 'sweep': redact lines added since.
// Only files whose mtime or size changed since the baseline are read. Returns spans removed.
export function syncKnowledge(store, sessionId, files, mode) {
  if (!sessionId) return 0;
  const base = store.getBaseline(sessionId);
  // No baseline yet (the plugin was turned on mid-session, or SessionStart failed): nothing tells
  // Claude's lines from the person's, so take a baseline rather than sweep.
  if (!base._t) mode = 'baseline';
  let changed = !base._t, removed = 0;
  if (!base._t) base._t = Date.now();
  for (const file of files) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile() || st.size > MAX_BYTES) continue;
    const k = shortHash(file, 16);
    const b = base[k];
    if (b && b.m === st.mtimeMs && b.s === st.size) continue;
    let text;
    // A file the baseline missed that is older than the baseline is the person's, not new.
    if (mode === 'sweep' && (b || st.mtimeMs > base._t)) {
      const r = sweepLines(file, store.envValues, b ? new Set(b.h) : null);
      if (!r) continue;
      removed += r.removed;
      text = r.text;
    } else {
      try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    }
    try { base[k] = entry(file, text); changed = true; } catch { /* gone */ }
  }
  if (changed) { try { store.setBaseline(sessionId, base); } catch { /* next time */ } }
  return removed;
}
