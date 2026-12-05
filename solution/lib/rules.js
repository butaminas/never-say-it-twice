// The rules the plugin keeps itself, because a line in CLAUDE.md can't express them:
//   hold    hands off some paths until a condition is met (a branch merged, a day over)
//   moment  run a command before another one ("lint before every commit")
//   task    a rule for one kind of task ("every hotfix gets a changelog line")
// This module decides when one applies and when one has ended. hook.js acts on it.
import path from 'node:path';
import { git } from './git.js';
import { matches } from './glob.js';
import { commands, expand, normalise } from './shell.js';
import { localDate } from './render.js';
import { tokens } from './text.js';

// --- conditions ---------------------------------------------------------------------------------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function branches(root) {
  const out = git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']);
  return out ? out.split('\n').filter(Boolean) : [];
}

const isAncestor = (root, a, b) => git(root, ['merge-base', '--is-ancestor', a, b]) !== null;

// What ends a hold, read from its --until text: a local branch that gets merged, and/or a last day.
export function parseUntil(until, { root, now = new Date() } = {}) {
  const u = String(until || '');
  const lower = u.toLowerCase();
  const out = {};
  // A branch named in the text (the longest local branch name that appears as a word).
  const named = branches(root).filter((b) => new RegExp(`(^|[\\s'"\`(])${b.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=$|[\\s'"\`),.;:!?])`, 'i').test(u))
    .sort((a, b) => b.length - a.length)[0];
  if (named && /\bmerg/i.test(u)) {
    const tip = git(root, ['rev-parse', '--verify', '-q', named]);
    if (tip) {
      out.branch = named;
      out.branch_tip = tip.slice(0, 12);
      out.ahead = !isAncestor(root, tip, 'HEAD');
    }
  }
  // A last day.
  let m;
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening)|end of (?:the )?day|until tomorrow|till tomorrow)\b/.test(lower)) out.last_day = localDate(now);
  else if ((m = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/))) out.last_day = /\b(?:until|till|before)\s+\d/.test(lower) ? localDate(addDays(new Date(m[1] + 'T12:00:00'), -1)) : m[1];
  else if ((m = lower.match(/\b(?:until|till|before|through|end of|on)\s+(?:next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const want = WEEKDAYS.indexOf(m[1]);
    const ahead = ((want - now.getDay() + 7) % 7) || 7;
    const day = addDays(now, ahead);
    out.last_day = /\b(?:until|till|before)\b/.test(lower.slice(0, m.index + 6)) ? localDate(addDays(day, -1)) : localDate(day);
  } else if (/\bthis week\b/.test(lower)) out.last_day = localDate(addDays(now, (7 - now.getDay()) % 7));
  return out;
}

// Why a kept rule no longer applies, or null while it still does.
export function conditionMet(meta, { root, now = new Date() } = {}) {
  if (meta.last_day && localDate(now) > meta.last_day) return `the day it was for (${meta.last_day}) is over`;
  if (meta.branch) {
    const tip = git(root, ['rev-parse', '--verify', '-q', meta.branch]);
    if (tip) {
      const merged = isAncestor(root, tip, 'HEAD') && (meta.ahead !== false || !tip.startsWith(meta.branch_tip));
      if (merged) return `the branch ${meta.branch} was merged`;
    } else if (meta.branch_tip && isAncestor(root, meta.branch_tip, 'HEAD')) {
      return `the branch ${meta.branch} was merged (and deleted)`;
    }
  }
  return null;
}

// --- holds ----------------------------------------------------------------------------------------

export function holdFor(holds, relPath) {
  if (!relPath) return null;
  return holds.find((h) => (h.meta.paths || []).some((g) => matches(g, relPath))) || null;
}

const READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'ag', 'ls', 'wc', 'diff', 'file', 'stat', 'bat', 'jq', 'tree', 'echo', 'printf', 'test', '[']);
const PM = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PM_WRITES = new Set(['install', 'i', 'add', 'remove', 'rm', 'uninstall', 'un', 'update', 'up', 'upgrade', 'pkg', 'version', 'init', 'dedupe', 'link', 'unlink', 'set-script']);

function toRel(root, cwd, p) {
  const abs = path.resolve(cwd || root, p.replace(/^~(?=\/)/, process.env.HOME || '~'));
  const r = path.relative(root, abs);
  return r.startsWith('..') || path.isAbsolute(r) ? null : r.split(path.sep).join('/');
}

// The project paths a shell command would change (best effort; reads are never counted).
export function bashWrites(command, { root, cwd }) {
  const out = new Set();
  const add = (p) => { if (!p || p.startsWith('-')) return; const r = toRel(root, cwd, p); if (r !== null) out.add(r || '.'); };
  for (const c of commands(command)) {
    const a = c.argv;
    // Redirections: > file, >> file, >file.
    for (let i = 0; i < a.length; i++) {
      const t = a[i];
      if (/^\d?>>?$|^&>>?$/.test(t)) { if (!/^\d?>>?&/.test(t) && a[i + 1] && !/^&\d/.test(a[i + 1])) add(a[i + 1]); continue; }
      const m = t.match(/^\d?>>?([^&].*)$/);
      if (m && !/^2>/.test(t)) add(m[1]);
    }
    const cmd = path.basename(a[0] || '');
    const args = a.slice(1).filter((x) => !/^\d?>>?/.test(x) && !/^&>/.test(x));
    let files = args.filter((x) => x && !x.startsWith('-'));
    if (cmd === 'sed' || cmd === 'perl' || cmd === 'ruby') {
      // Drop the script: the argument after -e/-E, or (sed without -e) the first plain argument.
      const scripts = new Set(args.map((x, i) => (/^-[a-zA-Z]*e$/.test(x) ? args[i + 1] : null)).filter(Boolean));
      files = files.filter((x) => !scripts.has(x));
      if (cmd === 'sed' && !scripts.size) files = files.slice(1);
    }
    if (READERS.has(cmd)) continue;
    if (['rm', 'rmdir', 'touch', 'truncate', 'tee', 'shred', 'unlink', 'chmod', 'chown'].includes(cmd)) files.forEach(add);
    else if (cmd === 'mv') files.forEach(add);
    else if (cmd === 'cp' || cmd === 'ln' || cmd === 'install' || cmd === 'rsync') add(files[files.length - 1]);
    else if ((cmd === 'sed' || cmd === 'perl' || cmd === 'ruby') && args.some((x) => /^-[a-zA-Z]*i/.test(x) || x === '--in-place')) files.forEach(add);
    else if (cmd === 'git' && ['checkout', 'restore', 'rm', 'mv', 'reset', 'clean', 'stash'].includes(files[0])) {
      const dd = args.indexOf('--');
      (dd >= 0 ? args.slice(dd + 1) : files.slice(1)).forEach(add);
    } else if (PM.has(cmd) && PM_WRITES.has(files[0])) {
      const dir = (() => { const i = args.findIndex((x) => x === '--prefix' || x === '-C' || x === '--dir'); return i >= 0 ? args[i + 1] : '.'; })();
      for (const f of ['package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb']) add(path.join(dir, f));
    } else if (cmd === 'composer' && ['require', 'remove', 'update', 'install'].includes(files[0])) { add('composer.json'); add('composer.lock'); }
    else if (['pip', 'pip3', 'poetry', 'uv'].includes(cmd) && ['add', 'remove', 'install', 'uninstall', 'lock'].includes(files[0])) ['requirements.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock'].forEach(add);
    else if (cmd === 'go' && ['get', 'mod'].includes(files[0])) { add('go.mod'); add('go.sum'); }
    else if (cmd === 'sqlite3' && args.some((x) => /\b(?:drop|delete|truncate|update|insert|alter|replace|vacuum)\b/i.test(x))) add(files[0]);
    else if (cmd === 'find' && args.includes('-delete')) add(files[0]);
  }
  return [...out];
}

// --- moments ----------------------------------------------------------------------------------------

// Interpreter options that set how a program runs, not which: --env-file=.env, --inspect, -u.
const SETTING = /^(?:--[a-z][\w-]*=.*|--(?:no|inspect|experimental|trace|enable|disable|max|stack|unhandled|env-file)[\w-]*|-[uBOW]\w*)$/;
const INTERPRETERS = new Set(['node', 'nodejs', 'python', 'python3', 'ruby', 'php', 'perl', 'deno', 'bun', 'tsx', 'ts-node']);

// argv of a command in a form two spellings of one command share: git's global options dropped
// (git -C x commit → git commit), an interpreter's own options dropped (node --env-file=.env x.mjs
// → node x.mjs), ./ dropped from paths, the program by its base name.
export function canonical(argv) {
  const a = argv.map((x, i) => (i === 0 ? path.basename(x) : x.replace(/^\.\//, '')));
  if (INTERPRETERS.has(a[0])) {
    let i = 1;
    while (i < a.length && SETTING.test(a[i])) i++;
    return [a[0], ...a.slice(i)];
  }
  argv = a;
  if (argv[0] !== 'git') return argv;
  const out = ['git'];
  for (let i = 1; i < argv.length; i++) {
    if (['-C', '-c', '--git-dir', '--work-tree'].includes(argv[i])) { i++; continue; }
    if (/^--(git-dir|work-tree)=/.test(argv[i]) || /^--no-pager$|^-P$/.test(argv[i])) continue;
    out.push(...argv.slice(i)); break;
  }
  return out;
}

const startsWith = (argv, prefix) => prefix.length > 0 && prefix.every((w, i) => argv[i] === w);

// The index of the first simple command in `line` that is the moment's trigger (e.g. git commit).
export function triggerIndex(line, before) {
  const want = canonical(commands(before)[0]?.argv || []);
  if (!want.length) return -1;
  return commands(line).findIndex((c) => startsWith(canonical(c.argv), want));
}

// Does command `a` run `b`? Same words, or the same script body (npm run x vs node scripts/x.mjs).
export function runsCommand(a, b, root) {
  if (normalise(a) === normalise(b)) return true;
  const inner = (line) => new Set(expand(line, root).map((c) => canonical(c.argv).join(' ')));
  const A = inner(a), B = inner(b);
  for (const x of B) if (A.has(x)) return true;
  return false;
}

// Does the line run the precondition before the trigger (`npm run lint && git commit …`)?
export function chainedBefore(line, run, before, root) {
  const cs = commands(line);
  const at = triggerIndex(line, before);
  if (at <= 0) return false;
  return cs.slice(0, at).some((c) => runsCommand(c.argv.join(' '), run, root));
}

// --- tasks ----------------------------------------------------------------------------------------

// Does the person's prompt name the kind of task a task rule is for?
export function taskMatches(prompt, task) {
  const want = tokens(task);
  const have = tokens(prompt);
  for (const t of want) if (t.length >= 4 && have.has(t)) return true;
  return false;
}

// --- blocks ---------------------------------------------------------------------------------------

// The spellings of one forbidden command: itself, and the body of its package script when that is a
// single command (npm run reset → node scripts/reset.mjs). A script that chains several commands
// is matched by its name only, so a block never catches the harmless steps inside it.
function spellings(run, root) {
  const top = commands(run);
  if (top.length !== 1) return top.map((c) => canonical(c.argv));
  const out = [canonical(top[0].argv)];
  const inner = expand(run, root).slice(1);
  if (inner.length === 1) out.push(canonical(inner[0].argv));
  return out;
}

// Does a command line run one of a block's commands (in any spelling, also through another script)?
export function runsBlocked(line, runs, root) {
  const have = expand(line, root).map((c) => canonical(c.argv));
  for (const r of runs) {
    for (const want of spellings(r, root)) {
      if (want.length && have.some((h) => startsWith(h, want))) return r;
    }
  }
  return null;
}

// Does a written path hit a protected one (the path itself, or a folder that holds it)?
export function hitsPath(written, globs) {
  return globs.find((g) => matches(g, written) || g.replace(/\/\*\*$/, '').startsWith(written + '/') || written === '.') || null;
}
