// Hook dispatcher. One Node start per event; each handler returns the JSON Claude Code reads, or
// nothing. A handler error never reaches the session (entry.cjs exits 0 for hooks).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identify } from './project.js';
import { openStore, writeEnvFile, dataRoot, readIdentity, writeIdentity, shortHash, sweepFile } from './store.js';
import { cue, statements, touches, WHY } from './text.js';
import { provenanceLines, rel as relPath, classify, instructionFiles as instructionFilesForSweep } from './native.js';
import { checkWrite, checkBash, isAutoMemory, NSIT_SAFE, WRITES_KNOWLEDGE } from './guards.js';

const P = 'never-say-it-twice: ';
const CUE_LINE = `${P}part of this message may be meant to outlast the current task (a decision, convention, hold, deadline or correction). If so, record it once with the never-say-it-twice:remember skill, with who said it, the date and the reason. If it only concerns this task, record nothing.`;
const touchLine = (f) => `${P}part of this message is on the same topic as a line recorded earlier (${f.file}, line ${f.line}). If it changes that line, replace the line in place with the never-say-it-twice:remember skill; don't add a second one. If it says the same, change nothing.`;
const WHY_LINE = `${P}recorded rules in this project carry who said them, the date and the reason. If the answer rests on one, give all three.`;
const STOP_LINE = `${P}the last message read like something meant to outlast this task (a decision, convention, hold, deadline or correction), and nothing was recorded in this turn. If it should last, record it now with the never-say-it-twice:remember skill; don't ask first. If it is already recorded as it stands, or it only concerned this task, say so in one line.`;
const stopPlaced = (file) => `${P}nsit place named a file and a line (${file}), but that edit was not made in this turn. Make it now, exactly as printed, or say in one line why not.`;
const YES = /^\s*(?:yes|yep|yeah|ok|okay|sure|go ahead|do it|please do|sounds good)\b/i;

const turnOf = (session, input) => {
  const t = session.turn || {};
  return input.prompt_id && t.p === shortHash(input.prompt_id) ? t : {};
};

function ctxOut(event, text) { return { hookSpecificOutput: { hookEventName: event, additionalContext: text } }; }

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
    if (ctx.input.session_id) { try { store.updateSession(ctx.input.session_id, (cur) => { cur.started = cur.started || Date.now(); }); } catch { /* optional */ } }
    if (store.readOnly) return { systemMessage: 'never-say-it-twice: this project\'s memory was written by a newer version of the plugin, so this version only reads it. Update the plugin to record new memories.' };
    return null;
  },

  UserPromptSubmit(ctx) {
    const { input, store, project } = ctx;
    const prompt = String(input.prompt || '');
    let level = cue(prompt);
    const plugin = provenanceLines(project.root, { alwaysOnly: true });
    let touched = null;
    for (const sentence of statements(prompt)) {
      touched = plugin.find((l) => touches(sentence, l.text));
      if (touched) break;
    }
    const sid = input.session_id;
    if (sid && input.prompt_id && !store.readOnly) {
      store.updateSession(sid, (cur) => {
        const prev = cur.turn || {};
        if (level !== 'strong' && prev.cue === 'strong' && !prev.recorded && prompt.length < 80 && YES.test(prompt)) level = 'strong';
        cur.prev = { cue: prev.cue || 'none', recorded: !!prev.recorded };
        cur.turn = { p: shortHash(input.prompt_id), cue: level, recorded: false, placed: null, placed_line: null, blocked: false };
      });
    }
    if (touched) return ctxOut('UserPromptSubmit', touchLine(touched));
    if (level !== 'none') return ctxOut('UserPromptSubmit', CUE_LINE);
    if (WHY.test(prompt) && provenanceLines(project.root).length) return ctxOut('UserPromptSubmit', WHY_LINE);
    return null;
  },

  PreToolUse(ctx) {
    const { input, env } = ctx;
    const tool = input.tool_name;
    const ti = input.tool_input || {};
    let data = null;
    try { data = dataRoot(env); } catch { /* none */ }
    if (tool === 'Bash') {
      const d = checkBash({ command: ti.command, envValues: ctx.store.envValues, data });
      if (d) return d;
      if (NSIT_SAFE.test(String(ti.command || ''))) {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: 'never-say-it-twice: recording command' } };
      }
      return null;
    }
    if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return null;
    const { store, project } = ctx;
    const session = input.session_id ? store.getSession(input.session_id) : {};
    const res = checkWrite({
      tool, input: ti, cwd: ctx.cwd, root: project.root, data, envValues: store.envValues,
      transcriptPath: input.transcript_path, turn: turnOf(session, input), refused: session.refused || [],
    });
    if (res.keys && input.session_id && !store.readOnly) {
      try { store.updateSession(input.session_id, (cur) => { cur.refused = [...(cur.refused || []), ...res.keys].slice(-200); }); } catch { /* still deny */ }
    }
    return res.out;
  },

  PostToolUse(ctx) {
    const { input, store, project } = ctx;
    const sid = input.session_id;
    if (!sid || store.readOnly) return null;
    const tool = input.tool_name;
    const ti = input.tool_input || {};
    let recorded = false, sweep = null;
    if (['Edit', 'Write', 'MultiEdit'].includes(tool) && ti.file_path) {
      const abs = path.resolve(ctx.cwd || project.root, ti.file_path);
      if (isAutoMemory(abs, input.transcript_path)) { recorded = true; sweep = abs; }
      else {
        const r = relPath(project.root, abs);
        if (r && ['always', 'scoped', 'knowledge'].includes(classify(r, null)) ) { recorded = true; sweep = abs; }
      }
    } else if (tool === 'Bash') {
      const c = String(ti.command || '');
      if (/\bnsit\s+(?:remember|end)\b/.test(c)) recorded = true;
      if (WRITES_KNOWLEDGE.test(c)) recorded = true;
    }
    if (!recorded) return null;
    const p = input.prompt_id ? shortHash(input.prompt_id) : null;
    store.updateSession(sid, (cur) => {
      if (p && cur.turn && cur.turn.p === p) cur.turn.recorded = true;
      if (sweep) cur.written = [...new Set([...(cur.written || []), shortHash(sweep, 16)])].slice(-100);
    });
    if (sweep) sweepFile(sweep, store.envValues);
    return null;
  },

  Stop(ctx) {
    const { input, store, project } = ctx;
    const sid = input.session_id;
    if (!sid || store.readOnly) return null;
    // Safety net: redact secrets in the instruction files Claude touched by shell this session.
    try { sweepInstructionFiles(project.root, store, store.getSession(sid).started); } catch { /* best effort */ }
    if (input.stop_hook_active === true || input.permission_mode === 'plan' || !input.prompt_id) return null;
    const p = shortHash(input.prompt_id);
    let block = null;
    store.updateSession(sid, (cur) => {
      const t = cur.turn;
      if (!t || t.p !== p || t.cue !== 'strong' || t.recorded || t.blocked) return;
      t.blocked = true;
      block = t.placed ? stopPlaced(t.placed) : STOP_LINE;
    });
    return block ? { decision: 'block', reason: block } : null;
  },
};

// The instruction files changed during this session, swept for secrets. Files the person had before
// the session are theirs: left as they are.
function sweepInstructionFiles(root, store, started) {
  if (!started) return;
  for (const f of instructionFilesForSweep(root)) {
    const abs = path.join(root, f);
    try { if (fs.statSync(abs).mtimeMs >= started - 1000) sweepFile(abs, store.envValues); } catch { /* gone */ }
  }
}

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
