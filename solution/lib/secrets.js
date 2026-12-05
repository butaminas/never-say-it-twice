// The secret filter. Nothing the plugin keeps may hold a secret (an .env value, a key, a token), so
// every write goes through redact() first, and the write guards use findSecrets() on what Claude is
// about to write into instruction files.
//
// Three kinds of evidence:
//   1. Values from the project's .env files whose key looks secret or whose value looks random.
//      Matched whole, without a `base64:` prefix, and by any 12-character window (a slice still leaks).
//   2. Known shapes: provider key prefixes, JWTs, PEM private keys, credentials in URLs, bearer
//      tokens, `NAME_TOKEN=value` assignments.
//   3. Long random-looking tokens (high entropy, letters mixed with digits).
// Ordinary values such as DB_PATH=data/app.sqlite or PORT=3000 are not secrets and stay usable.

import fs from 'node:fs';
import path from 'node:path';

export const REMOVED = '[removed]';
const WINDOW = 12;
const SECRET_KEY = /(KEY|TOKEN|SECRET|PASSW|PASS\b|PWD|AUTH|CREDENTIAL|PRIVATE|DSN|COOKIE|SALT|SIGNATURE|CERT)/i;
const TOKEN_CHARS = /[A-Za-z0-9_\-+/=]/;

const SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bbase64:[A-Za-z0-9+/]{16,}={0,2}/g,
];
// Groups: 1 = the part kept, 2 = the secret.
const KEEP_PREFIX = [
  /([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/]{3,})(?=@)/gi,                  // a password inside a URL, before the @
  /(\b(?:Bearer|Basic|Token)\s+)([A-Za-z0-9._~+/=-]{12,})/g,                 // Authorization headers
  /(\b[A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|AUTH|CREDENTIALS?|PRIVATE|DSN)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?)([^\s"'`,;]{8,})/gi,
];

export function entropy(s) {
  const counts = new Map();
  for (const ch of s) counts.set(ch, (counts.get(ch) || 0) + 1);
  let h = 0;
  for (const n of counts.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

// Does this token look like a random secret rather than a word, a path or an identifier?
export function looksRandom(token) {
  const t = token.replace(/^[/=]+|[/=]+$/g, '');
  if (t.length < 20) return false;
  if (t.includes('/') && t.split('/').every((seg) => seg.length < 16)) return false; // a path
  if (/^(\/|~\/|\.\.?\/)/.test(token) && (token.match(/\//g) || []).length >= 2) return false; // an absolute path
  const digits = (t.match(/[0-9]/g) || []).length;
  const upper = /[A-Z]/.test(t), lower = /[a-z]/.test(t);
  if (!digits || !(upper || lower)) return false;
  const h = entropy(t);
  if (digits / t.length >= 0.15 && h >= 3.0) return true;
  return upper && lower && t.length >= 24 && h >= 3.5;
}

function credentialLike(v) {
  if (/^(true|false|null|none|required|optional|enabled|disabled|undefined)$/i.test(v)) return false;
  if (/^(process\.env|env\(|\$\{?|<|\[)/.test(v)) return false; // a reference, not a value
  return /[0-9]/.test(v) || (/[A-Z]/.test(v) && /[a-z]/.test(v)) || v.length >= 16;
}

// --- .env values ---------------------------------------------------------------------------------

const envCache = new Map();

export function parseEnv(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    out.push({ key: m[1], value });
  }
  return out;
}

// Secret values from every .env* file in `root` (not .env.example and friends, which hold no values).
export function envSecrets(root) {
  if (!root) return [];
  let files;
  try { files = fs.readdirSync(root).filter((f) => /^\.env(\..+)?$/.test(f) && !/\.(example|sample|template|dist)$/.test(f)); }
  catch { return []; }
  const stamp = files.map((f) => { try { return f + ':' + fs.statSync(path.join(root, f)).mtimeMs; } catch { return f; } }).join('|');
  const cached = envCache.get(root);
  if (cached && cached.stamp === stamp) return cached.values;
  const values = new Set();
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const { key, value } of parseEnv(text)) {
      if (value.length < 8) continue;
      if (!SECRET_KEY.test(key) && !looksRandom(value) && !/^base64:/.test(value)) continue;
      values.add(value);
      const bare = value.replace(/^base64:/, '');
      if (bare !== value && bare.length >= 8) values.add(bare);
    }
  }
  const list = [...values];
  envCache.set(root, { stamp, values: list });
  return list;
}

// --- finding and redacting -----------------------------------------------------------------------

function expandToken(text, start, end) {
  while (start > 0 && TOKEN_CHARS.test(text[start - 1])) start--;
  while (end < text.length && TOKEN_CHARS.test(text[end])) end++;
  return [start, end];
}

// Returns [{start, end, kind}] sorted, merged.
export function findSecrets(text, { envValues = [] } = {}) {
  const s = String(text);
  const spans = [];
  for (const v of envValues) {
    let i = s.indexOf(v);
    while (i >= 0) { spans.push([i, i + v.length, 'env']); i = s.indexOf(v, i + 1); }
    if (v.length >= WINDOW) {
      for (let k = 0; k + WINDOW <= v.length; k++) {
        const w = v.slice(k, k + WINDOW);
        let j = s.indexOf(w);
        while (j >= 0) { const [a, b] = expandToken(s, j, j + WINDOW); spans.push([a, b, 'env']); j = s.indexOf(w, j + 1); }
      }
    }
  }
  for (const re of SHAPES) for (const m of s.matchAll(re)) spans.push([m.index, m.index + m[0].length, 'shape']);
  KEEP_PREFIX.forEach((re, n) => {
    for (const m of s.matchAll(re)) {
      // For `name = value` in prose ("auth: required"), only a value that looks like a credential counts.
      if (n === 2 && !credentialLike(m[2])) continue;
      if (n === 2 && /^["']?key["']?\s*[:=]/.test(m[1])) continue; // a bare lowercase "key" is usually not a credential
      const start = m.index + m[1].length;
      spans.push([start, start + m[2].length, 'assignment']);
    }
  });
  for (const m of s.matchAll(/[A-Za-z0-9_\-+/=]{20,}/g)) if (looksRandom(m[0])) spans.push([m.index, m.index + m[0].length, 'random']);
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    if (last && sp[0] <= last.end) { last.end = Math.max(last.end, sp[1]); continue; }
    merged.push({ start: sp[0], end: sp[1], kind: sp[2] });
  }
  return merged;
}

export function redact(text, opts) {
  const s = String(text);
  const found = findSecrets(s, opts);
  if (!found.length) return { text: s, removed: 0 };
  let out = '', at = 0;
  for (const f of found) { out += s.slice(at, f.start) + REMOVED; at = f.end; }
  out += s.slice(at);
  return { text: out, removed: found.length };
}

// Redact every string inside a JSON-like value.
export function redactDeep(value, opts) {
  let removed = 0;
  const walk = (v) => {
    if (typeof v === 'string') { const r = redact(v, opts); removed += r.removed; return r.text; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value), removed };
}
