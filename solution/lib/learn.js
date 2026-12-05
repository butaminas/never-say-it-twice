// Learning from what happens in a session, with no model:
//   - an instruction that no longer matches the code (a path moved, a script removed): said at start;
//   - a command whose own output says it was removed, while an instruction still recommends it;
//   - a command that failed and then worked once it was run differently (a step first, a variable
//     set), with no code edited in between: worth a lesson, so the next session doesn't fail again.
// Only hashes and codes are kept between hooks; never a command's output.
import path from 'node:path';
import { scan, describe, removalNotice, linesRecommending } from './stale.js';
import { commands, scriptName } from './shell.js';
import { shortHash } from './store.js';

const P = 'never-say-it-twice: ';

export function staleLines(root, max = 5) {
  let found = [];
  try { found = scan(root); } catch { return null; }
  if (!found.length) return null;
  const lines = found.slice(0, max).map(describe);
  const more = found.length > max ? ` (and ${found.length - max} more)` : '';
  return `${P}some project instructions no longer match the code${more}:\n${lines.map((l) => `- ${l}`).join('\n')}\nUse what the code has now. When a task touches one of these, correct that line in place (keep what it means, change what moved) and tell the person.`;
}

export function removalLine(root, command, output) {
  const notice = removalNotice(output);
  if (!notice) return null;
  const hits = linesRecommending(root, command);
  if (!hits.length) return null;
  const where = hits.slice(0, 3).map((h) => `${h.file} line ${h.line}`).join(', ');
  return `${P}the output says this command was removed or replaced, and ${where} still recommends it. Tell the person, use what replaced it, and correct that line in place (no second line).`;
}

const READERS = new Set(['ls', 'cat', 'grep', 'rg', 'find', 'head', 'tail', 'which', 'type', 'command', 'test', '[', 'diff', 'git', 'echo', 'printf', 'stat', 'file', 'wc', 'curl', 'nsit']);

// The commands of a line, as keys that survive small rewordings: a package script by name, else the
// program and its first argument ("node --test", "go test", "php artisan").
export function commandKeys(line) {
  const keys = new Set();
  for (const c of commands(line)) {
    const base = path.basename(c.argv[0] || '');
    if (!base || READERS.has(base)) continue;
    const s = scriptName(c.argv);
    keys.add(s ? `script:${s === 't' ? 'test' : s}` : [base, ...c.argv.slice(1, 2)].join(' '));
  }
  return [...keys].map((k) => shortHash(k, 10));
}

export function exitCode(error) {
  const m = String(error || '').match(/Exit code (\d+)/);
  return m ? Number(m[1]) : null;
}

// Session bookkeeping, inside updateSession. `turn` must be the current prompt's turn.
export function noteFailure(turn, command, error) {
  const code = exitCode(error);
  if (code === 127 || code === 126 || code === 130 || code === 143) return; // not found, not runnable, interrupted
  const keys = commandKeys(command);
  if (!keys.length) return;
  turn.fails = [...(turn.fails || []), { k: keys, edited: false }].slice(-5);
}

export function noteEdit(turn) {
  for (const f of turn.fails || []) f.edited = true;
}

export function noteSuccess(turn, command) {
  if (!turn.fails || !turn.fails.length) return;
  const keys = new Set(commandKeys(command));
  for (const f of turn.fails) {
    if (!f.edited && f.k.some((k) => keys.has(k))) { turn.lesson = true; return; }
  }
}

export const LESSON_LINE = `${P}a command failed in this turn and then worked once it was run differently (a step first, a variable set), with no code changed in between. If that is how this project works, record it as a lesson with the never-say-it-twice:remember skill, with the reason and without any value from the output, so the next session doesn't hit the same failure. If it was a one-off, say so in one line.`;
