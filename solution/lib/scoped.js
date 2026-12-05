// Folder rules reach Claude when it works there through the shell. Claude Code loads a rule file with
// `paths:` only when a matching file is read with the Read tool; `cat`, `sed -i` or a python edit in
// that folder never loads it. So when a Bash command names a path a rule covers, the rule's text is
// handed over once per session, before the command runs.
import fs from 'node:fs';
import path from 'node:path';
import { ruleFrontmatter, readSafe } from './instructions.js';
import { matches } from './glob.js';
import { bashWrites } from './rules.js';

const MAX = 2000;

function ruleFiles(root) {
  const out = [];
  const walk = (rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= 200) return;
      if (e.isDirectory() && depth < 3) walk(`${rel}/${e.name}`, depth + 1);
      else if ((e.isFile() || e.isSymbolicLink()) && e.name.endsWith('.md')) out.push(`${rel}/${e.name}`);
    }
  };
  walk('.claude/rules', 0);
  return out;
}

export function scopedRules(root) {
  const out = [];
  for (const file of ruleFiles(root)) {
    const text = readSafe(path.join(root, file)).replace(/\r\n/g, '\n');
    const fm = ruleFrontmatter(text);
    if (!fm.paths || !fm.paths.length) continue;
    const body = text.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();
    if (body) out.push({ file, paths: fm.paths, body });
  }
  return out;
}

// Project paths a command line names (read or written), relative to the root. Globs are cut at the
// first wildcard: `server/api/*.js` names `server/api/`.
export function namedPaths(command, { root, cwd }) {
  const out = new Set();
  for (const m of String(command).matchAll(/(?:^|[\s'"`=(,:])((?:\.{1,2}\/|\/)?[\w.@-]+(?:\/[\w.*?@{},-]*)+|[\w-]+\.\w{1,6})(?=$|[\s'"`),;:|&>])/g)) {
    let p = m[1].split(/[*?{]/)[0];
    if (!p || /^\w+:\/\//.test(p)) continue;
    const abs = path.resolve(cwd || root, p);
    const r = path.relative(root, abs);
    if (r && !r.startsWith('..') && !path.isAbsolute(r)) out.add(r.split(path.sep).join('/').replace(/\/$/, ''));
  }
  try { for (const w of bashWrites(command, { root, cwd })) if (!w.startsWith(':') && w !== '.') out.add(w); } catch { /* not parsed */ }
  return [...out];
}

const covers = (glob, rel) => matches(glob, rel) || matches(glob, rel + '/x') || glob.replace(/\/\*\*$/, '').startsWith(rel + '/');

// The folder rules a command touches that this session hasn't been given yet.
export function scopedFor(command, { root, cwd, told = [] }) {
  const named = namedPaths(command, { root, cwd });
  if (!named.length) return [];
  return scopedRules(root).filter((r) => !told.includes(r.file) && r.paths.some((g) => named.some((n) => covers(g, n) && !n.startsWith('.claude/'))));
}

export function scopedText(rules) {
  const parts = rules.map((r) => `From ${r.file} (for ${r.paths.join(', ')}):\n${r.body.length > MAX ? r.body.slice(0, MAX) + '\n…' : r.body}`);
  return `never-say-it-twice: this command works where the project has folder rules. Claude Code loads them only when a file there is opened with Read, so here they are. Follow them for this work:\n\n${parts.join('\n\n')}`;
}
