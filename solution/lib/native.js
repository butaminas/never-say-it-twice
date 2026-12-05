// Claude Code's own instruction files, as the plugin sees them: which kind a path is, what an Edit or
// Write would leave in it, which lines it adds, and which folder a line is about.
import fs from 'node:fs';
import path from 'node:path';
import { instructionFiles, readSafe, ruleFrontmatter } from './instructions.js';
import { PROV } from './text.js';

const SKIP_TOP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.claude', '.github', '.idea', '.vscode', 'coverage', 'tmp', 'target', '.next', '.venv', 'venv']);

// The real path of a file that may not exist yet: the nearest existing ancestor resolved.
export function realAbs(abs) {
  let dir = abs; const rest = [];
  while (true) {
    try { return path.join(fs.realpathSync(dir), ...rest); } catch { /* not there yet */ }
    const up = path.dirname(dir);
    if (up === dir) return abs;
    rest.unshift(path.basename(dir)); dir = up;
  }
}

// The project-relative path of a file, or null outside the project. Symlinked paths count.
export function rel(root, file, cwd = root) {
  const abs = path.resolve(cwd || root, file);
  const inside = (r) => !(r.startsWith('..') || path.isAbsolute(r));
  let r = path.relative(root, abs);
  if (!inside(r)) {
    let realRoot = root;
    try { realRoot = fs.realpathSync(root); } catch { /* as is */ }
    r = path.relative(realRoot, realAbs(abs));
  }
  return inside(r) ? r.split(path.sep).join('/') : null;
}

export function stripFrontmatter(text) {
  const m = String(text).match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  return m ? String(text).slice(m[0].length) : String(text);
}

// The kind of file a path is, for the write guards.
//   always    CLAUDE.md, CLAUDE.local.md, AGENTS.md, .claude/CLAUDE.md, rules without paths:
//   scoped    a CLAUDE.md in a subfolder, rules with paths:
//   knowledge skills, commands, agents (no paths of their own)
//   env       .env files: Claude must be able to fix them
//   other     everything else in the project
const FOLD = process.platform === 'darwin' || process.platform === 'win32'; // case-insensitive file systems
export function classify(relPath, afterText = null) {
  const p = FOLD ? relPath.toLowerCase() : relPath;
  const is = (name) => p === (FOLD ? name.toLowerCase() : name);
  const re = (src) => new RegExp(src, FOLD ? 'i' : '');
  if (/(^|\/)\.env(\.[^/]+)?$/i.test(p)) return 'env';
  if (is('CLAUDE.md') || is('CLAUDE.local.md') || is('AGENTS.md') || is('.claude/CLAUDE.md')) return 'always';
  if (re('^\\.claude/rules/.+\\.md$').test(p)) return ruleFrontmatter(afterText ?? '').paths ? 'scoped' : 'always';
  if (re('(^|/)(CLAUDE(\\.local)?|AGENTS)\\.md$').test(p)) return 'scoped';
  // Everything else Claude Code or another agent reads as instructions: skills, commands, agents,
  // agent memory, settings, and other tools' instruction files.
  if (/^\.claude\//i.test(p) || is('GEMINI.md') || is('.cursorrules') || is('.github/copilot-instructions.md') || re('^\\.cursor/rules/').test(p)) return 'knowledge';
  return 'other';
}

// What the file would hold after the tool call: {before, after}, or null when the tool would fail
// anyway (missing file or old_string) and there is nothing to judge but the new text itself.
export function afterEdit(tool, input, absFile) {
  const before = fs.existsSync(absFile) ? readSafe(absFile) : '';
  if (tool === 'Write') return { before, after: String(input.content ?? '').replace(/\r\n/g, '\n') };
  const apply = (text, e) => {
    const o = String(e.old_string ?? ''), n = String(e.new_string ?? '');
    if (!o) return text === '' ? n : null;
    if (!text.includes(o)) return null;
    return e.replace_all ? text.split(o).join(n) : text.replace(o, () => n);
  };
  if (tool === 'Edit') { const after = apply(before, input); return after == null ? null : { before, after }; }
  if (tool === 'MultiEdit') {
    let t = before;
    for (const e of input.edits || []) { t = apply(t, e); if (t == null) return null; }
    return { before, after: t };
  }
  return null;
}

// The new text of a tool call, for the secret check when afterEdit can't tell.
export function newText(tool, input) {
  if (tool === 'Write') return String(input.content ?? '');
  if (tool === 'Edit') return String(input.new_string ?? '');
  if (tool === 'MultiEdit') return (input.edits || []).map((e) => e.new_string ?? '').join('\n');
  if (tool === 'NotebookEdit') return String(input.new_source ?? '');
  return '';
}

// Every line of `after` that is not a line of `before`, frontmatter, headings and fences included:
// what the secret check reads.
export function rawAdded(before, after) {
  const old = new Set(String(before).split(/\r?\n/).map((l) => l.trim()));
  return String(after).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !old.has(l));
}

// Lines of `after` that are not lines of `before` (frontmatter, blanks and headings left out).
export function addedLines(before, after) {
  const old = new Set(stripFrontmatter(before).split('\n').map((l) => l.trim()));
  return stripFrontmatter(after).split('\n').map((l) => l.trim())
    .filter((l) => l && !/^#/.test(l) && !/^```/.test(l) && !old.has(l));
}

export function topFolders(root) {
  try {
    return fs.readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_TOP.has(e.name)).map((e) => e.name).sort();
  } catch { return []; }
}

function isDir(root, p) { try { return fs.statSync(path.join(root, p)).isDirectory(); } catch { return false; } }

// The one folder a rule line is about, or null (none, or several: then it is project-wide).
// Paths in a backtick span with a space are a command ("node scripts/db.mjs fresh"): not a scope.
export function folderOf(root, line) {
  const commandSpans = [...String(line).matchAll(/`([^`]*\s[^`]*)`/g)].map((m) => [m.index, m.index + m[0].length]);
  const inCommand = (i) => commandSpans.some(([a, b]) => i >= a && i < b);
  const found = new Set();
  let pathTokens = 0;
  for (const m of String(line).matchAll(/(?:^|[\s`'"(])((?:\.?[\w@-]+\/)+)[\w.*@-]*/g)) {
    if (inCommand(m.index + 1)) continue;
    pathTokens++;
    const parts = m[1].replace(/\/$/, '').split('/');
    if (['.claude', '.git', 'node_modules'].includes(parts[0])) continue;
    let best = null;
    for (let n = parts.length; n >= 1; n--) { const p = parts.slice(0, n).join('/'); if (isDir(root, p)) { best = p; break; } }
    if (best) found.add(best);
  }
  if (!pathTokens) {
    const tops = topFolders(root);
    const lower = new Map(tops.map((t) => [t.toLowerCase(), t]));
    for (const m of String(line).matchAll(/\b(?:in|under|inside|within)\s+(?:the\s+)?`?([\w-]+)`?|\b`?([\w-]+)`?\s+(?:folder|directory)\b/gi)) {
      const w = (m[1] || m[2] || '').toLowerCase();
      if (lower.has(w)) found.add(lower.get(w));
    }
  }
  if (found.size !== 1) {
    // "server/api" and "server/api/revision.js" name one folder: keep the shortest if all nest.
    const list = [...found].sort((a, b) => a.length - b.length);
    if (list.length > 1 && list.every((f) => f === list[0] || f.startsWith(list[0] + '/'))) return list[0];
    if (list.length > 1) {
      const tops = new Set(list.map((f) => f.split('/')[0]));
      if (tops.size > 1) return null;
    }
    return list.length === 1 ? list[0] : null;
  }
  return [...found][0];
}

// The rule file for a folder or glob: an existing .claude/rules file whose paths: equal it, or a
// new one named after the folder.
export function ruleFileFor(root, glob) {
  const dir = path.join(root, '.claude/rules');
  let files = [];
  try { files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.md')); } catch { /* none yet */ }
  for (const f of files.sort()) {
    const paths = ruleFrontmatter(readSafe(path.join(dir, f))).paths || [];
    if (paths.length === 1 && paths[0] === glob) return { file: `.claude/rules/${f.replace(/\\/g, '/')}`, isNew: false };
  }
  const slug = glob.replace(/\/?\*\*.*$/, '').replace(/[*?{}[\]]/g, '').replace(/\/+$/, '').replace(/[/.]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project';
  let name = `${slug}.md`, n = 2;
  while (files.includes(name)) name = `${slug}-${n++}.md`;
  return { file: `.claude/rules/${name}`, isNew: true };
}

// Every line the plugin wrote (it carries "— who, YYYY-MM-DD"), in all instruction files.
export function provenanceLines(root, { alwaysOnly = false } = {}) {
  const out = [];
  for (const f of instructionFiles(root)) {
    const text = readSafe(path.join(root, f));
    if (alwaysOnly && classify(f, text) !== 'always') continue;
    stripFrontmatterWithOffset(text).lines.forEach(({ n, line }) => { if (PROV.test(line)) out.push({ file: f, line: n, text: line }); });
  }
  return out;
}

// Lines with their 1-based numbers in the file, frontmatter skipped.
export function stripFrontmatterWithOffset(text) {
  const all = String(text).split('\n');
  let start = 0;
  if (all[0] === '---') { const end = all.indexOf('---', 1); if (end > 0) start = end + 1; }
  return { lines: all.slice(start).map((line, i) => ({ n: start + i + 1, line })) };
}

export { instructionFiles };
