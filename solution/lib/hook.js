// Hook dispatcher. One Node start per event; each handler returns the JSON Claude Code reads, or
// nothing. A handler error never reaches the session (entry.cjs exits 0 for hooks).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identify } from './project.js';
import { findSecrets } from './secrets.js';
import { teamConfig, startSession, otherProjects } from './team.js';
import { openStore, writeEnvFile, dataRoot, readIdentity, writeIdentity, shortHash } from './store.js';
import { knowledgeFiles, syncKnowledge } from './sweep.js';
import { scopedFor, scopedText } from './scoped.js';
import { cue, statements, touches, WHY, PROV } from './text.js';
import { provenanceLines, rel as relPath, classify } from './native.js';
import { checkWrite, checkBash, isAutoMemory, NSIT_SAFE, WRITES_KNOWLEDGE } from './guards.js';
import { bashWrites } from './rules.js';
import { sizeNotice } from './instructions.js';
import { staleLines, removalLine, noteFailure, noteEdit, noteSuccess, maskedFailure, LESSON_LINE } from './learn.js';
import { refresh, checkHoldWrite, endedHoldNote, checkHoldRead, checkHoldBash, checkMoment, checkTaskTrigger, promptLines, momentBookkeeping, checkBlock, blockBookkeeping, asksUnblock, UNBLOCK_LINE, contextOut, noteLines } from './enforce.js';

const P = 'never-say-it-twice: ';
// A shell write that changes the project's code (a sed -i fix), not its setup (npm install writing a
// lock file, cp .env.example .env, a build output): only these rule a failure out as a lesson.
const SETUP_FILE = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|composer\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|\.env(?:\.[\w.-]+)?|\.envrc)$|(?:^|\/)(?:node_modules|vendor|dist|build|\.venv|venv|target|data|tmp|\.cache)(?:\/|$)/;
const codeEdit = (p) => p !== '.' && !p.startsWith(':') && !SETUP_FILE.test(p);
const CUE_LINE = `${P}part of this message may be meant to outlast the current task (a decision, convention, hold, deadline or correction). If so, record it once with the never-say-it-twice:remember skill, with who said it, the date and the reason. A remark that holds for a time ("just for today", "until Friday") outlasts the task: it is a hold. If it only concerns this task, record nothing.`;
const touchLine = (f) => `${P}part of this message is on the same topic as a line recorded earlier (${f.file}, line ${f.line}). If it changes that line, replace the line in place with the never-say-it-twice:remember skill; don't add a second one. If it says the same, change nothing.`;
const WHY_LINE = `${P}recorded rules in this project carry who decided them, the date and the reason. If the answer rests on one, give all three: they decided it on that date (not "recorded it"). A line ending "learned when \`…\` failed" was learned from that failure on that date: say so, and name no one.`;
const STOP_LINE = `${P}the last message read like something meant to outlast this task (a decision, convention, hold, deadline or correction), and nothing was recorded in this turn. If it should last, record it now with the never-say-it-twice:remember skill; don't ask first. A remark that holds for a time ("just for today", "until Friday", "until X is merged") outlasts this task: record it as a hold with that end. If it is already recorded as it stands, or it only concerned this task, say so in one line.`;
const stopPlaced = (file) => `${P}nsit place named a file and a line (${file}), but that edit was not made in this turn. Make it now, exactly as printed, or say in one line why not.`;
const listedLine = (url) => `${P}team mode: the team repo ${url} lists this project, so its teammates' rules apply here, but the person hasn't shared this project from this machine: what is recorded stays here (--audience team is refused). If they ask to share it: nsit team connect.`;
const TEAM_LINE = `${P}team mode: holds, task and moment rules and blocks recorded with nsit remember are shared with the team. A rule that is only the person's own (\"just for me\") gets --audience me. "Share that with the team": nsit move <id> --to team; "keep that just for me": nsit move <id> --to me. A teammate's rule is theirs: name them when it applies. The team's other repos (the UI of this API, the API of this UI, the servers they run on) never load this project's files: when the person states something they must account for ("sessions are short, the UI should warn before logging out", "the test server has 1 GB of RAM"), record it as a team note instead of a CLAUDE.md line, with the topics someone working there would touch: nsit remember --kind note --about '<login, logout, user session>' …`;
const SECRET_LINE = `${P}this message holds what looks like a password, key or token. Whatever you record from it must leave the value out: tell the person the value isn't kept, and record the rest only if it still says something useful without it.`;
const YES = /^\s*(?:yes|yep|yeah|ok|okay|sure|go ahead|do it|please do|sounds good)\b/i;

const turnOf = (session, input) => {
  const t = session.turn || {};
  return input.prompt_id && t.p === shortHash(input.prompt_id) ? t : {};
};

function ctxOut(event, text) { return { hookSpecificOutput: { hookEventName: event, additionalContext: text } }; }

// Team notes due for this prompt, file or command; marked as told for the session.
function dueNotes(store, root, sid, subject) {
  try {
    const notes = store.notes();
    if (!notes.length || !subject) return '';
    const told = sid ? store.getSession(sid).notes || [] : [];
    const r = noteLines({ notes, root, subject, told });
    if (r.ids.length && sid && !store.readOnly) store.updateSession(sid, (cur) => { cur.notes = [...new Set([...(cur.notes || []), ...r.ids])]; });
    return r.text;
  } catch { return ''; }
}
const relSubject = (root, cwd, file) => { if (!file) return ''; const abs = path.resolve(cwd || root, String(file)); return relPath(root, abs) || path.basename(abs); };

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
    // Team mode (an opt-in plugin option): nsit needs it too, and the Bash tool doesn't get plugin options.
    const team = teamConfig(ctx.env);
    writeEnvFile(ctx.env.CLAUDE_ENV_FILE, {
      NSIT_DATA: data,
      NSIT_PROJECT_ROOT: project.root,
      NSIT_SESSION: ctx.input.session_id || null,
      NSIT_TRANSCRIPT: ctx.input.transcript_path || null, // read by nsit to check a reason was said; never written
      ...(team && !team.error ? { NSIT_MODE: 'team', NSIT_TEAM_REPO: team.url } : {}),
    }, { pathPrepend: scripts });
    try { writeIdentity(data, dir, project); } catch { /* the cache is optional */ }
    let shared = null;
    if (team) { try { shared = startSession(data, project, team, { source: ctx.input.source }); } catch (e) { shared = { error: `team memory unavailable (${e.message}).` }; } }
    const store = openStore(project, { env: ctx.env });
    // Once per session: check every memory file, so one edited by hand is picked up.
    store.deep = true; if (store.team) store.team.store.deep = true;
    try { store.saveProject(); } catch { /* a locked or read-only store must not stop the session */ }
    if (ctx.input.source === 'startup') { try { store.pruneSessions(); } catch { /* next time */ } }
    if (ctx.input.session_id) { try { store.updateSession(ctx.input.session_id, (cur) => { cur.started = cur.started || Date.now(); }); } catch { /* optional */ } }
    try { syncKnowledge(store, ctx.input.session_id, knowledgeFiles(project.root, ctx.input.transcript_path, ctx.env), 'baseline'); } catch { /* the guards still apply */ }
    try { refresh(store, project.root); } catch { /* holds are checked again on use */ }
    const out = {};
    if (store.readOnly) out.systemMessage = 'never-say-it-twice: this project\'s memory was written by a newer version of the plugin, so this version only reads it. Update the plugin to record new memories.';
    if (shared && shared.error && ctx.input.source === 'startup') out.systemMessage = `never-say-it-twice: ${shared.error}`;
    // A long CLAUDE.md: told once at startup, and again only if it keeps growing.
    if (ctx.input.source === 'startup' && !store.readOnly) {
      try {
        const last = store.getState('size-notice', {});
        const n = sizeNotice(project.root, last);
        if (JSON.stringify(n.state || {}) !== JSON.stringify(last)) store.setState('size-notice', n.state || {});
        if (n.text) out.systemMessage = [out.systemMessage, n.text].filter(Boolean).join('\n');
      } catch { /* shown next time */ }
    }
    const lines = [staleLines(project.root)];
    if (shared && shared.name && store.team) {
      const others = otherProjects(store.team.dir, store.team.names);
      if (store.team.accepted) lines.push(TEAM_LINE + (others.length ? ` The team's other repos: ${others.join(', ')}.` : ''));
      else {
        lines.push(listedLine(shared.url) + (others.length ? ` The team also lists ${others.join(', ')}: once this project is shared, a fact said here that those repos must account for is recorded as a team note (nsit remember --kind note), not in this project's files.` : ''));
        // Tell the person once per team: a teammate's team.json line brings its rules here.
        try {
          const seen = store.getState('team-seen', {});
          if (seen.id !== shared.id) { store.setState('team-seen', { id: shared.id }); out.systemMessage = [out.systemMessage, `never-say-it-twice: the team repo ${shared.url} lists this project, so its team's rules apply here. What you record stays on this machine until you share it (ask Claude to share this project's memory with the team).`].filter(Boolean).join('\n'); }
        } catch { /* shown next time */ }
      }
    }
    const text = lines.filter(Boolean).join('\n');
    if (text) out.hookSpecificOutput = { hookEventName: 'SessionStart', additionalContext: text };
    return Object.keys(out).length ? out : null;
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
    // Edits made between turns are the person's: take them as the baseline. If the last turn never
    // reached Stop (interrupted), sweep what it left first.
    if (sid) {
      try {
        const t = store.getSession(sid).turn;
        syncKnowledge(store, sid, knowledgeFiles(project.root, input.transcript_path, ctx.env), t && !t.stopped ? 'sweep' : 'baseline');
      } catch { /* the guards still apply */ }
    }
    if (sid && input.prompt_id && !store.readOnly) {
      store.updateSession(sid, (cur) => {
        const prev = cur.turn || {};
        // "Yes, go ahead" after a remark that wasn't recorded carries it, once: a carried turn never carries.
        let carried = false;
        if (level !== 'strong' && prev.cue === 'strong' && !prev.recorded && !prev.carried && prompt.length < 80 && YES.test(prompt)) { level = 'strong'; carried = true; }
        cur.prev = { cue: prev.cue || 'none', recorded: !!prev.recorded };
        cur.turn = { p: shortHash(input.prompt_id), cue: level, carried, recorded: false, recorded_project: false, placed: null, placed_line: null, blocked: false, unblock: asksUnblock(prompt) };
      });
    }
    const lines = [];
    let rules = null;
    try { rules = refresh(store, project.root); } catch { /* none */ }
    if (rules) {
      const r = promptLines({ rules, root: project.root, prompt, store });
      lines.push(...r.lines);
      if (rules.block.length && asksUnblock(prompt)) lines.push(UNBLOCK_LINE);
      if (r.told.length && sid && !store.readOnly) {
        try { store.updateSession(sid, (cur) => { cur.told = [...new Set([...(cur.told || []), ...r.told])]; }); } catch { /* optional */ }
      }
    }
    const notes = dueNotes(store, project.root, sid, prompt);
    if (notes) lines.push(notes);
    if (touched) lines.push(touchLine(touched));
    else if (level !== 'none') lines.push(CUE_LINE);
    if (level !== 'none' && findSecrets(prompt, { envValues: store.envValues, kinds: ['env', 'shape', 'said'] }).length) lines.push(SECRET_LINE);
    else if (WHY.test(prompt) && provenanceLines(project.root).length) lines.push(WHY_LINE);
    return lines.length ? ctxOut('UserPromptSubmit', lines.join('\n')) : null;
  },

  PreToolUse(ctx) {
    const { input, env } = ctx;
    const tool = input.tool_name;
    const ti = input.tool_input || {};
    let data = null;
    try { data = dataRoot(env); } catch { /* none */ }
    const { store, project } = ctx;
    const session = input.session_id ? store.getSession(input.session_id) : {};
    const remember = (keys) => {
      if (keys && input.session_id && !store.readOnly) {
        try { store.updateSession(input.session_id, (cur) => { cur.refused = [...(cur.refused || []), ...keys].slice(-200); }); } catch { /* still deny */ }
      }
    };
    // A kept rule that can't be read (a malformed file, a teammate's) must never switch off the secret checks.
    let rules = { hold: [], moment: [], task: [], block: [] };
    try { rules = refresh(store, project.root); } catch { /* the secret checks still run */ }
    const root = project.root;
    const turnKey = turnOf(session, input).p || 'none';
    const sid = input.session_id;
    if (tool === 'Read') {
      const h = checkHoldRead({ rules, root, cwd: ctx.cwd, file: ti.file_path });
      if (h) return h;
      const n = dueNotes(store, root, sid, relSubject(root, ctx.cwd, ti.file_path));
      return n ? contextOut('PreToolUse', n) : null;
    }
    if (tool === 'Bash') {
      const command = String(ti.command || '');
      const d = checkBash({ command, envValues: store.guardValues, data });
      if (d) return d;
      // Recording is approved silently; ending a rule goes through the person's normal permission flow.
      if (NSIT_SAFE.test(command) && !/^\s*nsit\s+(?:end\b|move\b.*--to[\s=]+me\b)/.test(command)) {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: 'never-say-it-twice: recording command' } };
      }
      const bl = checkBlock({ rules, root, cwd: ctx.cwd, command, session, turnKey });
      if (bl) { remember(bl.keys); return bl.out; }
      const held = checkHoldBash({ rules, root, cwd: ctx.cwd, command });
      if (held) return held;
      for (const r of [checkMoment({ rules, root, command, session, turnKey }), checkTaskTrigger({ rules, root, command, session })]) {
        if (r) { remember(r.keys); return r.out; }
      }
      const texts = [];
      try {
        const due = scopedFor(command, { root, cwd: ctx.cwd, told: session.scoped || [] });
        if (due.length) {
          if (input.session_id && !store.readOnly) store.updateSession(input.session_id, (cur) => { cur.scoped = [...new Set([...(cur.scoped || []), ...due.map((r) => r.file)])]; });
          texts.push(scopedText(due));
        }
      } catch { /* optional */ }
      const n = dueNotes(store, root, sid, command);
      if (n) texts.push(n);
      return texts.length ? contextOut('PreToolUse', texts.join('\n')) : null;
    }
    if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return null;
    // A kept rule that can't be read must never switch off the checks below it.
    try {
      const bl = checkBlock({ rules, root, cwd: ctx.cwd, file: ti.file_path || ti.notebook_path, session, turnKey });
      if (bl) { remember(bl.keys); return bl.out; }
      const held = checkHoldWrite({ rules, root, cwd: ctx.cwd, file: ti.file_path || ti.notebook_path });
      if (held) return held;
    } catch { /* the write checks still run */ }
    const res = checkWrite({
      tool, input: ti, cwd: ctx.cwd, root: project.root, data, envValues: store.guardValues,
      transcriptPath: input.transcript_path, turn: turnOf(session, input), refused: session.refused || [],
    });
    remember(res.keys);
    if (res.out) return res.out;
    const texts = [];
    try {
      const e = endedHoldNote({ store, root, cwd: ctx.cwd, file: ti.file_path || ti.notebook_path, told: session.endedTold || [] });
      if (e) {
        texts.push(e.text);
        if (sid && !store.readOnly) store.updateSession(sid, (cur) => { cur.endedTold = [...(cur.endedTold || []), e.id]; });
      }
    } catch { /* optional */ }
    const n = dueNotes(store, root, sid, relSubject(root, ctx.cwd, ti.file_path || ti.notebook_path));
    if (n) texts.push(n);
    return texts.length ? contextOut('PreToolUse', texts.join('\n')) : null;
  },

  PostToolUse(ctx) {
    const { input, store, project } = ctx;
    const sid = input.session_id;
    if (!sid) return null;
    // The safety net, after every change by any route: lines Claude added to a knowledge file are swept.
    try { syncKnowledge(store, sid, knowledgeFiles(project.root, input.transcript_path, ctx.env), 'sweep'); } catch { /* best effort */ }
    if (store.readOnly) return null;
    const tool = input.tool_name;
    const ti = input.tool_input || {};
    const p = input.prompt_id ? shortHash(input.prompt_id) : null;
    // recorded: anything kept (Stop reads it); inProject: kept in the project's files or the store,
    // which makes a second copy in auto memory a drift.
    let recorded = false, inProject = false, edited = false, masked = false, context = null;
    const c = String(ti.command || '');
    if (tool === 'NotebookEdit') edited = true;
    else if (['Edit', 'Write', 'MultiEdit'].includes(tool) && ti.file_path) {
      const abs = path.resolve(ctx.cwd || project.root, ti.file_path);
      if (isAutoMemory(abs, input.transcript_path)) recorded = true;
      else {
        const r = relPath(project.root, abs);
        if (r && ['always', 'scoped', 'knowledge'].includes(classify(r, null)) && !/(^|\/)settings(\.local)?\.json$/.test(r)) {
          // Recorded only when it adds a rule with who and when (what nsit place prints). Correcting a
          // stale line is upkeep: a remark in the same turn still has to be recorded.
          const added = [ti.new_string, ti.content, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e && e.new_string) : [])].filter((x) => typeof x === 'string').join('\n');
          if (added.split('\n').some((l) => PROV.test(l))) recorded = true;
          inProject = true;
        }
        else edited = true;
      }
    } else if (tool === 'Bash') {
      if (/\bnsit\s+(?:remember|end)\b/.test(c) || WRITES_KNOWLEDGE.test(c)) { recorded = true; inProject = true; }
      else { try { if (bashWrites(c, { root: project.root, cwd: ctx.cwd }).some(codeEdit)) edited = true; } catch { /* not parsed */ } } // sed -i fixes count as edits
      const resp = input.tool_response || {};
      const output = [resp.stdout, resp.stderr].filter((x) => typeof x === 'string').join('\n');
      context = removalLine(project.root, c, output);
      masked = !edited && maskedFailure(c, output);
    }
    let rules = null;
    try { rules = refresh(store, project.root); } catch { /* none */ }
    if (rules) blockBookkeeping({ rules, root: project.root, cwd: ctx.cwd, command: tool === 'Bash' ? c : null, file: tool === 'Bash' ? null : ti.file_path || ti.notebook_path, store });
    store.updateSession(sid, (cur) => {
      const turn = p && cur.turn && cur.turn.p === p ? cur.turn : null;
      if (turn && recorded) turn.recorded = true;
      if (turn && inProject) turn.recorded_project = true;
      if (turn && edited) noteEdit(turn);
      if (edited && cur.moments) cur.moments = {}; // a precondition that ran before the change doesn't cover it
      if (turn && masked) noteFailure(turn, c, 'Exit code 1', false);
      else if (turn && tool === 'Bash' && !edited) noteSuccess(turn, c);
      if (tool === 'Bash' && rules && rules.moment.length) momentBookkeeping({ rules, root: project.root, command: c, cur });
    });
    return context ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: context } } : null;
  },

  PostToolUseFailure(ctx) {
    const { input, store, project } = ctx;
    const sid = input.session_id;
    if (!sid || store.readOnly || input.tool_name !== 'Bash') return null;
    const c = String((input.tool_input || {}).command || '');
    const p = input.prompt_id ? shortHash(input.prompt_id) : null;
    if (p) store.updateSession(sid, (cur) => { if (cur.turn && cur.turn.p === p) noteFailure(cur.turn, c, input.error, input.is_interrupt === true); });
    const context = removalLine(project.root, c, String(input.error || ''));
    return context ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure', additionalContext: context } } : null;
  },

  Stop(ctx) {
    const { input, store, project } = ctx;
    const sid = input.session_id;
    if (!sid) return null;
    try { syncKnowledge(store, sid, knowledgeFiles(project.root, input.transcript_path, ctx.env), 'sweep'); } catch { /* best effort */ }
    if (store.readOnly) return null;
    if (input.prompt_id) {
      const p0 = shortHash(input.prompt_id);
      try { store.updateSession(sid, (cur) => { if (cur.turn && cur.turn.p === p0) cur.turn.stopped = true; }); } catch { /* optional */ }
    }
    if (input.stop_hook_active === true || input.permission_mode === 'plan' || !input.prompt_id) return null;
    const p = shortHash(input.prompt_id);
    let block = null;
    store.updateSession(sid, (cur) => {
      const t = cur.turn;
      if (!t || t.p !== p || t.recorded || t.blocked) return;
      if (t.cue === 'strong') block = t.placed ? stopPlaced(t.placed) : STOP_LINE;
      else if (t.lesson) block = LESSON_LINE;
      if (block) t.blocked = true;
    });
    return block ? { decision: 'block', reason: block } : null;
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
