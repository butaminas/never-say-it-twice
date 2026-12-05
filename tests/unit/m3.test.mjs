// M3 end to end, without a model: stale instructions, removed commands, learning from a failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { REPO, SOLUTION, tmpdir } from './helpers.mjs';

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

function session(root, data = tmpdir()) {
  const env = { CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root, CLAUDE_ENV_FILE: path.join(tmpdir(), 'env') };
  const sid = crypto.randomUUID();
  const base = { session_id: sid, cwd: root, transcript_path: path.join(tmpdir(), 'projects/x', sid + '.jsonl') };
  hook('SessionStart', { ...base, source: 'startup' }, env);
  let pid;
  return {
    data, env, base,
    prompt(text) { pid = crypto.randomUUID(); return hook('UserPromptSubmit', { ...base, prompt: text, prompt_id: pid }, env); },
    pre(tool, input) { return hook('PreToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input }, env); },
    post(tool, input, response = {}) { return hook('PostToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input, tool_response: response }, env); },
    fail(command, error) { return hook('PostToolUseFailure', { ...base, prompt_id: pid, tool_name: 'Bash', tool_input: { command }, error }, env); },
    start() { return hook('SessionStart', { ...base, source: 'startup' }, env); },
    stop(active = false) { return hook('Stop', { ...base, prompt_id: pid, stop_hook_active: active }, env); },
    nsit(...args) {
      const r = spawnSync(path.join(SOLUTION, 'scripts/nsit'), args, { cwd: root, encoding: 'utf8', env: { ...process.env, NSIT_DATA: data, NSIT_PROJECT_ROOT: root, NSIT_SESSION: sid } });
      return r;
    },
  };
}

const denied = (o) => o?.hookSpecificOutput?.permissionDecision === 'deny';
const write = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };



const ctxOf = (o) => o?.hookSpecificOutput?.additionalContext || '';

test('session start reports instructions that no longer match the code', () => {
  const root = project();
  const s = session(root);
  const out = ctxOf(s.start());
  assert.match(out, /CLAUDE\.md line 7: `npm run dev` was removed/);
  // A project whose instructions are fine gets nothing.
  const lines = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8').replace('Start the dev server with `npm run dev`.', 'Start the server with `npm run serve`.');
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), lines);
  assert.equal(s.start(), null);
});

test('a command whose output says it was removed points at the line that recommends it', () => {
  const root = project();
  const s = session(root);
  s.prompt('Get the frontend running.');
  const out = ctxOf(s.post('Bash', { command: 'npm run dev' }, { stdout: '', stderr: 'npm run dev has been removed. Use npm run serve instead.\n' }));
  assert.match(out, /still recommends it.*CLAUDE\.md line 7|CLAUDE\.md line 7 still recommends it/);
  assert.equal(s.post('Bash', { command: 'npm run serve' }, { stdout: 'listening on 3000\n' }), null);
});

test('failed, then worked when run differently with no code change: a lesson is asked for once', () => {
  const root = project();
  const s = session(root);
  s.prompt('Run the tests for server/api and tell me if anything is broken.');
  s.fail('node --test server/api/', 'Exit code 1\nError: pattern build/*: no matching files found');
  s.post('Bash', { command: 'npm run build:ui' });
  s.post('Bash', { command: 'node --test server/api/' });
  const stop = s.stop();
  assert.equal(stop?.decision, 'block');
  assert.match(stop.reason, /record it as a lesson/);
  assert.equal(s.stop(true), null);

  // Fixed by editing code: an ordinary bug, no lesson.
  s.prompt('Run the tests again.');
  s.fail('node --test server/api/', 'Exit code 1\nAssertionError');
  s.post('Edit', { file_path: path.join(root, 'server/api/checks.js') });
  s.post('Bash', { command: 'node --test server/api/' });
  assert.equal(s.stop(), null);

  // Recorded already: no block.
  s.prompt('Run just the health test.');
  s.fail('node --test server/health.test.js', 'Exit code 1\nrefusing to run');
  s.post('Bash', { command: 'APP_MODE=test node --test server/health.test.js' });
  s.post('Edit', { file_path: path.join(root, 'CLAUDE.md') });
  assert.equal(s.stop(), null);

  // A command that is not found is not a lesson.
  s.prompt('Lint it.');
  s.fail('eslint .', 'Exit code 127\neslint: command not found');
  s.post('Bash', { command: 'npx eslint .' });
  assert.equal(s.stop(), null);
});
