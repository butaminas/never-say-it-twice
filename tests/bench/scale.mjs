// How the hooks scale with years of memories: a team repo holding N memories across 40 projects
// (most of them ended, as they would be after years), plus this project's own. Prints the time per
// hook call and how many characters the hooks put into Claude's context.
//   node tests/bench/scale.mjs [N ...]     (default: 0 1000 5000 20000)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { project, session, git } from '../unit/flow.mjs';
import { tmpdir } from '../unit/helpers.mjs';
import { serialize } from '../../solution/lib/frontmatter.js';

const TOPICS = ['login, logout, user session', 'horizon, queue workers', 'checkout, payment', 'invoices, billing', 'search index', 'image uploads', 'email templates', 'feature flags', 'rate limits', 'webhooks'];
const sizes = process.argv.slice(2).map(Number); if (!sizes.length) sizes.push(0, 1000, 5000, 20000);

function memory(i, repo) {
  const kinds = ['hold', 'task', 'moment', 'block', 'note'];
  const kind = kinds[i % kinds.length];
  const ended = Math.floor(i / 5) % 10 < 8; // after years, most have ended
  const d = new Date(Date.UTC(2023, 0, 1) + i * 3600e3).toISOString();
  const meta = { format: 1, id: `${d.slice(0, 10).replace(/-/g, '')}-${(i).toString(16).padStart(6, '0')}`, status: ended ? 'ended' : 'active', audience: 'team', recorded_at: d, kind, decided_by: ['Ana'], said_at: d.slice(0, 10), recorded_by: 'Ana', why: 'a reason someone gave', repo };
  if (kind === 'hold') Object.assign(meta, { until: 'the review is done', paths: [`area${i % 50}/**`] });
  if (kind === 'task') meta.task = `task ${i % 30}`;
  if (kind === 'moment') Object.assign(meta, { before: 'git commit', run: `make check${i % 7}` });
  if (kind === 'block') Object.assign(meta, { run: [`make wipe${i}`], paths: [], state: 'active' });
  if (kind === 'note') meta.about = TOPICS[Math.floor(i / 50) % TOPICS.length];
  if (ended) Object.assign(meta, { ended_at: d, ended_by: 'Ana', ended_why: 'done' });
  return serialize(meta, `Rule number ${i}: something the team agreed, in one sentence of about this length.`);
}

const rows = [];
for (const n of sizes) {
  const bare = path.join(tmpdir(), 'team.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  const w = tmpdir();
  execFileSync('git', ['clone', '-q', bare, w]);
  const repos = Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`p${k}`, { match: [`example.invalid/acme/p${k}`] }]));
  fs.writeFileSync(path.join(w, 'team.json'), JSON.stringify({ version: 1, repos }));
  fs.mkdirSync(path.join(w, 'memories'));
  for (let i = 0; i < n; i++) fs.writeFileSync(path.join(w, 'memories', `m${i}.md`), memory(i, `p${i % 40}`));
  execFileSync('git', ['add', '-A'], { cwd: w });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.invalid', 'commit', '-qm', 'years'], { cwd: w });
  execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: w });
  const root = project(); git(root, 'remote', 'add', 'origin', 'https://example.invalid/acme/p0.git');
  const env = { NSIT_MODE: 'team', NSIT_TEAM_REPO: bare };
  const t0 = Date.now();
  const s = session(root, tmpdir(), env);
  const start = Date.now() - t0;
  s.nsit('team', 'connect');
  const time = (f, k = 5) => { const a = Date.now(); let out; for (let i = 0; i < k; i++) out = f(); return [(Date.now() - a) / k, out]; };
  const size = (o) => (o?.hookSpecificOutput?.additionalContext || '').length;
  const [first] = time(() => s.prompt('Change the login page so it remembers the email.'), 1); // after connect wrote: the index is rebuilt once
  const [tp, op] = time(() => s.prompt('Change the login page so it remembers the email.'));
  const [warm] = time(() => s.start(), 1);
  const [te, oe] = time(() => s.pre('Edit', { file_path: path.join(root, 'server/api/checks.js'), old_string: 'a', new_string: 'b' }));
  const [tr] = time(() => s.pre('Read', { file_path: path.join(root, 'README.md') }));
  const [tl, ol] = time(() => s.prompt('Is there anything on hold?'), 1);
  const s2 = session(root, tmpdir(), env);
  const [tn, on] = time(() => s2.prompt('Fix the logout button on the login page.'), 1);
  rows.push({ memories: n, 'first start ms': start, 'later start ms': Math.round(warm), 'after a write ms': Math.round(first), 'prompt ms': Math.round(tp), 'edit ms': Math.round(te), 'read ms': Math.round(tr), 'prompt ctx chars': size(op), 'topic prompt ctx chars': size(on), '"on hold?" ctx chars': size(ol), 'team clone MB': +(Number(execFileSync('du', ['-sk', path.join(s.data, 'teams')]).toString().split('\t')[0]) / 1024).toFixed(1) });
  process.stderr.write(`done ${n}\n`);
}
console.table(rows);
