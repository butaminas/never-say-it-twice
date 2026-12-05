// Which project a session is in, and the key its memories are kept under.
//
// The solo store key is a hash of the git common dir (so worktrees of one repo share memories), or of
// the folder when there is no git. A machine-independent identity (origin URL, root commit) is kept as
// attributes for re-linking and for team mode; it is not the key, because two unrelated projects can
// share a root commit (templates, scaffolds, two copies made in the same second).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

function real(p) { try { return fs.realpathSync(p); } catch { return path.resolve(p); } }

export function normaliseRemote(url) {
  if (!url) return null;
  let u = url.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  u = u.replace(/^[a-z+]+:\/\/(?:[^@/]+@)?/i, '');      // scheme and credentials
  u = u.replace(/^[^@/]+@([^:/]+):/, '$1/');               // scp form: git@host:owner/repo
  u = u.replace(/^([^/]+):\d+\//, '$1/');                 // explicit port
  return u.toLowerCase();
}

export function identify(cwd) {
  const dir = real(cwd || process.cwd());
  const top = git(dir, ['rev-parse', '--show-toplevel']);
  if (top === null) {
    return { key: hash('dir:' + dir), root: dir, git: false, origin: null, rootCommit: null };
  }
  let common = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!common) common = path.join(top, '.git');
  const origin = normaliseRemote(git(dir, ['config', '--get', 'remote.origin.url']));
  const roots = git(dir, ['rev-list', '--max-parents=0', 'HEAD']);
  return {
    key: hash('git:' + real(common)),
    root: real(top),
    git: true,
    origin,
    rootCommit: roots ? roots.split('\n').sort()[0].slice(0, 12) : null,
  };
}

export function whoami(cwd) {
  return git(cwd, ['config', '--get', 'user.name']) || process.env.USER || process.env.USERNAME || 'unknown';
}
