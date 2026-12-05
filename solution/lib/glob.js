// A small glob matcher (no dependencies; the built-in glob helpers print warnings on Node 22).
// Supports **, *, ?, [abc], {a,b}. Paths are relative, with forward slashes.

const cache = new Map();

export function globToRegExp(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let re = '', i = 0, depth = 0;
  let g = glob.replace(/^\.\//, '');
  let tail = '';
  if (/\/\*\*$/.test(g)) { g = g.slice(0, -3); tail = '(?:/.*)?'; } // "dir/**" also matches "dir"
  while (i < g.length) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const atStart = i === 0 || g[i - 1] === '/';
        const atEnd = i + 2 === g.length || g[i + 2] === '/';
        if (atStart && atEnd) { re += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 3 : 2; continue; }
        re += '.*'; i += 2; continue;
      }
      re += '[^/]*'; i++; continue;
    }
    if (c === '?') { re += '[^/]'; i++; continue; }
    if (c === '[') {
      const end = g.indexOf(']', i + 1);
      if (end > i) { re += '[' + g.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = end + 1; continue; }
    }
    if (c === '{') { re += '(?:'; depth++; i++; continue; }
    if (c === '}' && depth) { re += ')'; depth--; i++; continue; }
    if (c === ',' && depth) { re += '|'; i++; continue; }
    re += c.replace(/[.+^${}()|\\]/g, '\\$&');
    i++;
  }
  re += ')'.repeat(depth); // an unclosed {
  // A pattern naming a folder ("server/api" or "server/api/") covers everything under it.
  let rx;
  try { rx = new RegExp('^' + re + (tail || (/[*?\]]$/.test(g) ? '' : '(?:/.*)?')) + '$'); } catch { rx = /(?!)/; } // a glob that can't compile matches nothing
  rx.ok = rx.source !== '(?!)';
  cache.set(glob, rx);
  return rx;
}

export function matches(glob, relPath) {
  const p = String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
  return globToRegExp(glob.replace(/\/+$/, '')).test(p);
}

export function matchesAny(globs, relPath) {
  return (globs || []).some((g) => matches(g, relPath));
}

// Split a comma-separated list of globs, keeping commas inside {a,b} together.
export function splitGlobs(text) {
  const out = []; let cur = '', depth = 0;
  for (const c of String(text)) {
    if (c === '{') depth++;
    if (c === '}' && depth) depth--;
    if (c === ',' && !depth) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim().replace(/^\.\//, '')).filter(Boolean);
}

// A glob I can read as the person meant it: braces and brackets balanced, and it compiles.
export const validGlob = (g) => (g.match(/{/g) || []).length === (g.match(/}/g) || []).length && (g.match(/\[/g) || []).length === (g.match(/]/g) || []).length && globToRegExp(g.replace(/\/+$/, '')).ok;

// {a,b} expanded into plain globs (nested braces too), for git pathspecs and prefix tests.
export function expandBraces(glob) {
  const m = String(glob).match(/^(.*?)\{([^{}]*)\}(.*)$/);
  if (!m) return [glob];
  return m[2].split(',').flatMap((alt) => expandBraces(m[1] + alt + m[3]));
}
