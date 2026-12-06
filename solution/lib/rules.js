// The rules the plugin keeps itself, because a line in CLAUDE.md can't express them:
//   hold    hands off some paths until a condition is met (a branch merged, a day over)
//   moment  run a command before another one ("lint before every commit")
//   task    a rule for one kind of task ("every hotfix gets a changelog line")
// This module decides when one applies and when one has ended. hook.js acts on it.
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { createHash } from 'node:crypto';
import { matches, globToRegExp, expandBraces } from './glob.js';
import { commands, expand, normalise, scriptName, words } from './shell.js';
import { localDate } from './render.js';
import { tokens, STOP } from './text.js';

// --- conditions ---------------------------------------------------------------------------------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// Every branch name git knows here, local or on a remote, with the ref to read it from (local first).
function branchRefs(root) {
  const out = git(root, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']);
  const map = new Map();
  for (const r of (out || '').split('\n').filter(Boolean)) {
    if (r.endsWith('/HEAD')) continue;
    const local = r.startsWith('refs/heads/');
    const name = local ? r.slice(11) : r.replace(/^refs\/remotes\/[^/]+\//, '');
    if (local || !map.has(name)) map.set(name, r);
  }
  return map;
}

// The branch work lands in: origin's default, else main/master/trunk/develop, else the current one.
function defaultBranch(root, names) {
  const h = git(root, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']);
  if (h && names.has(h.replace(/^origin\//, ''))) return h.replace(/^origin\//, '');
  for (const b of ['main', 'master', 'trunk', 'develop']) if (names.has(b)) return b;
  const cur = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return cur && cur !== 'HEAD' ? cur : null;
}

const shortHash = (x, n) => createHash('sha256').update(String(x)).digest('hex').slice(0, n);
const isAncestor = (root, a, b) => git(root, ['merge-base', '--is-ancestor', a, b]) !== null;
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const validDay = (d) => { const x = new Date(d + 'T12:00:00'); return !Number.isNaN(x.getTime()) && localDate(x) === d; };

// What ends a hold, read from its --until text: a branch merged into another, and/or a last day.
export function parseUntil(until, { root, now = new Date() } = {}) {
  const u = String(until || '');
  const lower = u.toLowerCase();
  const out = {};
  if (/\bmerg/i.test(u)) {
    const names = branchRefs(root);
    const said = [...names.keys()].filter((b) => new RegExp(`(^|[\\s'"\`(])${esc(b)}(?=$|[\\s'"\`),.;:!?])`).test(u));
    const intoSaid = (u.match(/\b(?:into|to)\s+(?:the\s+)?[`'"]?([\w./-]+?)[`'"]?(?=$|[\s),.;:!?])/i) || [])[1];
    let into = intoSaid && names.has(intoSaid) ? intoSaid : null;
    const named = said.filter((b) => b !== into).sort((a, b) => b.length - a.length)[0];
    if (named) {
      into = into || defaultBranch(root, names);
      const tip = git(root, ['rev-parse', '--verify', '-q', names.get(named)]);
      const intoTip = into && into !== named ? git(root, ['rev-parse', '--verify', '-q', names.get(into)]) : null;
      if (tip && intoTip) {
        out.branch = named;
        out.into = into;
        out.branch_tip = tip.slice(0, 12);
        out.base = (git(root, ['merge-base', tip, intoTip]) || '').slice(0, 12) || undefined;
        out.ahead = !isAncestor(root, tip, intoTip);
      }
    }
  }
  // A last day.
  let m;
  const today = /\b(?:today|tonight|this (?:morning|afternoon|evening)|end of (?:the )?day)\b/.exec(lower);
  if (/\b(?:until|till) tomorrow (?:evening|night|afternoon|end of (?:the )?day|eod)\b/.test(lower)) out.last_day = localDate(addDays(now, 1));
  else if (/\b(?:until|till) tomorrow\b/.test(lower) || (today && !/\bnot\s+$/.test(lower.slice(0, today.index)))) out.last_day = localDate(now);
  else if ((m = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/))) {
    if (!validDay(m[1])) out.invalid = m[1];
    else out.last_day = /\b(?:until|till|before)\s+\d/.test(lower) ? localDate(addDays(new Date(m[1] + 'T12:00:00'), -1)) : m[1];
  } else if ((m = lower.match(/\b(?:until|till|before|through|end of|on)\s+(?:next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const want = WEEKDAYS.indexOf(m[1]);
    const ahead = ((want - now.getDay() + 7) % 7) || 7;
    const day = addDays(now, ahead);
    out.last_day = /^(?:until|till|before)\b/.test(m[0]) ? localDate(addDays(day, -1)) : localDate(day);
  } else if (/\bthis week\b/.test(lower)) out.last_day = localDate(addDays(now, (7 - now.getDay()) % 7));
  return out;
}

const pathspecs = (globs) => (globs || []).flatMap(expandBraces).map((g) => (/[*?[]/.test(g) ? `:(glob)${g}` : g));

// Merged into `into` (one of its refs): the tip is in it; or every commit of the branch has an
// equal one there (a rebase merge); or the branch changed the held paths and `into` now has them
// exactly as the branch does (a squash merge).
function landed(root, meta, tip, into) {
  if (isAncestor(root, tip, into) && (meta.ahead !== false || !tip.startsWith(meta.branch_tip))) return true;
  const cherry = git(root, ['cherry', into, tip]);
  if (cherry && cherry.split('\n').every((l) => l.startsWith('-'))) return true;
  // Squash: `into` has every file the branch changed (since where it forked, now) exactly as the branch
  // has it, and the change touched the held paths or at least `into` moved. A branch that only took
  // main in (git merge main) changed nothing of its own since the live merge-base.
  const mb = git(root, ['merge-base', into, tip]);
  if (!mb) return false;
  const files = (git(root, ['diff', '--name-only', mb, tip]) || '').split('\n').filter(Boolean);
  if (!files.length || files.length > 500) return false;
  return git(root, ['diff', '--quiet', into, tip, '--', ...files.map((f) => `:(literal)${f}`)]) !== null;
}

function branchMerged(meta, root, cache) {
  if (!meta.into) { // recorded before `into` was kept: compare with HEAD, never while on the branch itself
    const head = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (head === meta.branch) return null;
  }
  const into = meta.into || 'HEAD';
  const list = git(root, ['for-each-ref', '--format=%(refname) %(objectname)', `refs/heads/${meta.branch}`, `refs/remotes/*/${meta.branch}`, ...(meta.into ? [`refs/heads/${into}`, `refs/remotes/*/${into}`] : [])]);
  const rows = (list || '').split('\n').filter(Boolean).map((l) => l.split(' '));
  const isOf = (r, n) => r === `refs/heads/${n}` || new RegExp(`^refs/remotes/[^/]+/${esc(n)}$`).test(r);
  const tips = rows.filter(([r]) => isOf(r, meta.branch)).map(([, o]) => o);
  const intos = meta.into ? rows.filter(([r]) => isOf(r, into)).map(([, o]) => o) : [git(root, ['rev-parse', 'HEAD'])].filter(Boolean);
  if (!intos.length) return null;
  const key = shortHash(`${tips.join(',')}>${intos.join(',')}`, 16); // hashed: raw SHAs look like tokens to the secret filter
  if (cache && cache[meta.id] && cache[meta.id].k === key) return cache[meta.id].r;
  let r = null;
  // The last tip seen (12 characters: a full SHA reads as a token to the secret filter), so a branch
  // that moved and was then deleted is judged by what it held last.
  const tip = tips[0] || (cache && cache[meta.id] && cache[meta.id].t) || meta.branch_tip;
  if (tip && intos.some((i) => landed(root, meta, tip, i))) r = `the branch ${meta.branch} was merged${tips.length ? '' : ' (and deleted)'}`;
  if (cache) cache[meta.id] = { k: key, r, t: String(tip).slice(0, 12) };
  return r;
}

// Why a kept rule no longer applies, or null while it still does. `cache` (optional) keeps the last
// answer per hold for the same branch tips, so an unchanged repo costs one git call.
export function conditionMet(meta, { root, now = new Date(), cache = null } = {}) {
  if (meta.last_day && localDate(now) > meta.last_day) return `the day it was for (${meta.last_day}) is over`;
  if (meta.branch) return branchMerged(meta, root, cache);
  return null;
}

// --- holds ----------------------------------------------------------------------------------------

export function holdFor(holds, relPath) {
  if (!relPath) return null;
  return holds.find((h) => (h.meta.paths || []).some((g) => matches(g, relPath))) || null;
}

const READERS = new Set(['cat', 'less', 'more', 'head', 'tail', 'grep', 'rg', 'ag', 'ls', 'wc', 'diff', 'file', 'stat', 'bat', 'jq', 'tree', 'echo', 'printf', 'test', '[']);
const PM = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const LOCKS = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb'];
const EDITORS = new Set(['ed', 'ex', 'vi', 'vim', 'nvim', 'nano', 'emacs', 'pico', 'micro']);
// What an inline script does that writes a file (node -e, python -c, a heredoc fed to python).
const WRITES_CODE = /\b(?:write\w*|append(?:File)\w*|unlink\w*|rmSync|rmdir\w*|rename\w*|copyFile\w*|truncate\w*|rmtree)\s*\(|\b(?:os|shutil)\.(?:replace|move|remove|rename|copy\w*)\s*\(|\.(?:unlink|rename|rmdir|touch|write_text|write_bytes)\s*\(|\bopen\s*\([^)]*,\s*['"][wax+]|\.write_(?:text|bytes)\b/;

function toRel(root, cwd, p) {
  const abs = path.resolve(cwd || root, p.replace(/^~(?=\/)/, process.env.HOME || '~'));
  const inside = (x) => { const r = path.relative(root, x); return r.startsWith('..') || path.isAbsolute(r) ? null : r.split(path.sep).join('/'); };
  const r = inside(abs);
  if (r !== null) return r;
  // Reached through a symlink: resolve the nearest part that exists.
  let head = abs, tail = '';
  for (let i = 0; i < 40 && head !== path.dirname(head); i++) {
    try { return inside(path.join(fs.realpathSync(head), tail)); } catch { tail = path.join(path.basename(head), tail); head = path.dirname(head); }
  }
  return null;
}

const GLOB = /[*?[{]/;
// A shell glob in an argument, expanded on disk (as the shell would), relative to the root.
function expandGlob(root, here, p) {
  const rel = toRel(root, here, p.split(/[*?[{]/)[0].replace(/[^/]*$/, '') || '.');
  if (rel === null) return [];
  const full = toRel(root, here, '.') ;
  const pattern = path.posix.join(full === null ? '' : full, p).replace(/^\.\//, '');
  let re;
  try { re = globToRegExp(pattern.startsWith('/') ? path.posix.relative(root, pattern) : pattern); } catch { return []; }
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= 2000 || e.name === '.git' || e.name === 'node_modules') continue;
      const r = dir ? `${dir}/${e.name}` : e.name;
      if (re.test(r)) out.push(r);
      else if (e.isDirectory() && depth < 6) walk(r, depth + 1);
    }
  };
  walk(rel, 0);
  return out;
}

// Redirect targets, read quote-aware: > "file", >> 'file', >| file, &> file (not 2>&1, not '>' in quotes).
function redirects(text) {
  const out = [];
  const s = String(text);
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = null; else if (c === '\\' && quote === '"') i++; continue; }
    if (c === "'" || c === '"') { quote = c; continue; }
    if (c === '\\') { i++; continue; }
    if (c !== '>') continue;
    if (s[i - 1] === '<' || s[i - 1] === '-') continue; // <> and -> are not output redirects
    let j = i + 1;
    if (s[j] === '>') j++;
    if (s[j] === '|') j++;
    if (s[j] === '&') { i = j; continue; } // >&2
    while (s[j] === ' ' || s[j] === '\t') j++;
    const w = words(s.slice(j).match(/^(?:'[^']*'|"(?:\\.|[^"\\])*"|[^\s<>|&;])+/)?.[0] || '')[0];
    if (w) out.push(w);
    i = j;
  }
  return out;
}

// The files a patch changes, from its +++/--- lines; '.' when it can't be read.
function patchFilesAt(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return ['.']; }
  const out = new Set();
  for (const m of text.matchAll(/^(?:\+\+\+|---) (?:[ab]\/)?(\S+)/gm)) if (m[1] !== '/dev/null') out.add(m[1]);
  return out.size ? [...out] : ['.'];
}

// Heredoc bodies taken out of a command line (so their lines aren't read as commands), returned apart.
function heredocs(line) {
  const bodies = [];
  const text = String(line).replace(/(<<-?\s*(['"]?)([A-Za-z_]\w*)\2[^\n]*)\n([\s\S]*?)\n[ \t]*\3[ \t]*(?=\n|$)/g, (m, head, q, tag, body) => { bodies.push(body); return head; });
  return { text, bodies };
}

const unquoted = (t) => String(t).replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
const literals = (code) => [...String(code).matchAll(/(['"`])([^'"`\n\s]{1,200})\1/g)].map((m) => m[2]).filter((x) => /[/.]/.test(x) && !/^\.+$/.test(x) && !/^[a-z]+:\/\//i.test(x));
const optValue = (args, names) => { const i = args.findIndex((x) => names.includes(x)); return i >= 0 ? args[i + 1] : null; };

// What a whole-tree git discard writes: only paths with uncommitted changes (DISCARD_ALL: ignored
// files too, as `git clean -x` removes them).
export const DISCARD = ':discard', DISCARD_ALL = ':discard-all';

// The project paths a shell command would change (best effort; reads are never counted). '.' means
// "anything": a whole-tree git discard, a stash.
export function bashWrites(command, { root, cwd }) {
  const out = new Set();
  let here = cwd || root;
  const vars = {};
  const patchFiles = (f) => (f ? patchFilesAt(path.resolve(here, f)) : ['.']);
  const add = (p) => {
    if (!p || p.startsWith('-')) return;
    if (GLOB.test(p)) { for (const r of expandGlob(root, here, p)) out.add(r); return; }
    const r = toRel(root, here, p); if (r !== null) out.add(r || '.');
  };
  const exists = (p) => { if (GLOB.test(p)) return expandGlob(root, here, p).length > 0; try { fs.statSync(path.resolve(here, p)); return true; } catch { return false; } };
  const isDir = (p) => { try { return fs.statSync(path.resolve(here, p)).isDirectory(); } catch { return false; } };
  const { text, bodies } = heredocs(command);
  const cs = commands(text);
  cs.forEach((c, ci) => {
    // for VAR in <words>; do … "$VAR" …: the loop variable stands for its words.
    if (c.argv[0] === 'for' && c.argv[2] === 'in') { vars[c.argv[1]] = c.argv.slice(3); return; }
    const a = c.argv.flatMap((x) => { const m = x.match(/^\$\{?(\w+)\}?$/); return m && vars[m[1]] ? vars[m[1]] : [x]; });
    // … | xargs <writer>: its files are what the commands before it in the pipe named.
    if (/^\s*xargs\b/.test(c.text) && c.op === '|') {
      for (let k = ci - 1; k >= 0; k--) {
        a.push(...cs[k].argv.slice(1).filter((x) => !x.startsWith('-') && exists(x)));
        if (cs[k].op !== '|') break;
      }
    }
    step(c, a);
  });
  return [...out];

  function step(c, a) {
    const cmd = path.basename(a[0] || '');
    if ((cmd === 'cd' || cmd === 'pushd') && a[1] && a[1] !== '-') { here = path.resolve(here, a[1].replace(/^~(?=\/|$)/, process.env.HOME || '~')); return; }
    // Redirections, read from the text with quoted parts taken out (grep '>' is not a redirect).
    for (const t of redirects(c.text)) add(t);
    const args = a.slice(1);
    // Plain arguments: no options, no redirections and their targets (< in, > out, 2>&1).
    let files = args.filter((x, i) => x && !x.startsWith('-') && !/^\d?[<>]|^&>/.test(x) && !/^\d?[<>]{1,2}[|&]?$|^&>>?$/.test(args[i - 1] || ''));
    // Inline scripts and heredocs fed to an interpreter: the paths they name, when they write.
    if (INTERPRETERS.has(cmd) || /^(?:ba|z|da|k)?sh$/.test(cmd)) {
      const code = [optValue(args, ['-e', '-c', '--eval', '-p', '--print', '-E', '-pe', '-ne', '-r']), ...(/<</.test(c.text) ? bodies : [])].filter(Boolean).join('\n');
      const inPlace = (cmd === 'perl' || cmd === 'ruby') && args.some((x) => /^-\w*i/.test(x));
      if (/^(?:ba|z|da|k)?sh$/.test(cmd) && /<</.test(c.text) && !optValue(args, ['-c'])) { for (const b of bodies) for (const w of bashWrites(b, { root, cwd: here })) out.add(w); return; }
      if (code || inPlace) {
        if (code && WRITES_CODE.test(code)) literals(code).forEach(add);
        if (inPlace) files.filter((x) => exists(x)).forEach(add);
        return;
      }
    }
    if (READERS.has(cmd)) return;
    if (cmd === 'sed' || cmd === 'ruby' || cmd === 'awk' || cmd === 'gawk') {
      const inPlace = args.some((x) => /^-[a-zA-Z]*i/.test(x) || x === '--in-place' || x === 'inplace');
      if (inPlace) files.filter((x) => exists(x)).forEach(add);
      return;
    }
    if (['rm', 'rmdir', 'touch', 'truncate', 'tee', 'shred', 'unlink', 'patch'].includes(cmd) || EDITORS.has(cmd)) {
      if (cmd === 'patch' && !files.length) { const src = (c.text.match(/<\s*(\S+)/) || [])[1] || optValue(args, ['-i', '--input']); patchFiles(src).forEach(add); return; }
      (EDITORS.has(cmd) ? files.filter((x) => exists(x)) : files).forEach(add);
    } else if (cmd === 'mv' || cmd === 'cp' || cmd === 'ln' || cmd === 'install' || cmd === 'rsync') {
      const target = files[files.length - 1];
      const srcs = files.slice(0, -1);
      if (target && (isDir(target) || target.endsWith('/'))) srcs.forEach((x) => add(path.join(target, path.basename(x))));
      else add(target);
      if (cmd === 'mv') srcs.forEach(add);
    } else if (cmd === 'find' && (args.includes('-delete') || args.some((x, i) => (x === '-exec' || x === '-execdir') && /^(?:rm|mv|sed|perl|truncate|shred)$/.test(path.basename(args[i + 1] || ''))))) {
      const dir = files[0] || '.';
      const name = optValue(args, ['-name', '-iname', '-path']);
      if (name) { for (const r of expandGlob(root, here, path.posix.join(dir, '**', name))) out.add(r); for (const r of expandGlob(root, here, path.posix.join(dir, name))) out.add(r); }
      else add(dir);
    } else if (cmd === 'dd') {
      args.filter((x) => x.startsWith('of=')).forEach((x) => add(x.slice(3)));
    } else if (cmd === 'curl' || cmd === 'wget') {
      add(optValue(args, ['-o', '--output', '-O', '--output-document']));
    } else if (cmd === 'sort') {
      add(optValue(args, ['-o', '--output']));
    } else if (cmd === 'prettier' || cmd === 'eslint' || cmd === 'stylelint' || cmd === 'black' || cmd === 'ruff' || cmd === 'gofmt' || cmd === 'rustfmt') {
      if (args.some((x) => ['--write', '-w', '--fix', 'format'].includes(x)) || cmd === 'black' || cmd === 'rustfmt') (files.filter((x) => !['format', 'check'].includes(x)).length ? files.filter((x) => !['format', 'check'].includes(x)) : ['.']).forEach(add);
    } else if (cmd === 'git') {
      const gc = a.indexOf('-C');
      if (gc > 0 && a[gc + 1]) here = path.resolve(here, a[gc + 1]);
      if (toRel(root, here, '.') === null) return; // another repository
      const g = canonical(a).slice(1);
      const sub = g[0];
      const rest = g.slice(1);
      const dd = rest.indexOf('--');
      const paths = dd >= 0 ? rest.slice(dd + 1) : null;
      const plain = (skip) => rest.filter((x, i) => !x.startsWith('-') && !skip.includes(rest[i - 1]));
      const discard = (list) => list.forEach((x) => (x === '.' && toRel(root, here, '.') === '' ? out.add(DISCARD) : add(x)));
      if (sub === 'checkout' || sub === 'restore') {
        if (rest.includes('--staged') && !rest.includes('--worktree') && !rest.includes('-W')) return; // the index only
        discard(paths || plain(['-b', '-B', '--orphan', '-s', '--source', '-c']).filter((x) => x === '.' || exists(x)));
      } else if (sub === 'rm' || sub === 'mv') {
        (paths || plain([])).forEach(add);
      } else if (sub === 'reset') {
        if (rest.includes('--hard') || rest.includes('--merge') || rest.includes('--keep')) out.add(DISCARD);
      } else if (sub === 'clean') {
        if (rest.some((x) => /^-\w*f/.test(x) || x === '--force')) {
          const list = paths || plain(['-e', '--exclude']);
          const all = rest.some((x) => /^-\w*[xX]/.test(x));
          if (list.length) list.forEach(add); else out.add(all ? DISCARD_ALL : DISCARD);
        }
      } else if (sub === 'stash') {
        const verb = rest.find((x) => !x.startsWith('-')) || 'push';
        if (['push', 'save'].includes(verb) || rest.every((x) => x.startsWith('-'))) discard(paths && paths.length ? paths : ['.']);
        else if (['pop', 'apply'].includes(verb)) {
          const ref = rest.filter((x) => !x.startsWith('-'))[1];
          const names = git(root, ['stash', 'show', '--name-only', '--include-untracked', ...(ref ? [ref] : [])]);
          if (names === null) add('.'); else names.split('\n').filter(Boolean).forEach((f) => out.add(f));
        }
      } else if (sub === 'apply' || sub === 'am') {
        if (!rest.some((x) => ['--check', '--stat', '--numstat', '--summary', '--cached'].includes(x))) {
          const list = plain(['-p', '--directory', '--exclude', '--include']);
          if (sub === 'apply' && list.length) list.forEach((f) => patchFiles(f).forEach(add)); else add('.');
        }
      }
    } else if (PM.has(cmd)) {
      if (args.some((x) => x === '-g' || x === '--global')) return;
      const dir = optValue(args, ['--prefix', '-C', '--dir', '--cwd']) || '.';
      const words = args.filter((x, i) => !x.startsWith('-') && !['--prefix', '-C', '--dir', '--cwd', '--filter', '-F', '-w', '--workspace'].includes(args[i - 1]));
      const [verb, ...names] = words;
      const manifest = () => { add(path.join(dir, 'package.json')); LOCKS.forEach((f) => add(path.join(dir, f))); };
      if (['install', 'i', 'add'].includes(verb)) { if (names.length) manifest(); else LOCKS.forEach((f) => add(path.join(dir, f))); }
      else if (['remove', 'rm', 'uninstall', 'un', 'update', 'up', 'upgrade', 'dedupe', 'link', 'unlink', 'set-script', 'init'].includes(verb)) manifest();
      else if (verb === 'pkg' && ['set', 'delete', 'fix'].includes(names[0])) add(path.join(dir, 'package.json'));
      else if (verb === 'version' && names.length) manifest();
    } else if (cmd === 'composer' && ['require', 'remove', 'update'].includes(files[0])) { add('composer.json'); add('composer.lock'); }
    else if (cmd === 'composer' && files[0] === 'install') add('composer.lock');
    else if (['pip', 'pip3', 'poetry', 'uv'].includes(cmd) && ['add', 'remove', 'lock'].includes(files[0])) ['requirements.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock'].forEach(add);
    else if (cmd === 'go' && (files[0] === 'get' || (files[0] === 'mod' && ['tidy', 'edit'].includes(files[1])))) { add('go.mod'); add('go.sum'); }
    else if (cmd === 'sqlite3' && args.some((x) => /\b(?:drop|delete|truncate|update|insert|alter|replace|vacuum)\b/i.test(x))) add(files[0]);
  }
}

// --- moments ----------------------------------------------------------------------------------------

// Interpreter options that set how a program runs, not which: --env-file=.env, --inspect, -u.
const SETTING = /^(?:--[a-z][\w-]*=.*|--(?:no|inspect|experimental|trace|enable|disable|max|stack|unhandled|env-file)[\w-]*|-[uBOW]\w*)$/;
const INTERPRETERS = new Set(['node', 'nodejs', 'python', 'python3', 'ruby', 'php', 'perl', 'deno', 'bun', 'tsx', 'ts-node']);

// The command a container runner runs, which is what a rule is about: `sail artisan x` and
// `docker compose exec app php artisan x` both run `php artisan x`. [] when it runs nothing we can name.
const VALUED = new Set(['-u', '--user', '-w', '--workdir', '-e', '--env', '--env-file', '--index', '-f', '--file', '-p', '--project-name']);
function container(a) {
  if (a[0] === 'sail') {
    if (a[1] === 'artisan' || a[1] === 'art') return ['php', 'artisan', ...a.slice(2)];
    return ['php', 'composer', 'node', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'python', 'python3'].includes(a[1]) ? a.slice(1) : null;
  }
  let i;
  if (a[0] === 'docker' && a[1] === 'exec') i = 2;
  else if ((a[0] === 'docker' && a[1] === 'compose') || a[0] === 'docker-compose') {
    i = a[0] === 'docker' ? 2 : 1;
    while (i < a.length && a[i].startsWith('-')) i += VALUED.has(a[i]) ? 2 : 1;
    if (a[i] !== 'exec' && a[i] !== 'run') return null;
    i++;
  } else return null;
  while (i < a.length && a[i].startsWith('-')) i += VALUED.has(a[i]) ? 2 : 1;
  const rest = a.slice(i + 1);
  return rest.length ? rest.map((x, j) => (j === 0 ? path.basename(x) : x)) : [];
}

// argv of a command in a form two spellings of one command share: git's global options dropped
// (git -C x commit → git commit), an interpreter's own options dropped (node --env-file=.env x.mjs
// → node x.mjs), ./ dropped from paths, the program by its base name.
export function canonical(argv) {
  const a = argv.map((x, i) => (i === 0 ? path.basename(x) : x.replace(/^\.\//, '')));
  const inside = container(a);
  if (inside) return inside.length ? canonical(inside) : a;
  if (INTERPRETERS.has(a[0])) {
    let i = 1;
    while (i < a.length && SETTING.test(a[i])) i++;
    return [a[0], ...a.slice(i)];
  }
  argv = a;
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(argv[0])) return argv.filter((x, i) => i === 0 || !/^(?:-s|--silent|-q|--quiet|--loglevel=\w+)$/.test(x));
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
  return commands(heredocs(line).text).findIndex((c) => !c.argv.includes('--dry-run') && startsWith(canonical(c.argv), want));
}

// The simple commands a precondition comes down to (a script's body, expanded), as canonical text.
export function leaves(run, root) {
  const all = expand(run, root);
  const out = all.filter((c, i) => !(all[i + 1] && all[i + 1].viaScript && scriptName(c.argv) === all[i + 1].viaScript));
  return [...new Set(out.map((c) => canonical(c.argv).join(' ')))];
}

// Does command `a` run `b`? Same words, or the same script body (npm run x vs node scripts/x.mjs).
// Does command line `a` run all of `b`? Same words, or every simple command `b` comes down to.
export function runsCommand(a, b, root) {
  if (normalise(a) === normalise(b)) return true;
  const A = new Set(leaves(a, root));
  const B = leaves(b, root);
  return B.length > 0 && B.every((x) => A.has(x));
}

// Does the line run the precondition before the trigger (`npm run lint && git commit …`)?
// Only `&&` counts: with `;` or `||` the trigger runs whether or not the precondition passed.
export function chainedBefore(line, run, before, root) {
  const cs = commands(heredocs(line).text);
  const at = triggerIndex(line, before);
  if (at <= 0) return false;
  if (cs.slice(1, at + 1).some((c) => c.op !== '&&')) return false;
  return runsCommand(cs.slice(0, at).map((c) => c.argv.join(' ')).join(' && '), run, root);
}

// --- tasks ----------------------------------------------------------------------------------------

// Does the person's prompt name the kind of task a task rule is for?
// A word's stem, enough to match "shipping"/"ship", "merging"/"merge", "releases"/"released".
export function stem(w) {
  let x = w.toLowerCase();
  if (x.length > 4 && x.endsWith('ing')) x = x.slice(0, -3);
  else if (x.length > 3 && x.endsWith('ed')) x = x.slice(0, -2);
  else if (x.length > 3 && x.endsWith('es') && /(?:ss|sh|ch|x|z)es$/.test(x)) x = x.slice(0, -2);
  else if (x.length > 2 && x.endsWith('s') && !x.endsWith('ss')) x = x.slice(0, -1);
  if (x.length > 3 && /([bdgklmnprt])\1$/.test(x)) x = x.slice(0, -1); // shipp → ship, cutt → cut
  if (x.length > 3 && x.endsWith('e')) x = x.slice(0, -1);
  return x;
}

const WORD_STOP = new Set([...STOP].filter((w) => !['new', 'add', 'make', 'get', 'use', 'up', 'out', 'down', 'off'].includes(w)));
export function taskWords(text) {
  return String(text).toLowerCase().replace(/[`'’]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !WORD_STOP.has(w) && !/^\d+$/.test(w)).map(stem);
}

// Does the person's prompt name the kind of task a task rule is for? Every word of the task (or of
// one of its other wordings, --also) must be in the prompt; "hot fix" also matches "hotfix".
// A team note's topics (--about 'auth, login, user session'): the phrases that bring it up. A phrase
// of only everyday words ("user", "server", "test") would come up in every session: left out.
const BROAD = new Set(['user', 'users', 'server', 'servers', 'test', 'tests', 'testing', 'app', 'api', 'data', 'code', 'file', 'files', 'page', 'pages', 'config', 'change', 'fix', 'update', 'feature', 'project', 'repo', 'service', 'frontend', 'backend', 'front', 'back', 'end', 'ui', 'side', 'web', 'memory', 'process', 'processes', 'performance', 'cache', 'database', 'db', 'queue', 'job', 'jobs', 'error', 'errors', 'log', 'logs', 'request', 'requests', 'response', 'model', 'models', 'component', 'components', 'environment', 'env']);
let broadStems = null;
const topicCache = new Map();
export function noteTopics(about) {
  const key = String(about || '');
  if (topicCache.has(key)) return topicCache.get(key);
  broadStems = broadStems || new Set([...BROAD].flatMap((w) => taskWords(w)));
  const out = key.split(',').map((p) => p.trim()).filter((p) => p && taskWords(p).some((w) => !broadStems.has(w)));
  if (topicCache.size < 5000) topicCache.set(key, out);
  return out;
}
// Does a prompt, a file path or a command touch one of a note's topics? Paths are split into words
// first (resources/js/pages/auth/LoginForm.vue → auth, login, form).
// subject: a string, or what subjectWords made of it (to split it once for many notes).
export function subjectWords(subject) { return wordSet(String(subject || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2')); }
export function noteMatches(subject, about) {
  const topics = noteTopics(about);
  if (!topics.length || !subject) return false;
  const have = subject instanceof Set ? subject : subjectWords(subject);
  return topics.some((t) => { const want = taskWords(t); return want.length && want.every((w) => have.has(w)); });
}

function wordSet(text) {
  const words = String(text).toLowerCase().replace(/[`'’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const have = new Set(words.map(stem));
  for (let i = 0; i + 1 < words.length; i++) have.add(stem(words[i] + words[i + 1]));
  return have;
}
export function taskMatches(prompt, task, also = '') {
  const have = wordSet(prompt);
  const phrases = [task, ...String(also || '').split(',')].map(taskWords).filter((w) => w.length);
  return phrases.some((want) => want.every((w) => have.has(w)));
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
// One command covers another: the same package script under any manager (npm run x, pnpm x,
// yarn x, npm run-script x), or the same words in order with the options anywhere and in any order
// (git push --force covers git push origin main --force; rm -rf covers rm -fr and rm -r -f).
// A bare program (git, npm, rm) is never a pattern: it would stop every use of the tool.
export const tooBroad = (argv) => argv.length < 2 && !String(argv[0] || '').includes('/');
function covers(have, want) {
  const hs = scriptName(have), ws = scriptName(want);
  if (ws) return hs === ws;
  if (tooBroad(want)) return false;
  if (have[0] !== want[0]) return false;
  const flags = (argv) => new Set(argv.slice(1).filter((x) => /^-/.test(x)).flatMap((x) => (/^-[a-zA-Z]{2,}$/.test(x) ? [...x.slice(1)].map((ch) => '-' + ch) : [x.replace(/=.*$/, '')])));
  const plain = (argv) => argv.slice(1).filter((x) => !/^-/.test(x));
  const hw = plain(have), ww = plain(want);
  let i = 0;
  for (const w of ww) { while (i < hw.length && hw[i] !== w) i++; if (i++ >= hw.length) return false; }
  const hf = flags(have);
  return [...flags(want)].every((f) => hf.has(f));
}

export function runsBlocked(line, runs, root) {
  const have = expand(line, root).map((c) => canonical(c.argv));
  for (const r of runs) {
    for (const want of spellings(r, root)) {
      if (want.length && have.some((h) => covers(h, want))) return r;
    }
  }
  return null;
}

// Does a written path hit a protected one (the path itself, or a folder that holds it)?
// The glob a written path falls under: the path itself, a folder that holds the glob, '.' (anything),
// or a discard when a covered path has uncommitted changes.
export function hitsPath(written, globs, root) {
  if (!globs || !globs.length) return null;
  if (written === '.') return globs[0];
  if (written === DISCARD || written === DISCARD_ALL) return globs.find((g) => root && dirty(root, g, written === DISCARD_ALL)) || null;
  return globs.find((g) => matches(g, written) || expandBraces(g).some((x) => x.replace(/\/\*\*$/, '').startsWith(written + '/'))) || null;
}

function dirty(root, glob, ignored) {
  const out = git(root, ['status', '--porcelain', '--untracked-files=all', ...(ignored ? ['--ignored'] : []), '--', ...pathspecs([glob])]);
  return out === null ? true : out.length > 0; // can't tell: assume it would
}
