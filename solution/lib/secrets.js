// The secret filter. Nothing the plugin keeps may hold a secret (an .env value, a key, a token), so
// every write goes through redact() first, and the write guards use findSecrets() on what Claude is
// about to write into instruction files.
//
// Three kinds of evidence:
//   1. Values from the project's .env files. A *strong* value (random-looking, base64:, or long and
//      mixed) is matched whole, without a `base64:` prefix, and by any 12-character window (a slice
//      still leaks), everywhere. A *weak* one (a short value under a secret-sounding name, such as
//      DB_PASSWORD=postgres) is matched whole, as a word, in knowledge only: the store, instruction
//      files, skills and auto memory. In ordinary code a word like `postgres` is not a leak.
//   2. Known shapes: provider key prefixes, JWTs, PEM private keys, credentials in URLs, bearer
//      tokens, `NAME_TOKEN=value` assignments.
//   3. Long random-looking tokens (high entropy, letters mixed with digits).
// Ordinary values such as DB_PATH=data/app.sqlite or PORT=3000 are not secrets and stay usable.

import fs from 'node:fs';
import path from 'node:path';

export const REMOVED = '[removed]';
const WINDOW = 12;
const SECRET_WORD = /(?:KEY|TOKEN|TOK|SECRET|PASSWORD|PASSWD|PASSPHRASE|PASS|PWD|PW|PIN|OTP|AUTH|CREDENTIALS?|PRIVATE|DSN|COOKIE|SALT|SIGNATURE|CERT)\d*$/i;
const NOT_SECRET_SUFFIX = /_(?:NAME|PATH|URL|URI|FILE|DIR|TTL|LENGTH|LEN|HEADER|DRIVER|GUARD|HOST|PORT|TYPE|MODE|ENABLED|TIMEOUT|EXPIRY|EXPIRES|ID_FIELD|ALGO|ALGORITHM)$/i;

// Does an .env name say its value is secret? A segment must end with the word: API_KEY, DB_PASS,
// JWT_SECRET, SECRET_KEY_BASE, APIKEY. Not AUTHOR_NAME, SSH_KEY_PATH, SESSION_COOKIE_NAME.
export function secretEnvName(name) {
  if (NOT_SECRET_SUFFIX.test(name)) return false;
  return String(name).split(/[_.]+/).some((seg) => SECRET_WORD.test(seg));
}

// Does a code or config name say its value is secret? The *last* word of the name must be one:
// api_key, apiKey, token, client-secret, DB_PASSWORD. Not tokenizer, Keybinding, author,
// Authorization, authHeaders, password_hash.
const LAST_WORDS = new Set(['key', 'apikey', 'token', 'secret', 'password', 'passwd', 'pwd', 'pass', 'auth', 'credential', 'credentials', 'private', 'dsn']);
export function secretName(name) {
  const words = String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_.-]+/).filter(Boolean);
  const last = (words[words.length - 1] || '').toLowerCase();
  return LAST_WORDS.has(last) && !(words.length === 1 && last === 'key');
}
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
  /(\b(?:Bearer|Basic|Token)\s+)((?=[A-Za-z0-9._~+/=-]*[0-9])[A-Za-z0-9._~+/=-]{12,}|[A-Za-z0-9._~+/=-]{20,})/g, // Authorization headers
  /(\b([A-Za-z][A-Za-z0-9_.-]*)["']?\s*[:=]\s*["']?)([^\s"'`,;]{8,})/g,  // name = value, when the name says secret
];

export function entropy(s) {
  const counts = new Map();
  for (const ch of s) counts.set(ch, (counts.get(ch) || 0) + 1);
  let h = 0;
  for (const n of counts.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

// A segment made of words (CamelCase or acronyms) and short digit groups: a name, not a key.
const CAMEL = /^(?:[A-Z]?[a-z]{2,}|[A-Z]{2,}(?![a-z])|\d{1,4})+$/;
// Words with at most two runs of digits (a year, a version). A hex string like ab3451aef7faed2547…
// can split into "letters" and short digit runs too, but it has many of them, or a long one: random.
const HEX = /^(?=.*\d)(?=.*[a-f])[0-9a-f]{16,}$/i; // 16+ hex digits with letters and digits: a hash or key, not words
const wordLike = (x) => { const runs = x.match(/\d+/g) || []; return CAMEL.test(x) && !HEX.test(x) && runs.length <= 2 && runs.every((r) => r.length <= 8); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Does this token look like a random secret rather than a word, a path, a UUID or an identifier?
// Segments of only letters or only digits (words, dates, ticket numbers) don't count as random.
export function looksRandom(token) {
  const t = String(token).replace(/^[/=]+|[/=]+$/g, '');
  if (t.length < 20 || UUID.test(t)) return false;
  // An absolute path, unless it is a base64 value that happens to start with a slash: a part mixing
  // upper case, lower case and digits (8AFKDjZ1QRQP), or a + or a trailing =, and nothing a path has
  // but base64 doesn't (- _ . ~).
  const blob = (x) => x.length >= 8 && /[a-z]/.test(x) && /[A-Z]/.test(x) && /\d/.test(x);
  if (/^(\/|~\/|\.\.?\/)/.test(token) && (token.match(/\//g) || []).length >= 2 && !(/^[A-Za-z0-9+/]{32,}=*$/.test(token) && (/[+]|=$/.test(token) || token.split('/').some(blob)))) return false;
  if (/^[A-Za-z_][A-Za-z0-9_]*=\d+$/.test(t)) return false; // NAME=number
  const segs = t.split(/[-_/.+=]+/).filter(Boolean);
  if (segs.every(wordLike)) return false; // words and years: AcmeDashboard2026Site, APIKeyV2
  // Letter-only parts don't count (words, names), except non-words in a base64-only value: sOomLRdG.
  const b64 = /^[A-Za-z0-9+/]+=*$/.test(String(token));
  const core = segs.filter((x) => !/^\d+$/.test(x) && (!/^[A-Za-z]+$/.test(x) || (b64 && !wordLike(x)))).join('');
  const words = segs.filter((x) => /^(?:[A-Z]?[a-z]{2,}|[A-Z]{3,})$/.test(x)).length;
  if (core.length < 16 && (words >= 2 || segs.every((x) => x.length < 12))) return false;
  const digits = (t.match(/[0-9]/g) || []).length;
  const upper = /[A-Z]/.test(t), lower = /[a-z]/.test(t);
  if (!(upper || lower)) return false;
  const h = entropy(t);
  if (digits && digits / t.length >= 0.15 && h >= 3.0) return true;
  if (upper && lower && t.length >= 24 && h >= 3.5 && digits > 0) return true;
  // No digit at all: random base64 (1 key in ~50), only in base64's own characters, with a + or / or
  // = padding, and not made of words (app/Http/Controllers/LoginController is a path).
  return upper && lower && t.length >= 32 && h >= 3.5 && /^[A-Za-z0-9+/]+=*$/.test(String(token)) && /[+/]|=$/.test(String(token)) && !segs.every(wordLike);
}

// A strong .env value: one that can't be an ordinary word, wherever it shows up. Random-looking or
// base64: values are *firm* (refused every time); a long value mixing lower case, upper case and
// digits is strong too (separators don't count: acme-prod-uploads-2024 is a name, not a key), unless
// its name says it is a name (S3_BUCKET, APP_REGION).
const NAME_LIKE = /_(?:NAME|BUCKET|REGION|HOST|HOSTNAME|ENV|ENVIRONMENT|URL|URI|PATH|DIR|DOMAIN|ZONE|PROJECT|DATABASE|DB|USER|USERNAME|QUEUE|TOPIC|CHANNEL|TABLE|SCHEMA|INDEX|PREFIX|LABEL|TAG|VERSION)$/i;
export function firmValue(v) { return /^base64:/.test(v) || looksRandom(v); }
export function strongValue(v, key = '') {
  if (firmValue(v)) return true;
  if (v.length < 16 || /[\s/.:]/.test(v) || NAME_LIKE.test(key)) return false;
  return [/[a-z]/, /[A-Z]/, /[0-9]/].every((re) => re.test(v));
}

// Stock development defaults (DB_PASSWORD=postgres): ordinary words in any project, never tracked.
const STOCK = new Set(['postgres', 'postgresql', 'mysql', 'mariadb', 'mongodb', 'redis', 'sqlite', 'root', 'admin', 'administrator', 'password', 'secret', 'changeme', 'localhost', 'database', 'homestead', 'laravel', 'sail', 'guest', 'testing', 'example', 'development', 'production', 'staging', 'docker', 'default']);

// A secret given in words: "the staging DB password is bluefish43", "PIN: 4821", "the API key for
// prod is `abc…`". The value must look like one (a digit, mixed case, or quoted), so "the password is
// required" or "the token is in the vault" are not secrets.
const SAID = /\b(pass(?:word|wd|phrase|code)?|pwd|pin|token|secret|(?:api|access|secret|private|licen[cs]e|deploy)[ _-]?key|credentials?|otp)\b((?:\s+(?:for|of|on|to|in|at)\s+(?:the\s+)?[\w.-]+(?:\s+[\w.-]+)?)?\s*(?:is|was|are|=|:|reads|equals|-)\s*(?:now\s+|still\s+|just\s+|always\s+)?)(["'`]?)([^\s"'`,;()]{3,})\3/gi;
const NOT_VALUE = /^(?:the|a|an|in|on|at|of|for|to|not|no|set|unset|empty|missing|wrong|expired|invalid|valid|required|optional|stored|kept|saved|needed|there|here|same|different|correct|changed|rotated|secret|private|public|ok|fine)$/i;
function saidSecrets(s, spans) {
  for (const m of s.matchAll(SAID)) {
    const v = m[4].replace(/[.!?]+$/, '');
    if (v.length < 3 || NOT_VALUE.test(v) || /^(?:\$|<|\{|process\.env|env\()/.test(v)) continue;
    if (/^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(v) || /^\.env(?:\.\w+)?$/.test(v)) continue; // a variable's name (API_TOKEN), the file: not its value
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\(\))?$/.test(v) || /^[A-Za-z_$][\w$]*\(/.test(v)) continue; // config.apiKey, getToken(): code, not a value
    const quoted = !!m[3];
    const looks = /[0-9]/.test(v) || (/[A-Z]/.test(v) && /[a-z]/.test(v)) || /[^A-Za-z0-9]/.test(v);
    if (!quoted && !looks) continue;
    if (/^pin$/i.test(m[1]) && !/^\d{4,}$/.test(v) && !quoted) continue;
    const at = s.indexOf(v, m.index + m[1].length);
    spans.push([at, at + v.length, 'said']);
  }
}

function credentialLike(v) {
  if (/^(true|false|null|none|required|optional|enabled|disabled|undefined)$/i.test(v)) return false;
  if (/^(process\.env|env\(|\$\{?|<|\[)/.test(v)) return false; // a reference, not a value
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\((?:[^()]*)\)?$/.test(v)) return false; // a call: authHeaders()
  if (/^[a-z_$][A-Za-z_$]*(?:\.[A-Za-z_$][A-Za-z_$]*)+$/.test(v)) return false; // a member: config.apiKey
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
    const q = value.match(/^(['"])(.*?)\1(?:\s+#.*)?$/);
    if (q) value = q[2];
    else value = value.replace(/\s+#.*$/, '');
    out.push({ key: m[1], value });
  }
  return out;
}

const ENV_SKIP = new Set(['node_modules', 'vendor', '.git', 'dist', 'build', '.venv', 'venv', 'target', '.next']);

const ENV_NAME = /^(?:\.env(?:\..+)?|.+\.env|\.envrc)$/;
function envFiles(root) {
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= 40) return;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isFile() && ENV_NAME.test(e.name) && !/\.(example|sample|template|dist)$/.test(e.name) && !/^\.env\.(example|sample|template)/.test(e.name)) out.push(rel);
      else if (e.isDirectory() && depth < 4 && !ENV_SKIP.has(e.name)) walk(rel, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

const stampOf = (root, files) => files.map((f) => { try { return f + ':' + fs.statSync(path.join(root, f)).mtimeMs; } catch { return f; } }).join('|');

// The credential parts of a URL value: its password, its user when there is a password, and the
// values of its query parameters (a password given before the host: the password, and the user
// for the store).
function urlParts(value) {
  const m = String(value).match(/^[a-z][a-z0-9+.-]*:\/\/(?:([^\s:@/]*):([^\s@/]+)@)?[^\s?#]*(?:\?([^\s#]*))?/i);
  if (!m) return { password: null, user: null, query: [] };
  const dec = (x) => { try { return decodeURIComponent(x); } catch { return x; } };
  const query = (m[3] || '').split('&').map((kv) => kv.split('=')).filter(([k, v]) => k && v).map(([k, v]) => ({ key: dec(k), value: dec(v) }));
  return { password: m[2] ? dec(m[2]) : null, user: m[2] && m[1] ? dec(m[1]) : null, query };
}

// Every value of the project's env files with its name, for the stricter lists below.
function envEntries(root) {
  const out = [];
  for (const f of envFiles(root)) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const e of parseEnv(text)) out.push(e);
  }
  return out;
}

const BOOLEANISH = /^(?:true|false|null|none|yes|no|on|off|0|1)$/i;
// A short value under a secret name that is an ordinary lowercase word (DB_PASSWORD=test): too common
// to refuse every sentence holding it; the store still never keeps it in free text it can avoid.
const plainWord = (v) => /^[a-z]{1,7}$/.test(v);

// Values from the project's .env files (root and two levels down; not .env.example and friends),
// as [{value, strong}]. Ordinary settings (paths, ports, URLs without credentials) are left out.
export function envSecrets(root) {
  if (!root) return [];
  const files = envFiles(root);
  const stamp = stampOf(root, files);
  const cached = envCache.get(root);
  if (cached && cached.stamp === stamp) return cached.values;
  const values = new Map();
  const add = (value, strong) => { if (!values.has(value) || strong) values.set(value, strong); };
  for (const f of files) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const { key, value } of parseEnv(text)) {
      const u = urlParts(value);
      if (u.password && u.password.length >= 3 && !STOCK.has(u.password.toLowerCase())) add(u.password, u.password.length >= 8 && strongValue(u.password));
      for (const q of u.query) if (secretEnvName(q.key) && q.value.length >= 3) add(q.value, q.value.length >= 8 && strongValue(q.value));
      if (value.length < 8 || STOCK.has(value.toLowerCase())) continue;
      const strong = strongValue(value, key);
      if (!strong && !secretEnvName(key)) continue;
      if (!strong && /^[a-z][a-z0-9+.-]*:\/\/[^\s:@]+$/i.test(value)) continue; // a URL without credentials
      add(value, strong);
      const bare = value.replace(/^base64:/, '');
      if (bare !== value && bare.length >= 8) add(bare, true);
    }
  }
  const list = [...values].map(([value, strong]) => ({ value, strong, firm: strong && firmValue(value) }));
  const named = new Map(); for (const e of envEntries(root)) named.set(e.value, e.key);
  for (const e of list) e.key = named.get(e.value) || [...named].find(([v]) => v.includes(e.value))?.[1];
  envCache.set(root, { stamp, values: list });
  return list;
}

// What may not go into instruction and memory files: envSecrets, plus every value under a secret
// name however short (ADMIN_PIN=4821, DB_PASSWORD=hunter2), except stock defaults and plain short
// words (DB_PASSWORD=test), and a URL's password.
const guardCache = new Map();
export function guardSecrets(root) {
  if (!root) return [];
  const base = envSecrets(root);
  const stamp = stampOf(root, envFiles(root));
  const cached = guardCache.get(root);
  if (cached && cached.stamp === stamp) return cached.values;
  const seen = new Set(base.map((e) => e.value));
  const values = [...base];
  for (const { key, value } of envEntries(root)) {
    if (value.length < 3 || seen.has(value) || BOOLEANISH.test(value) || STOCK.has(value.toLowerCase()) || plainWord(value)) continue;
    if (!secretEnvName(key)) continue;
    seen.add(value);
    values.push({ value, strong: false, firm: false, key });
  }
  guardCache.set(root, { stamp, values });
  return values;
}

// What the plugin's own store must never hold: stricter again, because the store is kept between
// sessions and a rule there can always be worded without the value. On top of guardSecrets: stock
// values under secret names (DB_PASSWORD=postgres), a URL's user when it has a password, every query
// value, and any value that mixes letters and digits (TOK=a1b2c3d4) unless its name says it is a
// name (AWS_REGION=eu-west-1). Paths, URLs without credentials and plain words stay usable.
const storeCache = new Map();
export function storeSecrets(root) {
  if (!root) return [];
  const base = guardSecrets(root);
  const stamp = stampOf(root, envFiles(root));
  const cached = storeCache.get(root);
  if (cached && cached.stamp === stamp) return cached.values;
  const seen = new Set(base.map((e) => e.value));
  const values = [...base];
  const add = (value, key) => { if (value && value.length >= 3 && !seen.has(value) && !BOOLEANISH.test(value)) { seen.add(value); values.push({ value, strong: false, firm: false, key }); } };
  for (const { key, value } of envEntries(root)) {
    const u = urlParts(value);
    add(u.user, key);
    for (const q of u.query) add(q.value, key);
    const named = secretEnvName(key) || /(?:^|_)(?:LICEN[CS]E|SERIAL)$/i.test(key);
    const mixed = value.length >= 6 && /\d/.test(value) && /[A-Za-z]/.test(value) && !/[/:.\s@]/.test(value) && !NAME_LIKE.test(key);
    if (named && !(plainWord(value) && COMMON.has(value))) add(value, key);
    else if (mixed) add(value, key);
  }
  storeCache.set(root, { stamp, values });
  return values;
}

// Words too common to refuse in any kept rule, even as a password's value (DB_PASSWORD=test).
const COMMON = new Set(['test', 'tests', 'testing', 'dev', 'local', 'demo', 'dummy', 'foo', 'bar', 'user', 'app', 'web', 'api', 'node', 'main', 'docker', 'secret', 'pass']);

// The env names whose values appear in a text, to say which one a refusal is about.
export function envNamesIn(text, values) {
  const s = String(text);
  return [...new Set(values.filter((e) => e.key && findSecrets(s, { envValues: [e], envOnly: true }).length).map((e) => e.key))];
}

// --- finding and redacting -----------------------------------------------------------------------

function expandToken(text, start, end) {
  while (start > 0 && TOKEN_CHARS.test(text[start - 1])) start--;
  while (end < text.length && TOKEN_CHARS.test(text[end])) end++;
  return [start, end];
}

const isTokenChar = (ch) => ch !== undefined && /[A-Za-z0-9_]/.test(ch);
// A value glued to a one-letter flag, as command lines pass passwords: mysql -phunter2, redis-cli -a4821.
const flagGlued = (s, i) => i >= 2 && s[i - 2] === '-' && /[A-Za-z]/.test(s[i - 1]) && !isTokenChar(s[i - 3]) && s[i - 3] !== '-';

// Returns [{start, end, kind}] sorted, merged. envValues: strings (strong) or {value, strong}.
// scope 'knowledge' (default) also matches weak .env values; scope 'code' doesn't.
// kinds: which detectors run ('env', 'shape', 'assignment', 'random'); the guards use it to tell a
// value with provenance (refused every time) from one that only looks random (refused once).
export function findSecrets(text, { envValues = [], scope = 'knowledge', envOnly = false, kinds = null } = {}) {
  const on = (k) => !kinds || kinds.includes(k);
  const s = String(text);
  const spans = [];
  const strong = [], weak = [];
  for (const e of envValues) {
    if (typeof e === 'string') strong.push(e);
    else if (e.strong) strong.push(e.value);
    else weak.push(e.value);
  }
  if (scope === 'knowledge' && on('env')) {
    for (const v of weak) {
      let i = s.indexOf(v);
      while (i >= 0) {
        if ((!isTokenChar(s[i - 1]) || flagGlued(s, i)) && !isTokenChar(s[i + v.length])) spans.push([i, i + v.length, 'env']);
        i = s.indexOf(v, i + 1);
      }
    }
  }
  for (const v of on('env') ? strong : []) {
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
  if (envOnly) return mergeSpans(spans);
  if (on('shape')) for (const re of SHAPES) for (const m of s.matchAll(re)) spans.push([m.index, m.index + m[0].length, 'shape']);
  if (on('said')) saidSecrets(s, spans);
  KEEP_PREFIX.forEach((re, n) => {
    const kind = n === 2 ? 'assignment' : 'shape'; // a URL password or an Authorization header is a shape
    if (!on(kind)) return;
    for (const m of s.matchAll(re)) {
      let value = m[2];
      if (n === 2) {
        // `name = value`: only when the name says secret and the value looks like a credential.
        if (!secretName(m[2])) continue;
        value = m[3];
        if (!credentialLike(value)) continue;
      }
      const start = m.index + m[1].length;
      spans.push([start, start + value.length, kind]);
    }
  });
  if (on('random')) {
    for (const m of s.matchAll(/[A-Za-z0-9_\-+/=]{20,}/g)) {
      if (!looksRandom(m[0])) continue;
      if (/(?:\bsha(?:1|224|256|384|512)[:-]|\bcommit\s+|\brev(?:ision)?\s+)$/i.test(s.slice(Math.max(0, m.index - 12), m.index))) continue; // a digest or a commit
      spans.push([m.index, m.index + m[0].length, 'random']);
    }
  }
  return mergeSpans(spans);
}

function mergeSpans(spans) {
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
