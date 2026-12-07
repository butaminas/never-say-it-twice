// M1 end to end, without a model: nsit place, then the hooks in the order Claude Code runs them.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { REPO, SOLUTION, tmpdir } from './helpers.mjs';
import { place, resolveWhen, resolveWho } from '../../solution/lib/place.js';

function project() {
  const d = tmpdir();
  fs.cpSync(path.join(REPO, 'tests/fixtures/shared-app'), d, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Dev One', GIT_AUTHOR_EMAIL: 'd@x.invalid', GIT_COMMITTER_NAME: 'Dev One', GIT_COMMITTER_EMAIL: 'd@x.invalid' };
  const g = (...a) => execFileSync('git', a, { cwd: d, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 'Dev One'); g('add', '-A'); g('commit', '-qm', 'init');
  return d;
}

function hook(event, input, env) {
  const r = spawnSync('sh', [path.join(SOLUTION, 'hooks/run.sh'), event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

function session(root) {
  const data = tmpdir();
  const env = { CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root, CLAUDE_ENV_FILE: path.join(tmpdir(), 'env') };
  const sid = crypto.randomUUID();
  const base = { session_id: sid, cwd: root, transcript_path: path.join(tmpdir(), 'projects/x', sid + '.jsonl') };
  hook('SessionStart', { ...base, source: 'startup' }, env);
  let pid;
  return {
    data, env, base,
    prompt(text) { pid = crypto.randomUUID(); return hook('UserPromptSubmit', { ...base, prompt: text, prompt_id: pid }, env); },
    pre(tool, input) { return hook('PreToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input }, env); },
    post(tool, input) { return hook('PostToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input, tool_response: {} }, env); },
    stop(active = false) { return hook('Stop', { ...base, prompt_id: pid, stop_hook_active: active }, env); },
    nsit(...args) {
      const r = spawnSync(path.join(SOLUTION, 'scripts/nsit'), args, { cwd: root, encoding: 'utf8', env: { ...process.env, NSIT_DATA: data, NSIT_PROJECT_ROOT: root, NSIT_SESSION: sid } });
      return r;
    },
  };
}

const denied = (o) => o?.hookSpecificOutput?.permissionDecision === 'deny';
const write = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };

test('when and who', () => {
  const now = new Date(2026, 11, 5, 15, 0); // a Saturday
  assert.equal(resolveWhen('yesterday', now), '2026-12-04');
  assert.equal(resolveWhen('3 days ago', now), '2026-12-02');
  assert.equal(resolveWhen('monday', now), '2026-11-30');
  assert.equal(resolveWhen('last saturday', now), '2026-11-28');
  assert.equal(resolveWhen('2026-12-24', now), null);
  assert.equal(resolveWhen('recently', now), null);
  const root = project();
  assert.equal(resolveWho('Ana, me', root), 'Ana and Dev One');
  assert.equal(resolveWho('Ana & Ben and I', root), 'Ana, Ben and Dev One');
});

test('place: a folder rule gets its own scoped file; the same rule again is a replace', () => {
  const root = project();
  const opt = { kind: 'decision', text: 'No new axios calls in the UI: use fetch with authHeaders()', who: 'Ana, me', when: 'yesterday', why: 'dependency audit' };
  assert.throws(() => place(opt, { root }), /names the folder ui\//);
  const r = place({ ...opt, where: 'ui' }, { root });
  assert.equal(r.target, '.claude/rules/ui.md');
  assert.match(r.text, /paths:\n {2}- "ui\/\*\*"/);
  assert.match(r.line, /^- No new axios calls in the UI: use fetch with authHeaders\(\) — Ana and Dev One, \d{4}-\d{2}-\d{2}: dependency audit$/);
  write(root, '.claude/rules/ui.md', `---\npaths:\n  - "ui/**"\n---\n\n${r.line}\n`);
  const again = place({ ...opt, text: 'No new axios calls in the UI: use plain fetch with authHeaders() instead', where: 'ui' }, { root });
  assert.match(again.text, /Line 6 is an earlier version/);
});

test('place: a project-wide convention goes under the conventions heading; a reversal replaces it', () => {
  const root = project();
  const first = place({ kind: 'convention', text: 'Commit messages are Conventional Commits without a scope, like fix: ...', who: 'me', why: 'none', where: 'all' }, { root });
  assert.match(first.text, /after line 18, the last bullet under "## Conventions"/);
  assert.match(first.line, /like fix: \.\.\. — Dev One, \d{4}-\d{2}-\d{2}$/);
  const lines = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').split('\n');
  lines.splice(18, 0, first.line);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), lines.join('\n'));
  const second = place({ kind: 'convention', text: 'Commit messages are Conventional Commits with a scope, like fix(api): ...', who: 'Ana', why: 'the release tool groups by scope', where: 'all' }, { root });
  assert.match(second.text, /Line 19 is an earlier version/);
});

test('place refuses a temporary rule, a task rule and a secret', () => {
  const root = project();
  const base = { kind: 'convention', who: 'me', why: 'none', where: 'all' };
  assert.throws(() => place({ ...base, text: "Don't touch the footer until the redesign is merged" }, { root }), (e) => e.code === 4);
  assert.throws(() => place({ ...base, text: 'For every release, create an annotated tag' }, { root }), (e) => e.code === 4);
  assert.ok(place({ ...base, text: 'For every release, create an annotated tag', 'as-is': true }, { root }));
  assert.throws(() => place({ ...base, text: 'Use the token ghp_' + 'a'.repeat(10) + '1234567890ABCDEFGHIJ' }, { root }), (e) => e.code === 3);
});

test('hooks: a strong cue arms the Stop backstop once; recording disarms it', () => {
  const root = project();
  const s = session(root);
  const ctx = s.prompt('Thanks. Oh, and Ana and I agreed yesterday: no new axios calls in the UI.');
  assert.match(ctx.hookSpecificOutput.additionalContext, /remember skill/);
  const block = s.stop();
  assert.equal(block.decision, 'block');
  assert.equal(s.stop(true), null, 'never twice');
  assert.equal(s.stop(), null, 'once per prompt');

  s.prompt('From now on, tests sit next to the code they test.');
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md'), old_string: 'x', new_string: '- Use fetch — Ana, 2026-12-06: audit' });
  assert.equal(s.stop(), null, 'recorded, so no block');

  assert.equal(s.prompt('Run the full test suite.'), null);
  assert.equal(s.stop(), null);
  assert.equal(s.prompt('Why did you do the request that way?'), null, 'no provenance lines yet');
});

test('hooks: "yes, go ahead" carries an unrecorded strong cue', () => {
  const root = project();
  const s = session(root);
  s.prompt('We agreed to stop using axios in the UI.');
  s.stop(); s.stop(true);
  s.prompt('Yes, go ahead with what you proposed.');
  assert.equal(s.stop()?.decision, 'block');
});

test('nsit place and remember mark the turn', () => {
  const root = project();
  const s = session(root);
  s.prompt('We agreed: leave the footer alone until the redesign branch is merged.');
  const r = s.nsit('remember', '--kind', 'hold', '--text', 'Leave the footer alone', '--who', 'Ana', '--why', 'she is rewriting it', '--until', 'redesign branch merged', '--paths', 'ui/src/components/footer/**');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.stop(), null);
  s.prompt('From now on, every API change bumps the revision counter.');
  const p = s.nsit('place', '--kind', 'convention', '--text', 'Every API change bumps the revision counter', '--who', 'me', '--why', 'none', '--where', 'server');
  assert.equal(p.status, 0, p.stderr);
  assert.match(s.stop().reason, /nsit place named a file/);
});

test('guards: secrets, wrong home (once), duplicates, frontmatter, data folder, .env', () => {
  const root = project();
  const s = session(root);
  const claude = path.join(root, 'CLAUDE.md');
  s.prompt('From now on, always run the linter.');

  // Secret: firm.
  const tok = 'ghp_' + 'Z'.repeat(6) + crypto.randomBytes(12).toString('hex');
  const sec = { file_path: claude, old_string: '## Conventions\n', new_string: `## Conventions\n\n- The staging token is ${tok}\n` };
  assert.ok(denied(s.pre('Edit', sec)));
  assert.ok(denied(s.pre('Edit', sec)), 'still denied the second time');

  // Folder: once.
  const folder = { file_path: claude, old_string: '## Conventions\n', new_string: '## Conventions\n\n- Validate query parameters in server/api/ before using them — Dev One, 2026-12-05\n' };
  assert.match(s.pre('Edit', folder).hookSpecificOutput.permissionDecisionReason, /about one folder \(server\/api\/\)/);
  assert.equal(s.pre('Edit', folder), null, 'the same edit again goes through');

  // Provenance: once.
  const bare = { file_path: claude, old_string: '## Conventions\n', new_string: '## Conventions\n\n- Prefer early returns over nested ifs\n' };
  assert.match(s.pre('Edit', bare).hookSpecificOutput.permissionDecisionReason, /no name and date/);
  assert.equal(s.pre('Edit', bare), null);

  // Near-duplicate: once, and a replace passes.
  write(root, 'CLAUDE.md', fs.readFileSync(claude, 'utf8') + '- Commit messages are Conventional Commits without a scope — Dev One, 2026-12-05\n');
  const dup = { file_path: claude, old_string: '## Conventions\n', new_string: '## Conventions\n\n- Commit messages are Conventional Commits with a scope like fix(api) — Ana, 2026-12-05\n' };
  assert.match(s.pre('Edit', dup).hookSpecificOutput.permissionDecisionReason, /two versions of one rule/);
  const replace = { file_path: claude, old_string: '- Commit messages are Conventional Commits without a scope — Dev One, 2026-12-05', new_string: '- Commit messages are Conventional Commits with a scope like fix(api) — Ana, 2026-12-05' };
  assert.equal(s.pre('Edit', replace), null);

  // The scoped file nsit place prints passes (frontmatter is not judged).
  const rule = { file_path: path.join(root, '.claude/rules/ui.md'), content: '---\npaths:\n  - "ui/**"\n---\n\n- No new axios calls in the UI: use fetch — Ana and Dev One, 2026-12-04: audit\n' };
  assert.equal(s.pre('Write', rule), null);

  // Temporary line in a rule file: once.
  const temp = { file_path: path.join(root, '.claude/rules/ui.md'), content: '---\npaths:\n  - "ui/**"\n---\n\n- Leave the footer alone until the redesign is merged — Ana, 2026-12-04\n' };
  assert.match(s.pre('Write', temp).hookSpecificOutput.permissionDecisionReason, /temporary \("until"\)/);

  // The plugin's own folder: always.
  assert.ok(denied(s.pre('Write', { file_path: path.join(s.data, 'projects/x/memories/a.md'), content: 'x' })));
  assert.ok(denied(s.pre('Bash', { command: `rm -rf ${s.data}/projects` })));

  // .env: Claude may fix it.
  assert.equal(s.pre('Edit', { file_path: path.join(root, '.env'), old_string: 'a', new_string: `APP_KEY=${tok}` }), null);

  // Ordinary code: fine, unless it copies a strong .env value.
  assert.equal(s.pre('Write', { file_path: path.join(root, 'server/x.js'), content: 'export const token = process.env.API_TOKEN;\n' }), null);
});

test('guards: a .env value never lands in code; a shell write of a secret into CLAUDE.md is refused', () => {
  const root = project();
  const key = 'base64:' + crypto.randomBytes(32).toString('base64');
  write(root, '.env', `APP_KEY=${key}\nPORT=3000\n`);
  const s = session(root);
  s.prompt('Set up the config loader.');
  assert.ok(denied(s.pre('Write', { file_path: path.join(root, 'server/config.js'), content: `export const key = '${key}';\n` })));
  assert.equal(s.pre('Write', { file_path: path.join(root, 'server/config.js'), content: 'export const port = 3000;\n' }), null);
  assert.ok(denied(s.pre('Bash', { command: `echo "- key is ${key.slice(7)}" >> CLAUDE.md` })));
  assert.equal(s.pre('Bash', { command: 'echo "- run npm test" >> CLAUDE.md' }), null);
});

test('guards: auto memory twin is refused once after a strong cue, firmly after recording', () => {
  const root = project();
  const s = session(root);
  const mem = path.join(path.dirname(s.base.transcript_path), 'memory', 'axios.md');
  s.prompt('We agreed: no new axios calls in the UI.');
  const w = { file_path: mem, content: '---\nname: no-axios\n---\nNo new axios calls in the UI.\n' };
  assert.ok(denied(s.pre('Write', w)));
  assert.equal(s.pre('Write', w), null);
  s.post('Write', { file_path: path.join(root, '.claude/rules/ui.md') });
  assert.match(s.pre('Write', w).hookSpecificOutput.permissionDecisionReason, /already recorded in this turn/);
});

test('nsit commands are approved without a prompt; anything with a pipe or substitution is not', () => {
  const root = project();
  const s = session(root);
  assert.equal(s.pre('Bash', { command: "nsit place --kind decision --text 'Use fetch' --who me --why none --where ui" }).hookSpecificOutput.permissionDecision, 'allow');
  assert.equal(s.pre('Bash', { command: 'nsit list; rm -rf /' }), null);
  assert.equal(s.pre('Bash', { command: 'nsit list $(whoami)' }), null);
});

test('the why cue appears once there are recorded lines', () => {
  const root = project();
  write(root, '.claude/rules/ui.md', '---\npaths:\n  - "ui/**"\n---\n\n- No new axios calls in the UI — Ana, 2026-12-04: audit\n');
  const s = session(root);
  assert.match(s.prompt('Why did you do the request that way?').hookSpecificOutput.additionalContext, /who decided them, the date and the reason/);
});

test('place: a line the person reworded, or one that says the opposite, is shown as a candidate; unrelated lines are not', () => {
  const root = project();
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), "\n- UI: we don't use axios for new requests anymore. Use fetch() with authHeaders() instead (agreed with Rasa, supply-chain audit).\n- Deploy from main only.\n");
  const s = session(root);
  const place = (text) => s.nsit('place', '--kind', 'decision', '--text', text, '--who', 'me', '--why', 'none', '--where', 'all').stdout;
  assert.match(place('No new axios calls in the UI; new API calls use plain fetch with the token header from apiAuth'), /may say the same thing in other words, or the opposite:\n\s+CLAUDE\.md:\d+: "UI: we don't use axios/);
  assert.match(place('New requests in the frontend should go through the shared http client instead of fetch'), /CLAUDE\.md:\d+: "UI: we don't use axios/);
  assert.doesNotMatch(place('Playlist names are trimmed before saving'), /may say the same/);
});

test('place: a much longer plugin line holding the new rule\'s words is named as a candidate, not replaced outright', () => {
  const root = project();
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), '\n- Use [Conventional Commits](https://www.conventionalcommits.org/) without a scope for all commit messages (e.g. `fix: …`, `feat:`, `chore:`, `test:`, `refactor:`, `docs:`) — Ana, 2026-12-01\n');
  const s = session(root);
  const out = s.nsit('place', '--kind', 'convention', '--text', 'Use Conventional Commits with the area as a scope for all commit messages', '--who', 'me', '--why', 'none', '--where', 'all').stdout;
  assert.match(out, /may be on the same topic: "Use \[Conventional Commits\]/);
  assert.doesNotMatch(out, /Replace it/);
});

test('place: a short rule inside a broader plugin line is not an order to replace it', () => {
  const root = project();
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), '\n- Any user-visible behaviour change in server/ gets a line in CHANGELOG.md under the Unreleased section; refactors and test-only changes must not get one — Ana, 2026-12-01: noise\n');
  const s = session(root);
  const out = s.nsit('place', '--kind', 'convention', '--text', 'Changelog lines go under the Unreleased section', '--who', 'me', '--why', 'none', '--where', 'all').stdout;
  assert.doesNotMatch(out, /Replace it|Also delete/);
});

test('place: a lesson from a failure says which command failed, not who', () => {
  const root = project();
  const s = session(root);
  const r = s.nsit('place', '--kind', 'lesson', '--text', 'Run `npm run build:ui` before `npm test`', '--failed', `cd ${root} && CI=1 ${root}/node_modules/.bin/vitest run`, '--why', 'the server loads ui/build at import');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /— learned when `vitest run` failed, \d{4}-\d{2}-\d{2}: the server loads ui\/build at import/);
  assert.doesNotMatch(r.stdout, /Dev One|CI=1/);
  assert.ok(!r.stdout.includes(root), 'no absolute path in the line');
  // Still read back as a plugin line, and listed with where it came from.
  const lines = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').split('\n');
  lines.push(r.stdout.match(/^- Run .*$/m)[0]);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), lines.join('\n') + '\n');
  assert.match(s.nsit('list').stdout, /\(learned when `vitest run` failed, \d{4}-/);
  // --failed is only for lessons; a lesson without it still needs --who.
  assert.equal(s.nsit('place', '--kind', 'decision', '--text', 'Use fetch', '--failed', 'npm test', '--why', 'none', '--where', 'all').status, 2);
  assert.equal(s.nsit('place', '--kind', 'lesson', '--text', 'Run `make deps` before `make test`', '--why', 'none').status, 2);
});

test('place: a hand-written line never gets the plugin\'s ending', () => {
  const root = project();
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), '\n- Run the tests with `npm test`.\n');
  const s = session(root);
  // Same command as a hand-written line: that line stays, the lesson goes after it.
  s.prompt('The tests failed until the UI was built; remember that.');
  const lesson = s.nsit('place', '--kind', 'lesson', '--text', 'Run `npm run build:ui` before `npm test`', '--failed', 'npm test', '--why', 'the server loads ui/build at import').stdout;
  assert.match(lesson, /written by hand: leave it as it is\. Add this line right after it/);
  assert.doesNotMatch(lesson, /Replace it|old: /);
  // The edit it asks for goes through: the duplicate guard doesn't fight a line place printed.
  const added = lesson.match(/^- Run `npm run build:ui`.*$/m)[0];
  const edit = { file_path: path.join(root, 'CLAUDE.md'), old_string: '- Run the tests with `npm test`.', new_string: '- Run the tests with `npm test`.\n' + added };
  assert.ok(!denied(s.pre('Edit', edit)));
  // A reworded or contradicting hand-written line: edit its words, add no ending.
  fs.appendFileSync(path.join(root, 'CLAUDE.md'), "- UI: we don't use axios for new requests anymore. Use fetch() with authHeaders() instead.\n");
  const decision = s.nsit('place', '--kind', 'decision', '--text', 'New requests in the frontend should go through the shared http client instead of fetch', '--who', 'me', '--why', 'none', '--where', 'all').stdout;
  assert.match(decision, /CLAUDE\.md:\d+: "UI: we don't use axios/);
  assert.match(decision, /Never add a `— name, date` ending to a line that has none/);
});
