// Hook dispatcher. One Node start per event; each handler returns the JSON Claude Code reads, or
// nothing. A handler error never reaches the session (entry.cjs exits 0 for hooks).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identify } from './project.js';
import { openStore, writeEnvFile, dataRoot, readIdentity, writeIdentity } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export function context(input, env = process.env) {
  const cwd = input.cwd || env.CLAUDE_PROJECT_DIR || process.cwd();
  const dir = env.CLAUDE_PROJECT_DIR || cwd;
  let project, store;
  return {
    input, env, cwd,
    get project() {
      if (project) return project;
      let data = null;
      try { data = dataRoot(env); } catch { /* no data folder */ }
      project = (data && readIdentity(data, dir)) || identify(dir);
      return project;
    },
    get store() { return store || (store = openStore(this.project, { env })); },
  };
}

const handlers = {
  SessionStart(ctx) {
    // First the env file: without it the nsit command is not on PATH and the plugin is off for the
    // session. The Bash tool's environment has no CLAUDE_PLUGIN_DATA, so hand nsit what it needs.
    // (A plugin bin/ folder would put it on PATH, but claude.ai refuses plugins with one.)
    const data = dataRoot(ctx.env);
    const dir = ctx.env.CLAUDE_PROJECT_DIR || ctx.cwd;
    const project = identify(dir);
    const scripts = path.join(ctx.env.CLAUDE_PLUGIN_ROOT || path.resolve(HERE, '..'), 'scripts');
    writeEnvFile(ctx.env.CLAUDE_ENV_FILE, {
      NSIT_DATA: data,
      NSIT_PROJECT_ROOT: project.root,
      NSIT_SESSION: ctx.input.session_id || null,
    }, { pathPrepend: scripts });
    try { writeIdentity(data, dir, project); } catch { /* the cache is optional */ }
    const store = openStore(project, { env: ctx.env });
    try { store.saveProject(); } catch { /* a locked or read-only store must not stop the session */ }
    if (ctx.input.source === 'startup') { try { store.pruneSessions(); } catch { /* next time */ } }
    if (store.readOnly) return { systemMessage: 'never-say-it-twice: this project\'s memory was written by a newer version of the plugin, so this version only reads it. Update the plugin to record new memories.' };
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
