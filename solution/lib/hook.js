// Hook dispatcher. One Node start per event; each handler returns the JSON Claude Code reads, or
// nothing. A handler error never reaches the session (entry.cjs exits 0 for hooks).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identify } from './project.js';
import { openStore, writeEnvFile, dataRoot } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export function context(input, env = process.env) {
  const cwd = input.cwd || env.CLAUDE_PROJECT_DIR || process.cwd();
  let project, store;
  return {
    input, env, cwd,
    get project() { return project || (project = identify(env.CLAUDE_PROJECT_DIR || cwd)); },
    get store() { return store || (store = openStore(this.project, { env })); },
  };
}

const handlers = {
  SessionStart(ctx) {
    const { store, project } = ctx;
    store.saveProject();
    if (ctx.input.source === 'startup') store.pruneSessions();
    // The Bash tool's environment has no CLAUDE_PLUGIN_DATA: hand the nsit command what it needs, and
    // put it on PATH. (A plugin bin/ folder would do the latter, but claude.ai refuses plugins with one.)
    const scripts = path.join(ctx.env.CLAUDE_PLUGIN_ROOT || path.resolve(HERE, '..'), 'scripts');
    writeEnvFile(ctx.env.CLAUDE_ENV_FILE, {
      NSIT_DATA: dataRoot(ctx.env),
      NSIT_PROJECT_ROOT: project.root,
      NSIT_SESSION: ctx.input.session_id || null,
    }, { pathPrepend: scripts });
    return null;
  },
};

export async function main([event]) {
  const raw = await readStdin();
  let input = {};
  try { input = raw.trim() ? JSON.parse(raw) : {}; } catch { return 0; }
  const handler = handlers[event];
  if (!handler) return 0;
  const out = await handler(context(input));
  if (out) process.stdout.write(JSON.stringify(out));
  return 0;
}

export { handlers };
