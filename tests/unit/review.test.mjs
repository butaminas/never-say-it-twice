// Regressions from the code reviews (M1 review: H1–H7, M1–M9), each reproduced before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { project, session, denied, reasonOf } from './flow.mjs';
import { cue } from '../../solution/lib/text.js';
import { classify } from '../../solution/lib/native.js';

const memDir = (s) => path.join(path.dirname(s.base.transcript_path), 'memory');

test('H1: an auto-memory save writes its file and then MEMORY.md, with or without a cue', () => {
  const root = project();
  const s = session(root);
  for (const prompt of ['Rename the Last Used header to Last Seen.', 'From now on, I prefer short answers.']) {
    s.prompt(prompt);
    const note = { file_path: path.join(memDir(s), 'user_prefs.md'), content: '---\nname: prefs\n---\nShort answers.\n' };
    let first = s.pre('Write', note);
    if (denied(first)) first = s.pre('Write', note); // a strong cue asks once
    assert.equal(denied(first), false, prompt);
    s.post('Write', note);
    const index = { file_path: path.join(memDir(s), 'MEMORY.md'), content: '- [Prefs](user_prefs.md) — short answers\n' };
    assert.equal(s.pre('Write', index), null, `MEMORY.md after: ${prompt}`);
  }
});

test('H1: once the project files hold this turn\'s remark, a copy in auto memory is refused', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, commit messages use Conventional Commits.');
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md') });
  const note = { file_path: path.join(memDir(s), 'commits.md'), content: 'Conventional Commits.\n' };
  assert.ok(denied(s.pre('Write', note)));
  assert.ok(denied(s.pre('Write', note)), 'firm');
});

test('M4: "yes" carries an unrecorded remark once, not down a chain of short replies', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, commit messages are Conventional Commits.');
  assert.equal(s.stop()?.decision, 'block');
  s.prompt('Yes, go ahead with what you proposed.');
  assert.equal(s.stop()?.decision, 'block', 'the carried turn still asks');
  for (const p of ['ok thanks', 'sure']) {
    s.prompt(p);
    assert.equal(s.stop(), null, p);
  }
});

test('M5: question-shaped prompts without a "?" record nothing; remarks still do', () => {
  for (const q of ['Explain why we never use axios in the UI.', 'Why do we never use axios in the UI', 'Tell me what Rasa and I agreed on axios.', 'Remind me: what was agreed about axios']) {
    assert.equal(cue(q), 'none', q);
  }
  for (const r of ['Do not touch ui/ until the redesign is merged.', 'You missed the API revision. Any change in server/api/ that changes what an endpoint returns must bump API_REVISION, from now on.', 'From now on, always run lint before committing.']) {
    assert.equal(cue(r), 'strong', r);
  }
});

test('H7: ordinary names and stock passwords from .env are usable in code and rules', () => {
  const root = project();
  fs.writeFileSync(path.join(root, '.env'), 'DB_PASSWORD=postgres\nS3_BUCKET=acme-prod-uploads-2024\nDATABASE_NAME=my_app_production_2\nAPP_KEY=base64:q3J5cHRvZ3JhcGhpY2tleTEyMzQ1Njc4OTBhYmNkZWY=\n');
  const s = session(root);
  s.prompt('Add the bucket to the server config.');
  const cfg = { file_path: path.join(root, 'server/config.js'), content: "export const bucket = process.env.S3_BUCKET || 'acme-prod-uploads-2024';\nexport const db = 'my_app_production';\n" };
  assert.equal(s.pre('Write', cfg), null);
  const rule = { file_path: path.join(root, 'CLAUDE.md'), old_string: '# ', new_string: '- Write migrations for postgres only.\n# ' };
  assert.equal(denied(s.pre('Edit', rule)), false);
  const r = s.nsit('place', '--kind', 'convention', '--text', 'Write migrations for postgres only', '--who', 'me', '--why', 'production runs postgres', '--where', 'all');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // The key itself is still refused, every time.
  const leak = { file_path: path.join(root, 'server/config.js'), content: "export const key = 'q3J5cHRvZ3JhcGhpY2tleTEyMzQ1Njc4OTBhYmNkZWY=';\n" };
  assert.ok(denied(s.pre('Write', leak)));
  assert.ok(denied(s.pre('Write', leak)));
});

const KEY = 'base64:q3J5cHRvZ3JhcGhpY2tleTEyMzQ1Njc4OTBhYmNkZWY=';
const SHA = '3f9a1c7e5b2d8f04a6c1e9b7d3f5a2c8e0b4d6f1';
const DIGEST = 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';
const withEnv = (root) => { fs.writeFileSync(path.join(root, '.env'), `APP_KEY=${KEY}\nDB_PATH=data/app.sqlite\n`); return root; };
const read = (f) => fs.readFileSync(f, 'utf8');

test('H6: the sweep leaves the person\'s own lines alone, also ones they add between turns', () => {
  const root = withEnv(project());
  const cm = path.join(root, 'CLAUDE.md');
  fs.appendFileSync(cm, `\n- Pinned to upstream commit ${SHA}.\n`);
  const s = session(root);
  s.prompt('Add a line about two-space indentation to CLAUDE.md.');
  fs.appendFileSync(cm, '- Use two-space indentation.\n');
  s.post('Edit', { file_path: cm });
  s.stop();
  assert.match(read(cm), new RegExp(SHA));
  // The person edits by hand between turns.
  fs.appendFileSync(cm, `- Image: ghcr.io/acme/app@${DIGEST}\n`);
  s.prompt('Rename the Last Used header to Last Seen.');
  s.post('Edit', { file_path: path.join(root, 'ui/src/components/ClientList.js') });
  s.stop();
  assert.match(read(cm), new RegExp(DIGEST.replace(':', '.')));
});

test('H5: a shell write of the key into any knowledge file is swept right after the command', () => {
  const root = withEnv(project());
  const s = session(root);
  const mem = path.join(path.dirname(s.base.transcript_path), 'memory');
  const skill = path.join(root, '.claude/skills/s/SKILL.md');
  const userMd = path.join(path.dirname(path.dirname(path.dirname(s.base.transcript_path))), 'CLAUDE.md');
  fs.mkdirSync(mem, { recursive: true });
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(path.join(mem, 'notes.md'), 'notes\n');
  fs.writeFileSync(skill, '---\nname: s\n---\nbody\n');
  fs.writeFileSync(userMd, '# me\n');
  s.start();
  s.prompt('Note the env setup somewhere.');
  const targets = [path.join(root, 'CLAUDE.md'), path.join(root, '.claude/rules/env.md'), path.join(mem, 'notes.md'), skill, userMd, path.join(root, '.claude/agent-memory/r/MEMORY.md')];
  for (const t of targets) { fs.mkdirSync(path.dirname(t), { recursive: true }); fs.appendFileSync(t, `APP_KEY=${KEY}\n`); }
  s.post('Bash', { command: 'python3 -c "..."' });
  for (const t of targets) assert.doesNotMatch(read(t), /q3J5cHRvZ3JhcGhp/, t);
  assert.match(read(path.join(root, "CLAUDE.md")), /\[removed\]/);
});

test('H5: a turn that never reached Stop is swept before the next prompt', () => {
  const root = withEnv(project());
  const s = session(root);
  s.prompt('Do something.');
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), `- key ${KEY}\n`); // written by a tool no hook saw
  s.prompt('Next.');
  assert.doesNotMatch(read(path.join(root, 'CLAUDE.md')), /q3J5cHRvZ3JhcGhp/);
});

test('H6: a symlinked CLAUDE.md stays a symlink after a sweep', () => {
  const root = withEnv(project());
  fs.renameSync(path.join(root, 'CLAUDE.md'), path.join(root, 'AGENTS.md'));
  fs.symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'));
  const s = session(root);
  s.prompt('x');
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), `- key ${KEY}\n`);
  s.post('Bash', { command: 'true' });
  assert.ok(fs.lstatSync(path.join(root, 'CLAUDE.md')).isSymbolicLink());
  assert.doesNotMatch(read(path.join(root, 'AGENTS.md')), /q3J5cHRvZ3JhcGhp/);
});

test('H6: with no baseline (plugin enabled mid-session) nothing is swept, only noted', () => {
  const root = withEnv(project());
  const cm = path.join(root, 'CLAUDE.md');
  fs.appendFileSync(cm, `\n- Pinned to upstream commit ${SHA}.\n`);
  const s = session(root);
  fs.rmSync(path.join(s.data, 'projects'), { recursive: true, force: true }); // no SessionStart record
  s.post('Bash', { command: 'true' });
  assert.match(read(cm), new RegExp(SHA));
});

const GHP = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const RAND = 'pulse_stg_' + '8c1f4e9a2b7d3c6e0f5a8b1d4c7e2f9a3b6d0c5e';

test('H3: paths that used to skip the check: a parent CLAUDE.md, the config folder, case, a symlinked project', () => {
  const root = withEnv(project());
  const s = session(root);
  s.prompt('x');
  const cfg = path.dirname(path.dirname(path.dirname(s.base.transcript_path)));
  const targets = [path.join(root, '..', 'CLAUDE.md'), path.join(cfg, 'agents', 'a.md'), path.join(cfg, 'commands', 'c.md')];
  if (process.platform === 'darwin' || process.platform === 'win32') targets.push(path.join(root, 'claude.md'));
  for (const t of targets) assert.match(reasonOf(s.pre('Write', { file_path: t, content: `key: ${KEY}\n` })), /new text holds/, t);
  const link = path.join(path.dirname(root), path.basename(root) + '-link');
  fs.symlinkSync(root, link);
  assert.ok(denied(s.pre('Edit', { file_path: path.join(link, 'CLAUDE.md'), old_string: '# Pulse', new_string: `# Pulse\n- key ${KEY}` })));
  // A transcript is not knowledge.
  assert.equal(denied(s.pre('Write', { file_path: path.join(cfg, 'projects', 'x', 'other.jsonl'), content: `{"k":"${KEY}"}\n` })), false);
});

test('H4: headings, fences and frontmatter are checked too; a hash is asked about once, a commit passes', () => {
  const root = withEnv(project());
  const s = session(root);
  s.prompt('x');
  const cm = path.join(root, 'CLAUDE.md');
  assert.ok(denied(s.pre('Edit', { file_path: cm, old_string: '# Pulse', new_string: `# Pulse\n\n## Staging ${GHP}` })));
  assert.ok(denied(s.pre('Write', { file_path: path.join(root, '.claude/rules/x.md'), content: `---\npaths: ["ui/**"]\ndescription: ${KEY}\n---\n- rule\n` })));
  const fenced = { file_path: cm, old_string: '# Pulse', new_string: '# Pulse\n\n```\n' + RAND + '\n```' };
  assert.ok(denied(s.pre('Edit', fenced)), 'random: asked once');
  assert.equal(denied(s.pre('Edit', fenced)), false, 'then allowed');
  assert.equal(denied(s.pre('Edit', { file_path: cm, old_string: '# Pulse', new_string: `# Pulse\n\n- Pinned to upstream commit ${SHA}.\n- Image ghcr.io/acme/app@${DIGEST}` })), false);
});

test('H2: tokens in ordinary project files and anywhere under .claude/', () => {
  const root = withEnv(project());
  const s = session(root);
  s.prompt('If you need to try it against staging, the token is ' + RAND + '.');
  assert.ok(denied(s.pre('Write', { file_path: path.join(root, 'README.md'), content: `Token: ${GHP}\n` })), 'a known shape is firm');
  assert.ok(denied(s.pre('Write', { file_path: path.join(root, 'README.md'), content: `Token: ${GHP}\n` })));
  const bearer = { file_path: path.join(root, '.claude/settings.local.json'), content: `{"permissions":{"allow":["Bash(curl -H 'Authorization: Bearer ${RAND}')"]}}\n` };
  assert.ok(denied(s.pre('Write', bearer)));
  assert.ok(denied(s.pre('Write', bearer)), 'firm');
  const agentMem = { file_path: path.join(root, '.claude/agent-memory/reviewer/MEMORY.md'), content: `staging: ${RAND}\n` };
  assert.ok(denied(s.pre('Write', agentMem)));
  const script = { file_path: path.join(root, 'scripts/try-staging.sh'), content: `STAGING_TOKEN=${RAND}\ncurl -H "x-token: $STAGING_TOKEN" https://staging.invalid\n` };
  assert.ok(denied(s.pre('Write', script)), 'a credential under a secret name: asked once');
  assert.equal(denied(s.pre('Write', script)), false);
  assert.equal(s.pre('Write', { file_path: path.join(root, 'server/hash.js'), content: `export const fixture = '${SHA}';\n` }), null, 'a hash in code passes');
});

test('Low: a secret in a knowledge file name or in nsit place --where is refused', () => {
  const root = withEnv(project());
  const s = session(root);
  s.prompt('x');
  assert.ok(denied(s.pre('Write', { file_path: path.join(root, `.claude/rules/ui-${RAND}.md`), content: '- rule\n' })));
  const r = s.nsit('place', '--kind', 'decision', '--text', 'No axios', '--who', 'me', '--why', 'none', '--where', `ui/*${RAND}*`);
  assert.equal(r.status, 3, r.stdout + r.stderr);
});

test('M7: lasting rules with "until" or "before merging" are placed, not sent to holds or moments', () => {
  const root = project();
  const s = session(root);
  s.prompt('x');
  const place = (text, where) => s.nsit('place', '--kind', 'decision', '--text', text, '--who', 'Rasa, me', '--why', 'a supply-chain scare', '--where', where);
  assert.equal(place('No new axios calls in the UI until the dependency audit; use fetch with authHeaders', 'ui').status, 0);
  assert.equal(place('Bump API_REVISION in server/api/revision.js before merging any change to what an endpoint returns', 'server/api').status, 0);
  assert.equal(place("Don't touch the footer until the new-footer branch is merged", 'ui').status, 4, 'a hold is still a hold');
  assert.equal(place('Run npm run lint before every commit', 'all').status, 4, 'a moment is still a moment');
  assert.equal(place('For today, use port 4000', 'all').status, 4);
});

test('M2: one Write that trips several checks is refused once, with every reason', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, add these rules.');
  const cm = path.join(root, 'CLAUDE.md');
  const lines = ['- Run npm run lint before every commit.', "- Don't touch db/ until the migration branch is merged.", '- In ui/src/stores, keep one store per resource.', '- Tests sit next to the code as *.test.js files using node:test.'];
  const w = { file_path: cm, content: read(cm) + lines.join('\n') + '\n' };
  const first = s.pre('Write', w);
  assert.ok(denied(first));
  const why = reasonOf(first);
  for (const re of [/temporary/, /one kind of task or one moment/, /one folder/, /no name and date/, /two versions of one rule: CLAUDE\.md, line 17/]) assert.match(why, re);
  assert.equal(s.pre('Write', w), null, 'the same Write again goes through');
});

test('M3: a large instruction-file write is judged quickly and only for secrets', () => {
  const root = project();
  const s = session(root);
  s.prompt('Run /init.');
  const big = Array.from({ length: 400 }, (_, i) => `- Rule ${i}: keep module ${i} in ui/src/stores/m${i}.js until the rewrite.`).join('\n');
  const t = Date.now();
  assert.equal(s.pre('Write', { file_path: path.join(root, 'CLAUDE.md'), content: `# Pulse\n\n${big}\n` }), null);
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});

test('M8: a CRLF CLAUDE.md: the plugin\'s own line is replaced in place, a scoped rule stays scoped', () => {
  const root = project();
  const s = session(root);
  s.prompt('From now on, commit messages are Conventional Commits without a scope.');
  const placeIt = (text) => s.nsit('place', '--kind', 'convention', '--text', text, '--who', 'me', '--why', 'none', '--where', 'all');
  const first = placeIt('Commit messages are Conventional Commits without a scope, like `fix: ...`');
  const line = first.stdout.match(/^(- Commit messages.*)$/m)[1];
  const cm = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(cm, (read(cm).trimEnd() + '\n' + line + '\n').replace(/\n/g, '\r\n'));
  const second = placeIt('Commit messages are Conventional Commits with a scope, like `fix(api): ...`');
  assert.match(second.stdout, /earlier version/);
  fs.mkdirSync(path.join(root, '.claude/rules'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/rules/ui.md'), '---\r\npaths:\r\n  - "ui/**"\r\n---\r\n- No axios.\r\n');
  assert.equal(classify('.claude/rules/ui.md', read(path.join(root, '.claude/rules/ui.md'))), 'scoped');
});

test('M6: --where uses the folder name as it is on disk; a file is accepted', () => {
  const root = project();
  const s = session(root);
  s.prompt('x');
  const r = s.nsit('place', '--kind', 'decision', '--text', 'No new axios calls', '--who', 'me', '--why', 'none', '--where', process.platform === 'linux' ? 'ui' : 'UI');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"ui\/\*\*"/);
  assert.doesNotMatch(r.stdout, /UI\//);
  const f = s.nsit('place', '--kind', 'decision', '--text', 'Keep the routing table sorted', '--who', 'me', '--why', 'none', '--where', 'server/app.js');
  assert.equal(f.status, 0, f.stdout + f.stderr);
  assert.match(f.stdout, /"server\/app\.js"/);
  assert.match(f.stdout, /files matching server\/app\.js/);
});
