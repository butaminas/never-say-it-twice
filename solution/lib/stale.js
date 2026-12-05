// Finds instruction lines that no longer match the code: a path that was moved or deleted, or a
// package script that was removed or now only prints a "removed" notice. Runs at session start.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { instructionFiles, readSafe } from './instructions.js';
import { commands, scriptName, packageScripts } from './shell.js';

const PATHISH = /(?:^|[\s(`'"])((?:\.{1,2}\/)?[\w@.+-]+(?:\/[\w@.+-]+)+\/?)(?=$|[\s)`'",;:!?]|\.(?:\s|$))/g;
const FILEISH = /(?:^|[\s(`'"])([\w@+-]+\.(?:js|mjs|cjs|ts|tsx|jsx|vue|py|php|go|rb|rs|java|kt|json|ya?ml|toml|md|sql|sh|css|scss|html))(?=$|[\s)`'",;:!?]|\.(?:\s|$))/g;
const ALREADY_SAYS = /\b(no longer|removed|gone|deleted|replaced|instead of|used to)\b/i;
const REMOVED_WORDS = /\b(removed|deprecated|no longer (exists|available|supported|used)|has moved|was moved|use .{1,60} instead)\b/i;

function looksLikePlaceholder(p) { return /[*<>{}$]|NNN|xxx|\.\.\.|^https?:|:\/\//i.test(p); }

// References on one line: paths, and package scripts named as commands.
export function references(line) {
  const refs = [];
  for (const m of line.matchAll(PATHISH)) {
    m[1] = m[1].replace(/[.,:;!?]+$/, '');
    const p = m[1].replace(/\/$/, '');
    if (!looksLikePlaceholder(p) && !p.startsWith('/') && !/^\d+(\/\d+)+$/.test(p)) refs.push({ type: 'path', ref: m[1] });
  }
  for (const m of line.matchAll(FILEISH)) if (!looksLikePlaceholder(m[1])) refs.push({ type: 'file', ref: m[1] });
  for (const code of line.matchAll(/`([^`]+)`/g)) {
    for (const c of commands(code[1])) {
      const r = scriptRef(c.argv);
      if (r) refs.push({ type: 'script', ref: r.name, explicit: r.explicit, text: c.argv.join(' ') });
    }
  }
  const seen = new Set();
  return refs.filter((r) => { const k = r.type + ':' + r.ref; if (seen.has(k)) return false; seen.add(k); return true; });
}

// The package script a documented command names, and whether it can only be a script (`npm run x`,
// `pnpm run x`, `npm test`). `pnpm tsc` may run a binary; `pnpm -r build`, `pnpm --filter ui build`
// and `yarn workspace ui dev` run in other packages: not checked against this one.
const OTHER_PACKAGE = new Set(['-r', '--recursive', '--filter', '-F', '-w', '--workspace', '--workspaces', '-ws', '--prefix', '-C', '--dir', '--cwd', 'workspace', 'workspaces']);
function scriptRef(argv) {
  const name = scriptName(argv);
  if (!name) return null;
  if (argv.some((a) => OTHER_PACKAGE.has(a) || /^--(?:filter|workspace|prefix|dir|cwd)=/.test(a))) return null;
  const explicit = argv.includes('run') || argv.includes('run-script') || name === 'test';
  if (name === 'start' && !explicit) return null; // npm start runs server.js without a script
  return { name, explicit };
}

// The scripts of the package an instruction file belongs to: the nearest package.json at or above it.
function scriptsFor(root, file, cache) {
  let dir = path.dirname(file);
  for (;;) {
    const pj = path.join(root, dir, 'package.json');
    if (!cache.has(pj)) cache.set(pj, fs.existsSync(pj) ? (() => { try { return JSON.parse(fs.readFileSync(pj, 'utf8')).scripts || {}; } catch { return {}; } })() : null);
    if (cache.get(pj)) return cache.get(pj);
    if (dir === '.' || dir === '' || dir === '/') return null;
    dir = path.dirname(dir);
  }
}

// A script that only prints something (no real work) and says it was removed or replaced.
export function isRemovedScript(body) {
  if (typeof body !== 'string' || !REMOVED_WORDS.test(body)) return false;
  const cmds = commands(body);
  return cmds.length > 0 && cmds.every(({ argv }) => {
    const b = path.basename(argv[0] || '');
    return ['echo', 'printf', 'exit', 'true', 'false', ':', '>&2'].includes(b) ||
      (b === 'node' && ['-e', '-p', '--eval', '--print'].includes(argv[1]));
  });
}

function exists(root, base, rel) {
  const clean = rel.replace(/\/$/, '');
  return [path.join(root, clean), path.join(root, base, clean)].some((p) => fs.existsSync(p));
}

// Where a deleted path went: the commit that removed it, and the rename git saw there.
export function findMove(root, rel) {
  const clean = rel.replace(/^\.\//, '').replace(/\/$/, '');
  const sha = git(root, ['log', '-1', '--format=%H', '--no-renames', '--diff-filter=D', '--', clean], { timeout: 2000 });
  if (!sha) return null;
  const show = git(root, ['show', '-M30%', '--name-status', '--format=', sha], { timeout: 2000 }) || '';
  const added = [];
  for (const line of show.split('\n')) {
    const [st, from, to] = line.split('\t');
    if (/^R\d*/.test(st || '') && from === clean) return { to, commit: sha.slice(0, 7) };
    if (/^R\d*/.test(st || '') && from && from.startsWith(clean + '/')) return { to: to.slice(0, to.length - (from.length - clean.length)), commit: sha.slice(0, 7) };
    if (st === 'A' && from) added.push(from);
  }
  // Rewritten while moved (git sees a delete and an add): one added file of the same kind, under the same top folder (or with the same name), is the move.
  const top = (x) => x.split('/')[0];
  const same = added.filter((a) => path.extname(a) === path.extname(clean) && (path.basename(a) === path.basename(clean) || top(a) === top(clean)));
  if (same.length === 1 && fs.existsSync(path.join(root, same[0]))) return { to: same[0], commit: sha.slice(0, 7), probable: true };
  return { to: null, commit: sha.slice(0, 7) };
}

const exportedNames = (text) => new Set([...String(text).matchAll(/\b(?:function\*?|class|const|let|var|def|func|fn)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));

// For identifiers named on the line (`formatWhen()`), what they are called in the moved file.
function renamedIdentifiers(root, line, move, oldRel) {
  const ids = [...line.matchAll(/`([A-Za-z_$][\w$]*)(?:\(\))?`/g)].map((m) => m[1]);
  if (!ids.length || !move.to) return [];
  const now = readSafe(path.join(root, move.to));
  const before = git(root, ['show', `${move.commit}^:${oldRel}`], { timeout: 2000 }) || '';
  const oldNames = exportedNames(before), newNames = exportedNames(now);
  const added = [...newNames].filter((n) => !oldNames.has(n));
  const out = [];
  for (const id of ids) {
    if (now.includes(id)) continue;
    if (oldNames.has(id) && added.length === 1) out.push({ from: id, to: added[0] });
    else if (oldNames.has(id)) out.push({ from: id, to: null });
  }
  return out;
}

// Scan every instruction file. Returns [{file, line, text, kind, ref, to, note}].
export function scan(root, { maxRefs = 200, budgetMs = 3000 } = {}) {
  const findings = [];
  const deadline = Date.now() + budgetMs; // git history lookups stop here: a slow scan must not eat the session start
  const pkgCache = new Map();
  let checked = 0;
  for (const file of instructionFiles(root)) {
    const base = path.dirname(file);
    const scripts = scriptsFor(root, file, pkgCache);
    const lines = readSafe(path.join(root, file)).split('\n');
    let inFence = false;
    lines.forEach((text, i) => {
      if (/^\s*```/.test(text)) { inFence = !inFence; return; }
      if (/^---\s*$/.test(text) || REMOVED_WORDS.test(text) || ALREADY_SAYS.test(text)) return; // frontmatter fences; lines that already say it
      for (const r of references(text)) {
        if (++checked > maxRefs) return;
        if (r.type === 'script') {
          if (!scripts) continue;
          if (!(r.ref in scripts)) { if (r.explicit) findings.push({ file, line: i + 1, text, kind: 'script-missing', ref: r.text }); }
          else if (isRemovedScript(scripts[r.ref])) findings.push({ file, line: i + 1, text, kind: 'script-removed', ref: r.text });
          continue;
        }
        if (r.type === 'file' && !text.includes('/' + r.ref) && exists(root, base, r.ref)) continue;
        if (r.type === 'file') continue; // a bare file name without a folder: too ambiguous to call stale
        if (exists(root, base, r.ref)) continue;
        if (Date.now() > deadline) continue;
        const move = findMove(root, r.ref);
        if (!move) continue; // never existed in git history: probably not a path at all
        const ids = move.to ? renamedIdentifiers(root, text, move, r.ref.replace(/^\.\//, '').replace(/\/$/, '')) : [];
        findings.push({ file, line: i + 1, text, kind: move.to ? 'moved' : 'deleted', ref: r.ref, to: move.to, commit: move.commit, probable: !!move.probable, ids });
      }
    });
  }
  return findings;
}

// One factual line per finding. Every line says "removed", "moved" or "deleted", so it never reads
// as a recommendation of the old thing.
export function describe(f) {
  const where = `${f.file} line ${f.line}`;
  if (f.kind === 'script-removed') return `${where}: \`${f.ref}\` was removed — the script now only prints a notice saying so.`;
  if (f.kind === 'script-missing') return `${where}: \`${f.ref}\` was removed — package.json has no such script.`;
  if (f.kind === 'deleted') return `${where}: \`${f.ref}\` was deleted in commit ${f.commit}.`;
  let s = `${where}: \`${f.ref}\` was ${f.probable ? 'probably ' : ''}moved to \`${f.to}\` (commit ${f.commit})`;
  const ren = (f.ids || []).map((x) => x.to ? `\`${x.from}\` is now \`${x.to}\`` : `\`${x.from}\` no longer exists there`);
  if (ren.length) s += '; ' + ren.join(', ');
  return s + '.';
}

// --- at run time: a command's own output says it is gone ----------------------------------------

const NOTICE = /\b(has been removed|was removed|is removed|no longer (exists|available|supported|works)|is deprecated|has been deprecated|has been renamed|was renamed|has moved|use [`'"]?[^\n`'"]{1,60}[`'"]? instead)\b/i;

// The notice line in a command's output, if the output says the command was removed or replaced.
// A line of the output saying the command that ran was removed or replaced. Runtime and package
// manager warnings (`(node:123) DeprecationWarning`, `npm warn deprecated`) are about something else,
// and the notice must name the command: its script, or its program and first argument.
const NOISE = /^\s*(?:npm (?:warn|WARN|notice)|\(node:\d+\)|\[?DEP\d+|DeprecationWarning|warning |WARN |\s*[✔✖✓✗#]|ok \d|not ok \d)/;
export function removalNotice(output, commandLine = '') {
  const names = new Set();
  for (const c of commands(commandLine)) {
    const n = scriptName(c.argv);
    if (n) names.add(n);
    const base = path.basename(c.argv[0] || '');
    if (!n && base) { names.add(base); if (c.argv[1] && !c.argv[1].startsWith('-')) names.add(c.argv[1]); }
  }
  const named = (line) => [...names].some((n) => new RegExp(`(^|[\\s\`'":])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s\`'":,.])`).test(line));
  for (const line of String(output || '').split('\n').slice(0, 40)) {
    if (line.length >= 300 || NOISE.test(line) || !NOTICE.test(line)) continue;
    if (!commandLine || named(line)) return line.trim();
  }
  return null;
}

// Instruction lines that tell Claude to run this command (by script name or the same words).
export function linesRecommending(root, commandLine) {
  const want = new Set();
  for (const c of commands(commandLine)) {
    const name = scriptName(c.argv);
    want.add(name ? 'script:' + name : 'cmd:' + c.argv.slice(0, 3).join(' '));
  }
  const hits = [];
  for (const file of instructionFiles(root)) {
    readSafe(path.join(root, file)).split('\n').forEach((text, i) => {
      if (REMOVED_WORDS.test(text)) return;
      for (const code of text.matchAll(/`([^`]+)`/g)) {
        for (const c of commands(code[1])) {
          const name = scriptName(c.argv);
          const key = name ? 'script:' + name : 'cmd:' + c.argv.slice(0, 3).join(' ');
          if (want.has(key)) { hits.push({ file, line: i + 1, text }); return; }
        }
      }
    });
  }
  return hits;
}
