// Learning from what happens in a session, with no model:
//   - an instruction that no longer matches the code (a path moved, a script removed): said at start;
//   - a command whose own output says it was removed, while an instruction still recommends it;
//   - a command that failed and then worked once it was run differently (a step first, a variable
//     set), with no code edited in between: worth a lesson, so the next session doesn't fail again.
// Only hashes and codes are kept between hooks; never a command's output.
import path from 'node:path';
import { scan, describe, removalNotice, linesRecommending, isRemovedScript } from './stale.js';
import { commands, scriptName, packageScripts } from './shell.js';
import { shortHash } from './store.js';

const P = 'never-say-it-twice: ';

export function staleLines(root, max = 5) {
  let found = [];
  try { found = scan(root); } catch { return null; }
  if (!found.length) return null;
  const lines = found.slice(0, max).map(describe);
  const more = found.length > max ? ` (and ${found.length - max} more)` : '';
  return `${P}some project instructions no longer match the code${more}:\n${lines.map((l) => `- ${l}`).join('\n')}\nUse what the code has now. When a task touches one of these, correct that line in place (keep what it means, change what moved; keep its ending if it has one, and add none if it hasn't: a person wrote it) and tell the person.`;
}

export function removalLine(root, command, output) {
  let scripts = {};
  try { scripts = packageScripts(root); } catch { /* none */ }
  // The command's own notice, or a script that now only prints that it was removed.
  const removedScript = commands(command).some((c) => { const n = scriptName(c.argv); return n && isRemovedScript(scripts[n]); });
  const notice = removedScript || removalNotice(output, command);
  if (!notice) return null;
  const hits = linesRecommending(root, command);
  if (!hits.length) return null;
  const where = hits.slice(0, 3).map((h) => `${h.file} line ${h.line}`).join(', ');
  return `${P}the output says this command was removed or replaced, and ${where} still recommends it. Tell the person, use what replaced it, and correct that line in place (no second line; add no \`— name, date\` ending to a line that has none: a person wrote it).`;
}

const READERS = new Set(['ls', 'cat', 'grep', 'rg', 'find', 'head', 'tail', 'which', 'type', 'command', 'test', '[', 'diff', 'git', 'echo', 'printf', 'stat', 'file', 'wc', 'curl', 'nsit', 'pwd', 'sed', 'awk', 'jq', 'sort', 'uniq', 'cut', 'tr', 'date', 'whoami', 'env', 'printenv', 'less', 'tree', 'du', 'df', 'ps', 'lsof', 'open', 'man']);
// Shell steps that set up nothing a later run depends on in a way worth a lesson.
const SETUP = new Set(['cd', 'pushd', 'popd', 'export', 'source', '.', 'sleep', 'mkdir', 'true', 'set', 'clear']);
// Programs whose first argument isn't the command: key on one more word.
const TWO = new Set(['npx', 'pnpx', 'bunx', 'go', 'cargo', 'docker', 'docker-compose', 'kubectl', 'dotnet', 'mix', 'bundle', 'poetry', 'uv']);

function keyOf(argv) {
  const base = path.basename(argv[0] || '');
  const s = scriptName(argv);
  if (s) return `script:${s === 't' ? 'test' : s}`;
  const args = argv.slice(1).filter((x) => !x.startsWith('-') || x === '-m');
  const n = TWO.has(base) || (/^python\d*(\.\d+)?$/.test(base) && args[0] === '-m') ? 2 : 1;
  return [base, ...args.slice(0, n)].join(' ');
}

// The commands of a line, as keys that survive small rewordings: a package script by name, else the
// program and its first argument ("node --test", "go test", "php artisan", "python -m pytest").
// Readers and setup steps (cd, export) are left out.
export function commandKeys(line) {
  const keys = new Set();
  for (const c of commands(line)) {
    const base = path.basename(c.argv[0] || '');
    if (!base || READERS.has(base) || SETUP.has(base)) continue;
    if (c.argv.length === 2 && /^(?:-v|-V|--version|version|-h|--help)$/.test(c.argv[1])) continue; // node -v
    keys.add(keyOf(c.argv));
  }
  return [...keys].map((k) => shortHash(k, 10));
}

export function exitCode(error) {
  const m = String(error || '').match(/Exit code (\d+)/);
  return m ? Number(m[1]) : null;
}

// In the line, before the command that failed earlier: a real step (not cd, not a reader), or a
// variable set on that command. That is "run differently".
// echo '{}' > build/manifest.json: a reader whose output goes to a file is a step that writes it.
function redirects(argv) {
  for (let i = 1; i < argv.length; i++) {
    const m = /^1?>>?(.*)$/.exec(argv[i]);
    if (!m) continue;
    const target = m[1] || argv[i + 1] || '';
    if (target && !target.startsWith('&') && target !== '/dev/null') return true;
  }
  return false;
}

function addedStep(line, keys) {
  for (const c of commands(line)) {
    const base = path.basename(c.argv[0] || '');
    if (base && READERS.has(base) && redirects(c.argv)) return true;
    if (!base || READERS.has(base) || SETUP.has(base)) continue;
    if (keys.includes(shortHash(keyOf(c.argv), 10))) return Object.keys(c.env || {}).length > 0;
    return true;
  }
  return false;
}

const lineHash = (line) => shortHash(String(line).replace(/\s+/g, ' ').trim(), 10);

// Session bookkeeping, inside updateSession. `turn` must be the current prompt's turn.
export function noteFailure(turn, command, error, interrupted) {
  const code = exitCode(error);
  // No exit code (a timeout, a stop), interrupted, not found, not runnable, killed: not a lesson.
  if (interrupted || code === null || code === 127 || code === 126 || code === 130 || code === 137 || code === 143) return;
  const keys = commandKeys(command);
  if (!keys.length) return;
  turn.fails = [...(turn.fails || []), { k: keys, h: lineHash(command), edited: false, steps: false }].slice(-5);
}

export function noteEdit(turn) {
  for (const f of turn.fails || []) f.edited = true;
}

// A command that worked. Same command as a failure, and something was done differently: a step run
// in between, a step or variable added in the line. The same line again is a flaky run; a narrower
// run of the same command is not a lesson either.
export function noteSuccess(turn, command) {
  if (!turn.fails || !turn.fails.length) return;
  const keys = commandKeys(command);
  if (!keys.length) {
    if (commands(command).some((c) => redirects(c.argv))) for (const f of turn.fails) f.steps = true;
    return;
  }
  for (const f of turn.fails) {
    if (f.edited) continue;
    if (f.k.some((k) => keys.includes(k))) {
      if (f.steps || (lineHash(command) !== f.h && addedStep(command, f.k))) { turn.lesson = true; return; }
    } else f.steps = true;
  }
}

// A failure the exit code doesn't show: the command was piped into a filter (… | tail), so the shell
// reports the filter's success, but the output carries a test runner's or a crash's failure summary.
const PIPED = /\|\s*(?:tail|head|grep|egrep|rg|less|more|cat|tee|sed|awk|cut|sort|uniq|wc)\b/;
const FAILED = [
  /^\s*(?:#|ℹ)\s*fail\s+[1-9]/m,                         // node --test
  /\bTests?:\s+(?:\d+ \w+, )*[1-9]\d* failed\b/,          // jest, vitest
  /^(?:=+ )?.*\b[1-9]\d* (?:failed|failing)\b/m,           // pytest, mocha
  /^npm (?:ERR!|error) /m,
  /^\w*(?:Error|Exception)\b.*\n\s+at \S/m,                 // an uncaught error with its stack
  /^(?:FAIL|---\s*FAIL:?)\s/m, /^FAIL$/m,                     // go test, jest's FAIL <file>
  /^(?:FAILURES!|ERRORS!)$/m, /^\s*(?:FAIL|⨯|✗)\s+Tests\\/m,     // phpunit, pest
  /^Traceback \(most recent call last\):/m,                // python
  /^test result: FAILED\b/m, /^error(?:\[E\d+\])?: /m,        // cargo
  /\b[1-9]\d* examples?, [1-9]\d* failures?\b/,            // rspec
  /^make(?:\[\d+\])?: \*\*\* /m,                             // make
];
export function maskedFailure(command, output) {
  return PIPED.test(String(command)) && FAILED.some((re) => re.test(String(output || '')));
}

export const LESSON_LINE = `${P}a command failed in this turn and then worked once it was run differently (a step first, a variable set), with no code changed in between. If that is how this project works, record it as a lesson with the never-say-it-twice:remember skill, with --failed '<the command that failed>': the step, and the command it must come before, as a plain rule with no condition the next session can't check (not "on a fresh checkout"), with the reason and without any value from the output, so the next session doesn't hit the same failure. If it was a one-off, say so in one line.`;
