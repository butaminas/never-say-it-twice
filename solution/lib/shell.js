// Just enough shell parsing to tell what a Bash tool call runs: split into simple commands, strip
// leading VAR=value assignments and wrappers, and resolve package-manager scripts to their bodies.
import fs from 'node:fs';
import path from 'node:path';

// Split a command line into simple commands, keeping the operator that joined each to the previous.
export function splitCommands(line) {
  const out = [];
  let cur = '', quote = null, op = null;
  const s = String(line);
  const push = (nextOp) => { if (cur.trim()) out.push({ text: cur.trim(), op }); cur = ''; op = nextOp; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { cur += c; if (c === quote && s[i - 1] !== '\\') quote = null; continue; }
    if (c === "'" || c === '"') { quote = c; cur += c; continue; }
    if (c === '\\' && i + 1 < s.length) { cur += c + s[++i]; continue; }
    const two = s.slice(i, i + 2);
    if (two === '&&' || two === '||') { push(two); i++; continue; }
    if (c === ';' || c === '\n') { push(';'); continue; }
    if (c === '|' && cur.endsWith('>')) { cur += c; continue; } // >| is a redirect, not a pipe
    if (c === '|') { push('|'); continue; }
    if (c === '&') { push('&'); continue; }
    if ((c === '(' || c === ')') && !cur.trim()) continue; // subshell parentheses
    if (c === ')' && (cur.match(/\(/g) || []).length <= (cur.match(/\)/g) || []).length) continue; // closes a subshell opened earlier
    cur += c;
  }
  push(null);
  return out;
}

// Shell words, with quotes removed.
export function words(text) {
  const out = [];
  let cur = '', quote = null, has = false;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) { if (c === quote) quote = null; else if (c === '\\' && quote === '"' && i + 1 < s.length) cur += s[++i]; else cur += c; continue; }
    if (c === "'" || c === '"') { quote = c; has = true; continue; }
    if (c === '\\' && i + 1 < s.length) { cur += s[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}

const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'time', 'nice', 'xargs', 'npx', 'pnpx', 'bunx']);

// argv of a simple command without leading assignments and wrappers; env holds the assignments.
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '{', '!', 'time']);
const ENDS = new Set(['done', 'fi', '}', 'esac', 'then', 'do', 'else']);

export function simple(text) {
  let argv = words(text);
  const env = {};
  for (;;) {
    while (argv.length && KEYWORDS.has(argv[0])) argv = argv.slice(1);
    if (argv.length === 1 && ENDS.has(argv[0])) argv = [];
    if (argv.length && argv[argv.length - 1] === '}') argv = argv.slice(0, -1);
    while (argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) {
      const [k, v] = argv[0].split(/=(.*)/s); env[k] = v; argv = argv.slice(1);
    }
    if (argv.length && WRAPPERS.has(argv[0])) { argv = argv.slice(1); while (argv.length && /^-/.test(argv[0])) argv = argv.slice(1); continue; }
    break;
  }
  return { argv, env };
}

// Every simple command a line runs, including the inside of `sh -c "..."` / `bash -c '...'`.
export function commands(line, depth = 0) {
  const out = [];
  for (const seg of splitCommands(line)) {
    const { argv, env } = simple(seg.text);
    if (!argv.length) continue;
    const base = path.basename(argv[0]);
    if (depth < 3 && /^(ba|z|da|k)?sh$/.test(base)) {
      const i = argv.indexOf('-c');
      if (i >= 0 && argv[i + 1]) { out.push(...commands(argv[i + 1], depth + 1)); continue; }
    }
    out.push({ argv, env, text: seg.text, op: seg.op });
  }
  return out;
}

const PMS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PM_BUILTINS = new Set(['install', 'i', 'ci', 'add', 'remove', 'rm', 'uninstall', 'update', 'up', 'exec', 'x', 'dlx', 'init', 'create', 'publish', 'pack', 'link', 'audit', 'outdated', 'list', 'ls', 'why', 'config', 'set', 'get', 'pkg', 'version', 'view', 'info', 'login', 'logout', 'cache', 'help', 'prune', 'dedupe', 'rebuild', 'fund', 'doctor', 'whoami', 'search', 'outdated']);

// The package.json script a command runs, or null: `npm run x`, `npm test`, `yarn x`, `pnpm x`.
export function scriptName(argv) {
  if (!argv.length || !PMS.has(path.basename(argv[0]))) return null;
  const rest = argv.slice(1).filter((a, i, all) => !(a.startsWith('-') && i < all.indexOf(all.find((x) => !x.startsWith('-')))));
  const first = rest.find((a) => !a.startsWith('-'));
  if (!first) return null;
  if (first === 'run' || first === 'run-script') {
    const name = rest.slice(rest.indexOf(first) + 1).find((x) => !x.startsWith('-'));
    return name || null;
  }
  if (['test', 't', 'start', 'stop', 'restart'].includes(first)) return first === 't' ? 'test' : first;
  if (path.basename(argv[0]) !== 'npm' && !PM_BUILTINS.has(first)) return first;
  return null;
}

export function packageScripts(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {}; } catch { return {}; }
}

// The commands a line runs, with package scripts expanded to their bodies (one level per script,
// up to a few levels), each tagged with the script it came from.
export function expand(line, root, depth = 0) {
  const scripts = root ? packageScripts(root) : {};
  const out = [];
  for (const c of commands(line)) {
    out.push(c);
    const name = scriptName(c.argv);
    if (name && depth < 4 && typeof scripts[name] === 'string') {
      for (const inner of expand(scripts[name], root, depth + 1)) out.push({ ...inner, viaScript: inner.viaScript || name });
    }
  }
  return out;
}

// A normalised form for comparing two runs of "the same" command: no assignments, single spaces.
export function normalise(line) {
  return commands(line).map((c) => c.argv.join(' ')).join(' && ');
}
