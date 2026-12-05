// Git calls with a hard time limit and no prompts. A hook must never wait on git.
import { execFileSync } from 'node:child_process';

const ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_SSH_COMMAND: 'ssh -oBatchMode=yes -oConnectTimeout=3',
};

// Returns trimmed stdout, or null on any failure (not a repo, timeout, missing git).
export function git(cwd, args, { timeout = 3000 } = {}) {
  try {
    return execFileSync('git', args, {
      cwd, timeout, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, ...ENV },
    }).replace(/\s+$/, '');
  } catch {
    return null;
  }
}
