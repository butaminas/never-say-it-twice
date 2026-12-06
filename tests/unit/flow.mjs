// Drive the plugin's hooks and nsit the way Claude Code does, without a model.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { REPO, SOLUTION, tmpdir } from './helpers.mjs';

export function project() {
  const d = tmpdir();
  fs.cpSync(path.join(REPO, 'tests/fixtures/shared-app'), d, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Dev One', GIT_AUTHOR_EMAIL: 'd@x.invalid', GIT_COMMITTER_NAME: 'Dev One', GIT_COMMITTER_EMAIL: 'd@x.invalid' };
  const g = (...a) => execFileSync('git', a, { cwd: d, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  g('init', '-q', '-b', 'main'); g('config', 'user.name', 'Dev One'); g('add', '-A'); g('commit', '-qm', 'init');
  return d;
}

export function hook(event, input, env) {
  const r = spawnSync('sh', [path.join(SOLUTION, 'hooks/run.sh'), event], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

export function session(root, data = tmpdir(), extra = {}) {
  const env = { CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root, CLAUDE_ENV_FILE: path.join(tmpdir(), 'env'), ...extra };
  const sid = crypto.randomUUID();
  const base = { session_id: sid, cwd: root, transcript_path: path.join(tmpdir(), 'projects/x', sid + '.jsonl') };
  const first = hook('SessionStart', { ...base, source: 'startup' }, env);
  let pid;
  return {
    data, env, base,
    prompt(text) { pid = crypto.randomUUID(); return hook('UserPromptSubmit', { ...base, prompt: text, prompt_id: pid }, env); },
    pre(tool, input) { return hook('PreToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input }, env); },
    post(tool, input, response = {}) { return hook('PostToolUse', { ...base, prompt_id: pid, tool_name: tool, tool_input: input, tool_response: response }, env); },
    fail(command, error) { return hook('PostToolUseFailure', { ...base, prompt_id: pid, tool_name: 'Bash', tool_input: { command }, error }, env); },
    first, // what the first SessionStart (made here) returned
    start() { return hook('SessionStart', { ...base, source: 'startup' }, env); },
    stop(active = false) { return hook('Stop', { ...base, prompt_id: pid, stop_hook_active: active }, env); },
    nsit(...args) {
      const r = spawnSync(path.join(SOLUTION, 'scripts/nsit'), args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...extra, NSIT_DATA: data, NSIT_PROJECT_ROOT: root, NSIT_SESSION: sid } });
      return r;
    },
  };
}

export const denied = (o) => o?.hookSpecificOutput?.permissionDecision === 'deny';
export const write = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };
export const ctxOf = (o) => o?.hookSpecificOutput?.additionalContext || '';
export const reasonOf = (o) => o?.hookSpecificOutput?.permissionDecisionReason || '';
export const git = (root, ...a) => execFileSync('git', a, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_NAME: 'Dev One', GIT_AUTHOR_EMAIL: 'd@x.invalid', GIT_COMMITTER_NAME: 'Dev One', GIT_COMMITTER_EMAIL: 'd@x.invalid' } }).toString();
