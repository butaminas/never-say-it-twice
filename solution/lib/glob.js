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
  // A pattern naming a folder ("server/api" or "server/api/") covers everything under it.
  const rx = new RegExp('^' + re + (tail || (/[*?\]}]$/.test(g) ? '' : '(?:/.*)?')) + '$');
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
